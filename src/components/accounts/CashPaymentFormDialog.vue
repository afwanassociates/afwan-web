<script setup lang="ts">
import { computed, inject, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import SearchSelect from '@/components/SearchSelect.vue'
import ScanFileInput from '@/components/ScanFileInput.vue'
import { useToast } from '@/composables/useToast'
import {
  createCashPayment,
  fetchPartyBalance,
  fetchPartySettlement,
  removeCashPaymentBillCopy,
  searchParties,
  submitEntryEdit,
  updateCashPayment,
  uploadCashPaymentBillCopy,
} from '@/api/accounts'
import { searchAgents } from '@/api/agents'
import { searchMalaysiaAgents } from '@/api/malaysiaAgents'
import BankTransferFields from '@/components/accounts/BankTransferFields.vue'
import MobileBankingFields from '@/components/accounts/MobileBankingFields.vue'
import {
  CASH_CONTEXT,
  checkMobileBanking,
  formatMoney,
  normalizeWalletNumber,
  parseAmount,
  WALLET_NUMBER_PATTERN,
} from '@/lib/accounts'
import { businessToday } from '@/lib/dates'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'
import type {
  SettlementPassport,
  CashHandover,
  CashPayment,
  CashPaymentType,
  ExpenseCategory,
  MobileBankingProvider,
  Party,
  PayeeType,
  PaymentMethod,
} from '@/types/accounts'
import type { AgentSummary } from '@/types/agents'
import type { MalaysiaAgentSummary } from '@/types/malaysiaAgents'
import { useExpenseTypes } from '@/composables/useExpenseTypes'
import type { PartyBalanceWithRefundable } from '@/types/accounts'

/** Partner agents only: the company never pays its Own agent. */
const searchPartnerAgents = (q?: string) => searchAgents(q, true)

/**
 * Cash payment form. "Paid to" is a party (refund only), an owner (an owner loan: the company
 * lends the owner money, settled later on the Owner loans page with bills or returned money)
 * or another payee typed by name: an expense with
 * its category (office rent, tea…), purpose and optional bill / receipt number. A party or
 * owner payment shows in their ledger. The API refuses a cash payment larger than the cash in
 * hand; bank and mobile banking payments leave cash in hand alone. Paid via cash in hand, a bank, or mobile banking (bKash, Nagad…) for any payee;
 * the amount is asked for once that is chosen.
 * `payment` null records a new one, optionally for `presetParty`.
 */
type Payee = Pick<Party, 'id' | 'code' | 'type' | 'name' | 'mobile' | 'address'>

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  payment: CashPayment | null
  /** Correct an approved payment (an edit the super admin allowed). */
  correction?: boolean
  presetParty?: Payee | null
  /** Start on this payee type (e.g. "owner" from the Owner loans page). */
  presetPayeeType?: PayeeType
  /** The recruitment agent to pay (from the agent ledger). */
  presetAgent?: AgentSummary | null
  /** The Malaysia agent to pay (from the Malaysia agent ledger). */
  presetMalaysiaAgent?: MalaysiaAgentSummary | null
}>()
const emit = defineEmits<{
  saved: [payment: CashPayment, created: boolean]
  /** A correction of an approved payment, saved for the super admin's approval. */
  corrected: [payment: CashPayment]
}>()

const cash = inject(CASH_CONTEXT, null)
const id = useId()

const PAYEES = [
  { value: 'client', label: 'Party / Client' },
  { value: 'malaysia_agent', label: 'Malaysia Agent' },
  { value: 'agent', label: 'Recruitment Agent' },
  { value: 'owner', label: 'Company owner' },
  // Shown as Expense (user, 2026-12-24); the stored payee type stays 'other'.
  { value: 'other', label: 'Expense' },
] as const

const TYPES: Record<PayeeType, { value: CashPaymentType; label: string; hint: string }[]> = {
  client: [{ value: 'refund', label: 'Refund', hint: 'Money paid back to the party.' }],
  // Owners do not draw money out of capital; the company may lend an owner money.
  owner: [
    {
      value: 'owner_loan',
      label: 'Owner loan',
      hint: 'The company lends the owner money. The owner settles it on the Owner loans page with bills or by returning the money.',
    },
  ],
  other: [{ value: 'expense', label: 'Expense', hint: 'Any other payment, e.g. office rent.' }],
  // Agents have no rate: always a part payment of any amount. Agents never pay the company.
  agent: [
    {
      value: 'agent_payment',
      label: 'Recruitment Agent payment',
      hint: 'A part payment to the recruitment agent (any amount). It shows on the Processing Agent Payments page.',
    },
  ],
  // Malaysia agents: like recruitment agents, a part payment of any amount.
  malaysia_agent: [
    {
      value: 'malaysia_agent_payment',
      label: 'Malaysia Agent payment',
      hint: 'A part payment to the Malaysia agent (any amount). It shows on the Malaysia Agent Payments page.',
    },
  ],
}

const payeeType = ref<PayeeType>('client')
const party = ref<Payee | null>(null)
const agent = ref<AgentSummary | null>(null)
const malaysiaAgent = ref<MalaysiaAgentSummary | null>(null)
const payeeName = ref('')
const paymentType = ref<CashPaymentType>('refund')
const purpose = ref('')
const expenseCategory = ref<ExpenseCategory | ''>('')
const { options: expenseTypes } = useExpenseTypes(() =>
  props.payment?.expense_category
    ? {
        value: props.payment.expense_category,
        label: props.payment.expense_category_label ?? props.payment.expense_category,
      }
    : null,
)
const billNo = ref('')
const amount = ref<string | number>('')
const date = ref('')
const method = ref<PaymentMethod | ''>('')
const companyBankAccountId = ref<number | null>(null)
const bankName = ref('')
const bankBranch = ref('')
const bankAccountName = ref('')
const bankAccountNumber = ref('')
const mobileProvider = ref<MobileBankingProvider | ''>('')
const mobileNumber = ref('')
/*
 * Cash in hand: how it was given (user, 2026-12-24). Handed over names who took it; deposited
 * to their bank keeps their bank and the slip number; sent by mobile banking keeps their wallet
 * and the transaction ID. Only our cash goes down in each.
 */
const cashHandover = ref<CashHandover>('handed')
const HANDOVERS: { value: CashHandover; label: string }[] = [
  { value: 'handed', label: 'Handed over' },
  { value: 'bank_deposit', label: 'Deposited to their bank' },
  { value: 'mobile_send', label: 'Sent by mobile banking' },
]
const depositSlipNo = ref('')
const mobileTrxId = ref('')
const DEPOSIT_FIELDS = [
  {
    key: 'bank_name',
    label: 'Bank name',
    max: 150,
    numeric: false,
    required: true,
    model: bankName,
  },
  {
    key: 'bank_branch',
    label: 'Branch name',
    max: 150,
    numeric: false,
    required: true,
    model: bankBranch,
  },
  {
    key: 'bank_account_name',
    label: 'Account name',
    max: 150,
    numeric: false,
    required: true,
    model: bankAccountName,
  },
  {
    key: 'bank_account_number',
    label: 'Account number',
    max: 40,
    numeric: true,
    required: true,
    model: bankAccountNumber,
  },
  {
    key: 'deposit_slip_no',
    label: 'Deposit slip no.',
    max: 50,
    numeric: false,
    required: false,
    model: depositSlipNo,
  },
]
/*
 * Cash in hand: who took the cash (user, 2026-12-15): who received it, or who deposited it into
 * their bank or sent it by mobile banking (user, 2026-12-24). The same three fields each time.
 */
const PERSON: Record<CashHandover, { title: string; hint: string | null; error: string }> = {
  handed: { title: 'Received by', hint: null, error: 'Enter the name of who received the cash.' },
  bank_deposit: {
    title: 'Deposited by',
    hint: 'Who took the cash to the bank.',
    error: 'Enter the name of who deposited the cash.',
  },
  mobile_send: {
    title: 'Sent by',
    hint: 'Who sent the money by mobile banking.',
    error: 'Enter the name of who sent the money.',
  },
}
const receivedByName = ref('')
const receivedByMobile = ref('')
const receivedByNid = ref('')
const note = ref('')
const errors = ref<Record<string, string>>({})
const banner = ref<string | null>(null)
const isSaving = ref(false)
const toast = useToast()
/* An expense's optional bill copy (user, 2026-12-24): uploaded right after the payment saves. */
const billCopy = ref<File | null>(null)
const removeBillCopy = ref(false)

/*
 * A refund to a party may name the returned passports it pays back (user, 2026-12-10): those
 * paid more than they cost (a returned passport's money over its return charge). passport id →
 * typed amount, for the ticked ones.
 */
const refundable = ref<SettlementPassport[]>([])
const refundPicks = ref<Record<number, string>>({})
/** This payment's own refund amounts (they already count against the passports' extra). */
const ownRefunds = computed(() =>
  Object.fromEntries(
    (props.payment?.refund_passports ?? []).map((r) => [r.passport_entry_id, r.amount]),
  ),
)
const extraOf = (p: SettlementPassport) =>
  Math.max(0, -(p.balance ?? 0)) + ((ownRefunds.value[p.id] as number | undefined) ?? 0)
const showRefunds = computed(
  () => payeeType.value === 'client' && paymentType.value === 'refund' && !!party.value,
)
/*
 * The party's money with us, shown on a refund (user, 2026-12-31): received − refunded − what
 * its passports cost now. Information only: a refund over it is allowed.
 */
const partyBalance = ref<PartyBalanceWithRefundable | null>(null)
let refundRequest = 0
watch(
  () => (showRefunds.value ? party.value?.id : null),
  async (partyId) => {
    const current = ++refundRequest
    refundable.value = []
    partyBalance.value = null
    if (!partyId) return
    fetchPartyBalance(partyId, props.payment?.id)
      .then((b) => {
        if (current === refundRequest) partyBalance.value = b
      })
      .catch(() => {
        // Not shown (no access, or offline): the refund is saved as usual.
      })
    try {
      const result = await fetchPartySettlement(partyId)
      if (current !== refundRequest) return
      refundable.value = result.passports.filter((p) => !p.cleared && extraOf(p) > 0.004)
    } catch {
      // No access to the party's passports (or offline): the refund is saved without them.
    }
  },
)
function toggleRefund(p: SettlementPassport, checked: boolean) {
  const next = { ...refundPicks.value }
  if (checked) next[p.id] = extraOf(p).toFixed(2)
  else delete next[p.id]
  refundPicks.value = next
}
const refundTotal = computed(
  () =>
    Math.round(
      Object.values(refundPicks.value).reduce((sum, v) => sum + (parseAmount(v).amount ?? 0), 0) *
        100,
    ) / 100,
)
const refundError = computed(
  () =>
    Object.entries(errors.value).find(([key]) => key.startsWith('refund_passports'))?.[1] ?? null,
)

const isEdit = computed(() => props.payment !== null)
const title = computed(() =>
  props.correction
    ? `Correct payment ${props.payment!.payment_no}`
    : isEdit.value
      ? `Edit payment ${props.payment!.payment_no}`
      : 'Cash payment',
)
const types = computed(() => TYPES[payeeType.value])

const typeHint = computed(() => types.value.find((t) => t.value === paymentType.value)?.hint ?? '')

watch(open, (isOpen) => {
  if (!isOpen) return
  const p = props.payment
  const preset = p?.party ?? props.presetParty ?? null
  payeeType.value = p?.payee_type ?? preset?.type ?? props.presetPayeeType ?? 'client'
  party.value = preset
  agent.value = p?.agent ?? props.presetAgent ?? null
  malaysiaAgent.value = p?.malaysia_agent ?? props.presetMalaysiaAgent ?? null
  payeeName.value = p && !p.party ? p.payee_name : ''
  paymentType.value = p?.payment_type ?? TYPES[payeeType.value][0]!.value
  purpose.value = p?.purpose ?? ''
  expenseCategory.value = p?.expense_category ?? ''
  billNo.value = p?.bill_no ?? ''
  billCopy.value = null
  removeBillCopy.value = false
  amount.value = p ? p.amount.toFixed(2) : ''
  date.value = p?.date ?? businessToday()
  method.value = p?.payment_method ?? ''
  companyBankAccountId.value = p?.company_bank_account?.id ?? null
  bankName.value = p?.bank_name ?? ''
  bankBranch.value = p?.bank_branch ?? ''
  bankAccountName.value = p?.bank_account_name ?? ''
  bankAccountNumber.value = p?.bank_account_number ?? ''
  mobileProvider.value = p?.mobile_provider ?? ''
  mobileNumber.value = p?.mobile_number ?? ''
  cashHandover.value = p?.cash_handover ?? 'handed'
  depositSlipNo.value = p?.deposit_slip_no ?? ''
  mobileTrxId.value = p?.mobile_trx_id ?? ''
  receivedByName.value = p?.received_by_name ?? ''
  receivedByMobile.value = p?.received_by_mobile ?? ''
  receivedByNid.value = p?.received_by_nid_passport ?? ''
  note.value = p?.note ?? ''
  refundPicks.value = Object.fromEntries(
    (p?.refund_passports ?? []).map((r) => [r.passport_entry_id, r.amount.toFixed(2)]),
  )
  errors.value = {}
  banner.value = null
})

function setPayeeType(type: PayeeType) {
  if (payeeType.value === type) return
  payeeType.value = type
  party.value = null
  agent.value = null
  malaysiaAgent.value = null
  paymentType.value = TYPES[type][0]!.value
}

const fetchPayees = (q: string): Promise<Payee[]> =>
  searchParties(payeeType.value === 'owner' ? 'owner' : 'client', q)
const payeeSubtitle = (p: Payee) => `${p.code} · ${p.mobile}`
const agentSubtitle = (a: AgentSummary) => `${a.code} · RL ${a.rl_number}`
const malaysiaAgentSubtitle = (a: MalaysiaAgentSummary) =>
  a.phone ? `${a.code} · ${a.phone}` : a.code

const squish = (value: string) => value.trim().replace(/\s+/g, ' ')

async function save() {
  if (isSaving.value) return
  banner.value = null
  const isOther = payeeType.value === 'other'
  const isAgent = payeeType.value === 'agent'
  const isMalaysiaAgent = payeeType.value === 'malaysia_agent'
  const e: Record<string, string> = {}
  if (isOther) {
    if (!squish(payeeName.value)) e.payee_name = 'Enter the name of who you paid.'
    if (!expenseCategory.value) e.expense_category = 'Choose what the money was spent on.'
    if (!squish(purpose.value)) e.purpose = 'Enter the purpose (e.g. October rent).'
  } else if (isAgent) {
    if (!agent.value) e.recruitment_agent_id = 'Choose the recruitment agent.'
  } else if (isMalaysiaAgent) {
    if (!malaysiaAgent.value) e.malaysia_agent_id = 'Choose the Malaysia agent.'
  } else if (!party.value) {
    e.party_id = `Choose the ${payeeType.value === 'owner' ? 'owner' : 'party'}.`
  }
  if (!date.value) e.date = 'Choose the date.'
  const parsed = parseAmount(amount.value)
  // The amount is asked for once "Paid via" is chosen.
  if (method.value && parsed.error) e.amount = parsed.error
  if (!method.value) e.payment_method = 'Choose how the money was paid.'
  const isDeposit = method.value === 'cash' && cashHandover.value === 'bank_deposit'
  const isSend = method.value === 'cash' && cashHandover.value === 'mobile_send'
  if (method.value === 'bank' && !companyBankAccountId.value)
    e.company_bank_account_id = 'Choose our bank account the money was paid from.'
  if (method.value === 'bank' || isDeposit) {
    if (!squish(bankName.value)) e.bank_name = 'Enter the bank name.'
    if (!squish(bankBranch.value)) e.bank_branch = 'Enter the branch name.'
    if (!squish(bankAccountName.value)) e.bank_account_name = 'Enter the bank account name.'
    const accountNo = bankAccountNumber.value.replace(/\s+/g, '')
    if (!accountNo) e.bank_account_number = 'Enter the bank account number.'
    else if (!/^[0-9A-Za-z-]+$/.test(accountNo))
      e.bank_account_number = 'Use only digits, letters and dashes.'
  }
  if (method.value === 'cash') {
    if (!squish(receivedByName.value)) e.received_by_name = PERSON[cashHandover.value].error
    const phone = normalizeWalletNumber(receivedByMobile.value)
    if (phone && !WALLET_NUMBER_PATTERN.test(phone))
      e.received_by_mobile = 'Enter an 11-digit mobile number (01XXXXXXXXX).'
  }
  const mobile = checkMobileBanking(mobileProvider.value, mobileNumber.value)
  if (method.value === 'mobile_banking' || isSend) Object.assign(e, mobile.errors)
  if (showRefunds.value) {
    for (const [pid, value] of Object.entries(refundPicks.value)) {
      const p = refundable.value.find((x) => x.id === Number(pid))
      const refund = parseAmount(value)
      if (refund.error) e.refund_passports = `#${p?.entry_no ?? ''}: ${refund.error}`
      else if (p && (refund.amount ?? 0) - extraOf(p) > 0.004)
        e.refund_passports = `#${p.entry_no}: at most ৳ ${formatMoney(extraOf(p))} to refund.`
    }
    if (!e.refund_passports && parsed.amount && refundTotal.value - parsed.amount > 0.004)
      e.refund_passports = `The passports' refunds (৳ ${formatMoney(refundTotal.value)}) are more than the amount.`
  }
  errors.value = e
  if (Object.keys(e).length > 0) return

  const isBank = method.value === 'bank'
  const isMobile = method.value === 'mobile_banking'
  const isCash = method.value === 'cash'
  const withBank = isBank || isDeposit
  const withWallet = isMobile || isSend
  const payload = {
    date: date.value,
    payee_type: payeeType.value,
    party_id: isOther || isAgent || isMalaysiaAgent ? null : party.value!.id,
    recruitment_agent_id: isAgent ? agent.value!.id : null,
    malaysia_agent_id: isMalaysiaAgent ? malaysiaAgent.value!.id : null,
    payee_name: isOther ? squish(payeeName.value) : null,
    payment_type: paymentType.value,
    expense_category: isOther ? (expenseCategory.value as ExpenseCategory) : null,
    purpose: squish(purpose.value) || null,
    bill_no: isOther ? squish(billNo.value) || null : null,
    amount: parsed.amount!,
    payment_method: method.value as PaymentMethod,
    cash_handover: isCash ? cashHandover.value : null,
    company_bank_account_id: isBank ? companyBankAccountId.value : null,
    bank_name: withBank ? squish(bankName.value) : null,
    bank_branch: withBank ? squish(bankBranch.value) : null,
    bank_account_name: withBank ? squish(bankAccountName.value) : null,
    bank_account_number: withBank ? bankAccountNumber.value.replace(/\s+/g, '') : null,
    deposit_slip_no: isDeposit ? squish(depositSlipNo.value) || null : null,
    mobile_provider: withWallet ? mobile.mobile_provider : null,
    mobile_number: withWallet ? mobile.mobile_number : null,
    mobile_trx_id: isSend ? squish(mobileTrxId.value) || null : null,
    received_by_name: isCash ? squish(receivedByName.value) : null,
    received_by_mobile: isCash ? normalizeWalletNumber(receivedByMobile.value) || null : null,
    received_by_nid_passport: isCash ? squish(receivedByNid.value) || null : null,
    note: squish(note.value) || null,
    refund_passports: showRefunds.value
      ? Object.entries(refundPicks.value).map(([pid, value]) => ({
          passport_entry_id: Number(pid),
          amount: parseAmount(value).amount ?? 0,
        }))
      : [],
  }
  isSaving.value = true
  try {
    if (props.correction && props.payment) {
      await submitEntryEdit('cash-payments', props.payment.id, payload)
      emit('corrected', props.payment)
      open.value = false
      return
    }
    let saved = props.payment
      ? await updateCashPayment(props.payment.id, payload)
      : await createCashPayment(payload)
    saved = await saveBillCopy(saved)
    emit('saved', saved, !props.payment)
    open.value = false
  } catch (error) {
    if (errorStatus(error) === 422) {
      errors.value = fieldErrors(error)
      if (Object.keys(errors.value).length === 0) banner.value = errorMessage(error)
      else if (errors.value.status) banner.value = errors.value.status
    } else if (errorStatus(error) === 403) {
      banner.value = 'You do not have permission to record payments.'
    } else if (errorStatus(error) !== 401) {
      banner.value = errorMessage(error, 'Could not save the payment. Please try again.')
    }
  } finally {
    isSaving.value = false
  }
}

/**
 * After the payment saves: upload the chosen bill copy, or remove the old one. The payment is
 * already saved, so a failure here only says so (open it again to retry).
 */
async function saveBillCopy(saved: CashPayment): Promise<CashPayment> {
  if (saved.payment_type !== 'expense') return saved
  try {
    if (billCopy.value) return await uploadCashPaymentBillCopy(saved.id, billCopy.value)
    if (removeBillCopy.value && saved.bill_copy) return await removeCashPaymentBillCopy(saved.id)
  } catch (error) {
    if (errorStatus(error) !== 401)
      toast.error(
        errorMessage(
          error,
          'The payment was saved, but the bill copy could not be uploaded. Edit it to try again.',
        ),
      )
  }
  return saved
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
const border = (field: string) => (errors.value[field] ? 'border-red-500' : 'border-slate-300')
const segment = (active: boolean) =>
  active
    ? 'bg-primary-900 text-white'
    : 'bg-white text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50'
</script>

<template>
  <BaseDialog v-model:open="open" :title="title" :busy="isSaving">
    <p
      v-if="banner"
      role="alert"
      class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
    >
      {{ banner }}
    </p>
    <p
      v-if="correction"
      class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900"
      data-correction-note
    >
      The super admin allowed this edit. The approved payment stays as it is in the books until the
      super admin approves your changes.
    </p>
    <form class="space-y-4" novalidate @submit.prevent="save">
      <fieldset data-field="payee_type">
        <legend class="block text-sm font-medium text-slate-700">Paid to</legend>
        <div class="mt-1 flex flex-wrap gap-2">
          <button
            v-for="option in PAYEES"
            :key="option.value"
            type="button"
            class="rounded-full px-4 py-2 text-sm font-semibold"
            :class="segment(payeeType === option.value)"
            :aria-pressed="payeeType === option.value"
            :data-payee-type="option.value"
            @click="setPayeeType(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </fieldset>

      <template v-if="payeeType === 'other'">
        <div class="grid gap-4 sm:grid-cols-2">
          <div data-field="payee_name">
            <label :for="`${id}-payee`" class="block text-sm font-medium text-slate-700">
              Paid to (name)<span class="text-red-700" aria-hidden="true"> *</span>
            </label>
            <input
              :id="`${id}-payee`"
              v-model="payeeName"
              type="text"
              maxlength="150"
              autocomplete="off"
              placeholder="e.g. Rahman Properties"
              :class="[inputClass, border('payee_name')]"
              :aria-invalid="errors.payee_name ? 'true' : undefined"
            />
            <p v-if="errors.payee_name" class="mt-1 text-sm text-red-700">
              {{ errors.payee_name }}
            </p>
          </div>
          <div data-field="expense_category">
            <label :for="`${id}-category`" class="block text-sm font-medium text-slate-700">
              Expense type<span class="text-red-700" aria-hidden="true"> *</span>
            </label>
            <select
              :id="`${id}-category`"
              v-model="expenseCategory"
              :class="[inputClass, border('expense_category')]"
              :aria-invalid="errors.expense_category ? 'true' : undefined"
            >
              <option value="" disabled>Choose what it was for</option>
              <option v-for="c in expenseTypes" :key="c.value" :value="c.value">
                {{ c.label }}
              </option>
            </select>
            <p v-if="errors.expense_category" class="mt-1 text-sm text-red-700">
              {{ errors.expense_category }}
            </p>
          </div>
          <div data-field="purpose">
            <label :for="`${id}-purpose`" class="block text-sm font-medium text-slate-700">
              Purpose<span class="text-red-700" aria-hidden="true"> *</span>
            </label>
            <input
              :id="`${id}-purpose`"
              v-model="purpose"
              type="text"
              maxlength="150"
              autocomplete="off"
              placeholder="e.g. October rent"
              :class="[inputClass, border('purpose')]"
              :aria-invalid="errors.purpose ? 'true' : undefined"
            />
            <p v-if="errors.purpose" class="mt-1 text-sm text-red-700">{{ errors.purpose }}</p>
          </div>
          <div data-field="bill_no">
            <label :for="`${id}-bill`" class="block text-sm font-medium text-slate-700">
              Bill / receipt no.
            </label>
            <input
              :id="`${id}-bill`"
              v-model="billNo"
              type="text"
              maxlength="50"
              autocomplete="off"
              placeholder="From the bill or voucher (optional)"
              :class="[inputClass, border('bill_no')]"
            />
            <p v-if="errors.bill_no" class="mt-1 text-sm text-red-700">{{ errors.bill_no }}</p>
          </div>
        </div>
        <!-- Optional bill copy (user, 2026-12-24); not on a correction of an approved one. -->
        <div v-if="!correction" data-field="bill_copy">
          <ScanFileInput
            v-model="billCopy"
            label="Bill copy"
            :current-name="removeBillCopy ? null : (payment?.bill_copy?.name ?? null)"
            :disabled="isSaving"
            hint="A photo or PDF of the bill: JPG, PNG or PDF, up to 5 MB."
          />
          <label
            v-if="payment?.bill_copy && !billCopy"
            class="mt-2 flex items-center gap-2 text-sm text-slate-700"
          >
            <input v-model="removeBillCopy" type="checkbox" data-remove-bill-copy />
            Remove the current bill copy
          </label>
        </div>
      </template>
      <template v-else-if="payeeType === 'agent'">
        <div data-field="recruitment_agent_id">
          <SearchSelect
            v-model="agent"
            :fetch="searchPartnerAgents"
            label="Recruitment Agent"
            placeholder="Search name, ID or RL number"
            :subtitle-of="agentSubtitle"
            :error="errors.recruitment_agent_id"
            required
          />
        </div>
      </template>
      <template v-else-if="payeeType === 'malaysia_agent'">
        <div data-field="malaysia_agent_id">
          <SearchSelect
            v-model="malaysiaAgent"
            :fetch="searchMalaysiaAgents"
            label="Malaysia Agent"
            placeholder="Search name, ID or phone"
            :subtitle-of="malaysiaAgentSubtitle"
            :error="errors.malaysia_agent_id"
            required
          />
        </div>
      </template>
      <template v-else>
        <div data-field="party_id">
          <SearchSelect
            :key="payeeType"
            v-model="party"
            :fetch="fetchPayees"
            :label="payeeType === 'owner' ? 'Owner' : 'Party'"
            placeholder="Search name, ID or mobile"
            :subtitle-of="payeeSubtitle"
            :error="errors.party_id"
            required
          />
        </div>
        <dl
          v-if="party"
          class="grid gap-x-4 gap-y-1 rounded-lg bg-primary-50/60 p-3 text-sm sm:grid-cols-[auto_1fr]"
          data-payee
        >
          <dt class="text-muted">ID</dt>
          <dd class="font-mono">{{ party.code }}</dd>
          <dt class="text-muted">Name</dt>
          <dd class="font-medium text-ink">{{ party.name }}</dd>
          <dt class="text-muted">Mobile</dt>
          <dd>{{ party.mobile }}</dd>
          <dt class="text-muted">Address</dt>
          <dd>{{ party.address }}</dd>
        </dl>
      </template>

      <div class="grid gap-4 sm:grid-cols-2">
        <fieldset data-field="payment_type">
          <legend class="block text-sm font-medium text-slate-700">Payment for</legend>
          <div class="mt-2 flex flex-wrap gap-4">
            <label v-for="t in types" :key="t.value" class="flex items-center gap-2">
              <input v-model="paymentType" type="radio" :value="t.value" :name="`${id}-ptype`" />
              {{ t.label }}
            </label>
          </div>
          <p v-if="errors.payment_type" class="mt-1 text-sm text-red-700">
            {{ errors.payment_type }}
          </p>
        </fieldset>
        <div data-field="date">
          <label :for="`${id}-date`" class="block text-sm font-medium text-slate-700">
            Date<span class="text-red-700" aria-hidden="true"> *</span>
          </label>
          <input
            :id="`${id}-date`"
            v-model="date"
            type="date"
            required
            :class="[inputClass, border('date')]"
            :aria-invalid="errors.date ? 'true' : undefined"
          />
          <p v-if="errors.date" class="mt-1 text-sm text-red-700">{{ errors.date }}</p>
        </div>
      </div>
      <p class="-mt-2 text-xs text-muted" data-type-hint>{{ typeHint }}</p>

      <div
        v-if="showRefunds && partyBalance"
        class="rounded-lg border border-stroke bg-slate-50 p-3 text-sm"
        data-party-balance
      >
        <dl class="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
          <div>
            <dt class="text-xs text-muted">Received</dt>
            <dd class="tabular-nums">৳ {{ formatMoney(partyBalance.received) }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted">Refunded</dt>
            <dd class="tabular-nums">৳ {{ formatMoney(partyBalance.refunded) }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted">Passports cost now</dt>
            <dd class="tabular-nums">৳ {{ formatMoney(partyBalance.charged) }}</dd>
          </div>
          <div v-if="partyBalance.other > 0" data-other-charges>
            <dt class="text-xs text-muted">Other charges</dt>
            <dd class="tabular-nums">৳ {{ formatMoney(partyBalance.other) }}</dd>
          </div>
        </dl>
        <p v-if="partyBalance.balance < 0" class="mt-2 text-xs text-red-700">
          Due ৳ {{ formatMoney(-partyBalance.balance) }}. A refund will increase the due.
        </p>
        <p v-if="partyBalance.waiting > 0" class="mt-1 text-xs text-muted">
          ৳ {{ formatMoney(partyBalance.waiting) }} received is waiting for approval (not counted).
        </p>
      </div>

      <fieldset
        v-if="showRefunds && refundable.length"
        class="rounded-lg border border-violet-200 bg-violet-50/40 p-3"
        data-refund-passports
      >
        <legend class="px-1 text-sm font-semibold text-violet-900">
          Refund for returned passports (optional)
        </legend>
        <p class="text-xs text-muted">
          These passports were paid more than they cost (a returned passport costs its return
          charge). Tick the ones this refund pays back.
        </p>
        <ul class="mt-2 divide-y divide-stroke">
          <li
            v-for="p in refundable"
            :key="p.id"
            class="flex items-center gap-2 py-2 text-sm"
            :data-refund-passport="p.id"
          >
            <input
              :id="`${id}-refund-${p.id}`"
              type="checkbox"
              class="h-4 w-4"
              :checked="p.id in refundPicks"
              @change="toggleRefund(p, ($event.target as HTMLInputElement).checked)"
            />
            <label :for="`${id}-refund-${p.id}`" class="min-w-0 flex-1">
              <span class="font-mono text-xs text-muted">#{{ p.entry_no }}</span>
              {{ p.passport_name }}
              <span class="block text-xs text-muted"
                >{{ p.stage_label }} · ৳ {{ formatMoney(extraOf(p)) }} to refund</span
              >
            </label>
            <input
              v-if="p.id in refundPicks"
              v-model="refundPicks[p.id]"
              inputmode="decimal"
              class="block w-28 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums"
              :aria-label="`Refund for #${p.entry_no}`"
            />
          </li>
        </ul>
        <div class="mt-2 flex items-center justify-between gap-2 text-sm">
          <button
            v-if="refundTotal > 0"
            type="button"
            class="font-semibold text-primary-700 underline-offset-4 hover:underline"
            data-use-refund-total
            @click="amount = refundTotal.toFixed(2)"
          >
            Use ৳ {{ formatMoney(refundTotal) }} as the amount
          </button>
          <span v-else />
          <span class="font-semibold tabular-nums">৳ {{ formatMoney(refundTotal) }}</span>
        </div>
        <p v-if="refundError" class="mt-1 text-sm text-red-700" data-refund-error>
          {{ refundError }}
        </p>
      </fieldset>

      <fieldset data-field="payment_method">
        <legend class="block text-sm font-medium text-slate-700">
          Paid via<span class="text-red-700" aria-hidden="true"> *</span>
        </legend>
        <div class="mt-1 flex flex-wrap gap-2">
          <button
            v-for="option in [
              { value: 'cash', label: 'Cash in hand' },
              { value: 'bank', label: 'Bank' },
              { value: 'mobile_banking', label: 'Mobile banking' },
            ] as const"
            :key="option.value"
            type="button"
            class="rounded-full px-4 py-2 text-sm font-semibold"
            :class="segment(method === option.value)"
            :aria-pressed="method === option.value"
            :data-method="option.value"
            @click="method = option.value"
          >
            {{ option.label }}
          </button>
        </div>
        <p v-if="errors.payment_method" class="mt-1 text-sm text-red-700">
          {{ errors.payment_method }}
        </p>
      </fieldset>

      <BankTransferFields
        v-if="method === 'bank'"
        v-model:account-id="companyBankAccountId"
        v-model:bank-name="bankName"
        v-model:bank-branch="bankBranch"
        v-model:account-name="bankAccountName"
        v-model:account-number="bankAccountNumber"
        direction="payment"
        :errors="errors"
        :current="payment?.company_bank_account ?? null"
      />

      <MobileBankingFields
        v-if="method === 'mobile_banking'"
        v-model:provider="mobileProvider"
        v-model:number="mobileNumber"
        :errors="errors"
      />

      <div v-if="method" data-field="amount">
        <label :for="`${id}-amount`" class="block text-sm font-medium text-slate-700">
          Amount<span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="`${id}-amount`"
          v-model="amount"
          type="text"
          inputmode="decimal"
          placeholder="0.00"
          required
          :class="[inputClass, border('amount'), 'text-right text-lg tabular-nums']"
          :aria-invalid="errors.amount ? 'true' : undefined"
        />
        <p v-if="errors.amount" class="mt-1 text-sm text-red-700" data-amount-error>
          {{ errors.amount }}
        </p>
        <p
          v-else-if="method === 'cash' && cash?.settings.value?.cash_in_hand !== undefined"
          class="mt-1 text-right text-xs text-muted"
          data-cash-hint
        >
          Closing Cash on Hand: ৳ {{ formatMoney(cash.settings.value.cash_in_hand!) }}
        </p>
      </div>

      <fieldset v-if="method === 'cash'" data-field="cash_handover">
        <legend class="block text-sm font-medium text-slate-700">How was the cash given?</legend>
        <!-- One row, three equal parts (user, 2026-12-24). -->
        <div class="mt-1 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            v-for="option in HANDOVERS"
            :key="option.value"
            type="button"
            class="rounded-lg px-2 py-2 text-center text-[13px] leading-tight font-semibold transition-colors"
            :class="
              cashHandover === option.value
                ? 'bg-primary-900 text-white shadow-sm'
                : 'text-slate-700 hover:bg-white'
            "
            :aria-pressed="cashHandover === option.value"
            :data-handover="option.value"
            @click="cashHandover = option.value"
          >
            {{ option.label }}
          </button>
        </div>
        <p v-if="errors.cash_handover" class="mt-1 text-sm text-red-700">
          {{ errors.cash_handover }}
        </p>
      </fieldset>

      <!-- Deposited to their bank: their account and the deposit slip. -->
      <fieldset
        v-if="method === 'cash' && cashHandover === 'bank_deposit'"
        class="rounded-lg border border-slate-200 p-4"
        data-deposit-fields
      >
        <legend class="px-1 text-sm font-semibold text-ink">Their bank</legend>
        <p class="text-xs text-muted">The bank account the cash was deposited into.</p>
        <div class="mt-2 grid gap-4 sm:grid-cols-2">
          <div v-for="f in DEPOSIT_FIELDS" :key="f.key" :data-field="f.key">
            <label :for="`${id}-dep-${f.key}`" class="block text-sm font-medium text-slate-700">
              {{ f.label }}<span v-if="f.required" class="text-red-700" aria-hidden="true"> *</span>
            </label>
            <input
              :id="`${id}-dep-${f.key}`"
              v-model="f.model.value"
              type="text"
              :inputmode="f.numeric ? 'numeric' : undefined"
              :maxlength="f.max"
              autocomplete="off"
              :class="[inputClass, border(f.key), f.numeric ? 'tabular-nums' : '']"
              :aria-invalid="errors[f.key] ? 'true' : undefined"
            />
            <p v-if="errors[f.key]" class="mt-1 text-sm text-red-700">{{ errors[f.key] }}</p>
          </div>
        </div>
      </fieldset>

      <!-- Sent by mobile banking: their wallet and the transaction ID. -->
      <div
        v-if="method === 'cash' && cashHandover === 'mobile_send'"
        class="space-y-3"
        data-send-fields
      >
        <MobileBankingFields
          v-model:provider="mobileProvider"
          v-model:number="mobileNumber"
          :errors="errors"
        />
        <div data-field="mobile_trx_id">
          <label :for="`${id}-trx`" class="block text-sm font-medium text-slate-700">
            Transaction ID
          </label>
          <input
            :id="`${id}-trx`"
            v-model="mobileTrxId"
            type="text"
            maxlength="50"
            autocomplete="off"
            :class="[inputClass, border('mobile_trx_id')]"
            :aria-invalid="errors.mobile_trx_id ? 'true' : undefined"
          />
          <p v-if="errors.mobile_trx_id" class="mt-1 text-sm text-red-700">
            {{ errors.mobile_trx_id }}
          </p>
        </div>
      </div>

      <fieldset v-if="method === 'cash'" class="space-y-3" data-received-by>
        <legend class="text-sm font-semibold text-slate-800">
          {{ PERSON[cashHandover].title }}
        </legend>
        <p v-if="PERSON[cashHandover].hint" class="-mt-2 text-xs text-muted" data-person-hint>
          {{ PERSON[cashHandover].hint }}
        </p>
        <div class="grid gap-3 sm:grid-cols-3">
          <div data-field="received_by_name">
            <label :for="`${id}-rb-name`" class="block text-sm font-medium text-slate-700">
              Name<span class="text-red-700" aria-hidden="true"> *</span>
            </label>
            <input
              :id="`${id}-rb-name`"
              v-model="receivedByName"
              type="text"
              maxlength="150"
              autocomplete="off"
              :class="[inputClass, border('received_by_name')]"
              :aria-invalid="errors.received_by_name ? 'true' : undefined"
            />
            <p v-if="errors.received_by_name" class="mt-1 text-sm text-red-700">
              {{ errors.received_by_name }}
            </p>
          </div>
          <div data-field="received_by_mobile">
            <label :for="`${id}-rb-mobile`" class="block text-sm font-medium text-slate-700">
              Mobile
            </label>
            <input
              :id="`${id}-rb-mobile`"
              v-model="receivedByMobile"
              type="tel"
              inputmode="tel"
              placeholder="01XXXXXXXXX"
              autocomplete="off"
              :class="[inputClass, border('received_by_mobile'), 'tabular-nums']"
              :aria-invalid="errors.received_by_mobile ? 'true' : undefined"
            />
            <p v-if="errors.received_by_mobile" class="mt-1 text-sm text-red-700">
              {{ errors.received_by_mobile }}
            </p>
          </div>
          <div data-field="received_by_nid_passport">
            <label :for="`${id}-rb-nid`" class="block text-sm font-medium text-slate-700">
              NID / Passport
            </label>
            <input
              :id="`${id}-rb-nid`"
              v-model="receivedByNid"
              type="text"
              maxlength="50"
              autocomplete="off"
              :class="[inputClass, border('received_by_nid_passport')]"
              :aria-invalid="errors.received_by_nid_passport ? 'true' : undefined"
            />
            <p v-if="errors.received_by_nid_passport" class="mt-1 text-sm text-red-700">
              {{ errors.received_by_nid_passport }}
            </p>
          </div>
        </div>
      </fieldset>

      <div data-field="note">
        <label :for="`${id}-note`" class="block text-sm font-medium text-slate-700">
          Description
        </label>
        <input
          :id="`${id}-note`"
          v-model="note"
          type="text"
          maxlength="500"
          autocomplete="off"
          :class="[inputClass, border('note')]"
        />
        <p v-if="errors.note" class="mt-1 text-sm text-red-700">{{ errors.note }}</p>
      </div>

      <div class="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
          :disabled="isSaving"
          @click="open = false"
        >
          Cancel
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSaving" data-action="save">
          {{
            isSaving
              ? 'Saving…'
              : correction
                ? 'Send edit for approval'
                : isEdit
                  ? 'Save changes'
                  : 'Save payment'
          }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
