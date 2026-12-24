<script setup lang="ts">
import { usePerPage } from '@/composables/usePerPage'
import { can } from '@/lib/permissions'
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type LocationQuery } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import ApprovalBadge from '@/components/accounts/ApprovalBadge.vue'
import EntryHistoryDialog from '@/components/accounts/EntryHistoryDialog.vue'
import EditRequestBadge from '@/components/accounts/EditRequestBadge.vue'
import { useEditRequest } from '@/composables/useEditRequest'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import CashPaymentFormDialog from '@/components/accounts/CashPaymentFormDialog.vue'
import ListPager from '@/components/accounts/ListPager.vue'
import SearchFilterPanel from '@/components/accounts/SearchFilterPanel.vue'
import RowMenu from '@/components/RowMenu.vue'
import PrintLink from '@/components/accounts/PrintLink.vue'
import TotalCards, { type TotalCard } from '@/components/accounts/TotalCards.vue'
import {
  deleteCashPayment,
  fetchCashPaymentBillCopy,
  fetchParty,
  listCashPayments,
  type CashPaymentPage,
} from '@/api/accounts'
import { useApprovalActions } from '@/composables/useApprovalActions'
import { useExpenseTypes } from '@/composables/useExpenseTypes'
import { useDebounce } from '@/composables/useDebounce'
import { useToast } from '@/composables/useToast'
import { openBillCopy } from '@/lib/billCopy'
import { formatMoney, useCashRefresh } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { TABLE_HEAD, TABLE_TD, TABLE_TH } from '@/lib/tableClasses'
import type {
  ApprovalStatus,
  EditableType,
  CashPayment,
  CashPaymentType,
  Party,
  PayeeType,
  PaymentMethod,
} from '@/types/accounts'

/**
 * Accounts › Cash › Cash Payment: money paid to parties, owners and other payees, in cash or
 * from a bank. Filters live in the URL; the totals cover every matching payment.
 * ?new=1&party=<id> opens the form for that party (the ledger's "Pay cash" button).
 */

const route = useRoute()
const router = useRouter()
const toast = useToast()

/** Opens an expense's bill copy in a new tab (user, 2026-12-24). */
async function viewBillCopy(payment: CashPayment) {
  const error = await openBillCopy(payment.id, fetchCashPaymentBillCopy)
  if (error) toast.error(error)
}
const refreshCash = useCashRefresh()

const ids = {
  status: useId(),
  search: useId(),
  from: useId(),
  to: useId(),
  who: useId(),
  type: useId(),
  expense: useId(),
  via: useId(),
}

interface Filters {
  q: string
  status: '' | ApprovalStatus
  from: string
  to: string
  payee_type: '' | PayeeType
  payment_type: '' | CashPaymentType
  payment_method: '' | PaymentMethod
  /** An expense type's key (user, 2026-12-24). */
  expense_category: string
  page: number
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const oneOf = <T extends string>(value: string, options: readonly T[]): '' | T =>
  (options as readonly string[]).includes(value) ? (value as T) : ''
const ymd = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '')

const filters = computed<Filters>(() => {
  const page = Number(text(route.query.page))
  return {
    q: text(route.query.q).trim(),
    status: oneOf(text(route.query.status), [
      'pending',
      'approved',
      'rejected',
      'cancelled',
    ] as const),
    from: ymd(text(route.query.from)),
    to: ymd(text(route.query.to)),
    payee_type: oneOf(text(route.query.payee_type), ['client', 'owner', 'other'] as const),
    payment_type: oneOf(text(route.query.payment_type), [
      'refund',
      'owner_loan',
      'expense',
    ] as const),
    payment_method: oneOf(text(route.query.payment_method), [
      'cash',
      'bank',
      'mobile_banking',
    ] as const),
    expense_category: /^[a-z0-9_]{1,30}$/.test(text(route.query.expense_category))
      ? text(route.query.expense_category)
      : '',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  }
})
/** How many filters are in use (the Search filter button shows it). */
const filterCount = computed(
  () =>
    Object.entries(filters.value).filter(([key, value]) => key !== 'page' && Boolean(value)).length,
)
const hasFilters = computed(() => filterCount.value > 0)

function queryWith(changes: Partial<Filters>): LocationQuery {
  const next = { ...filters.value, page: 1, ...changes }
  const result: LocationQuery = {}
  for (const [key, value] of Object.entries(next)) {
    if (key === 'page') {
      if (Number(value) > 1) result.page = String(value)
    } else if (value) result[key] = String(value)
  }
  return result
}

function filterModel<K extends Exclude<keyof Filters, 'page' | 'q'>>(key: K) {
  return computed({
    get: () => filters.value[key],
    set: (value: Filters[K]) =>
      router.replace({ query: queryWith({ [key]: value } as Partial<Filters>) }),
  })
}
const from = filterModel('from')
const status = filterModel('status')
const to = filterModel('to')
const payeeType = filterModel('payee_type')
const paymentType = filterModel('payment_type')
const paymentMethod = filterModel('payment_method')
const expenseCategory = filterModel('expense_category')
/** The Expense type filter's choices: the expense types (Settings › Expense Types). */
const { options: expenseTypes } = useExpenseTypes()

const search = ref(filters.value.q)
const debounced = useDebounce(
  () => router.replace({ query: queryWith({ q: search.value.trim() }) }),
  300,
)

function clearFilters() {
  search.value = ''
  debounced.cancel()
  router.replace({ query: {} })
}

/* ---------- Loading ---------- */

const list = shallowRef<CashPaymentPage | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

/** Rows per page (the dropdown by the pagination): reload from page 1 when it changes. */
const perPage = usePerPage(() => load())

async function load() {
  const id = ++requestId
  const f = filters.value
  isLoading.value = true
  loadError.value = null
  try {
    const result = await listCashPayments({
      q: f.q || undefined,
      status: f.status || undefined,
      from: f.from || undefined,
      to: f.to || undefined,
      payee_type: f.payee_type || undefined,
      payment_type: f.payment_type || undefined,
      payment_method: f.payment_method || undefined,
      expense_category: f.expense_category || undefined,
      page: f.page,
      per_page: perPage.value,
    })
    if (id === requestId) list.value = result
  } catch (error) {
    if (id !== requestId || errorStatus(error) === 401) return
    loadError.value =
      errorStatus(error) === 422
        ? 'The “to” date must be on or after the “from” date.'
        : errorMessage(error, 'Could not load the payments. Please try again.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(
  () => JSON.stringify(filters.value),
  () => {
    if (search.value.trim() !== filters.value.q) search.value = filters.value.q
    load()
  },
  { immediate: true },
)

const pageLink = (page: number) => ({ query: queryWith({ ...filters.value, page }) })

/* ---------- Approve / return (approvers) ---------- */

const actions = useApprovalActions(load)
/** Correcting an approved entry: request, then the edit the super admin allowed. */
const editRequest = useEditRequest(load)

/* ---------- History (approved and cancelled entries) ---------- */

const historyOpen = ref(false)
const historyFor = ref<{ type: EditableType; id: number; label: string } | null>(null)
const hasHistory = (entry: { status: ApprovalStatus }) =>
  entry.status === 'approved' || entry.status === 'cancelled'
function openHistory(entry: Parameters<typeof approvalTarget>[0]) {
  historyFor.value = approvalTarget(entry)
  historyOpen.value = true
}
const approvalTarget = (entry: { id: number; payment_no: string }) => ({
  type: 'cash-payments' as const,
  id: entry.id,
  label: `Payment ${entry.payment_no}`,
})

/* ---------- Create / edit ---------- */

const formOpen = ref(false)
const editing = ref<CashPayment | null>(null)
/** Editing an approved entry the super admin allowed (saved as a draft for approval). */
const correcting = ref(false)
const presetParty = ref<Party | null>(null)

function openCreate() {
  editing.value = null
  presetParty.value = null
  formOpen.value = true
}

function openEdit(payment: CashPayment) {
  correcting.value = false
  editing.value = payment
  formOpen.value = true
}

function openCorrection(payment: CashPayment) {
  editing.value = payment
  correcting.value = true
  formOpen.value = true
}

function onCorrected(payment: CashPayment) {
  editRequest.submitted(approvalTarget(payment).label)
}

// From the ledger: ?new=1&party=<id> opens the form for that party, then drops the params.
watch(
  () => route.query.new,
  async (value) => {
    if (value !== '1') return
    const partyId = Number(text(route.query.party))
    const rest = { ...route.query }
    delete rest.new
    delete rest.party
    router.replace({ query: rest })
    editing.value = null
    presetParty.value = null
    if (Number.isInteger(partyId) && partyId > 0) {
      try {
        presetParty.value = await fetchParty(partyId)
      } catch {
        // The form opens without a payee.
      }
    }
    formOpen.value = true
  },
  { immediate: true },
)

function onSaved(payment: CashPayment, created: boolean) {
  toast.success(
    created
      ? `Payment ${payment.payment_no} saved for approval: ৳ ${formatMoney(payment.amount)} to ${payment.payee_name}.`
      : `Payment ${payment.payment_no} updated.`,
  )
  load()
  refreshCash()
}

/* ---------- Delete (admins) ---------- */

const deleteTarget = ref<CashPayment | null>(null)
const deleteOpen = ref(false)
const deleteBusy = ref(false)
const deleteError = ref<string | null>(null)

function askDelete(payment: CashPayment) {
  deleteTarget.value = payment
  deleteError.value = null
  deleteOpen.value = true
}

async function confirmDelete() {
  const payment = deleteTarget.value
  if (!payment) return
  deleteBusy.value = true
  deleteError.value = null
  try {
    await deleteCashPayment(payment.id)
    deleteOpen.value = false
    toast.success(`Payment ${payment.payment_no} deleted.`)
    load()
    refreshCash()
  } catch (error) {
    if (errorStatus(error) !== 401)
      deleteError.value = errorMessage(error, 'Could not delete the payment. Please try again.')
  } finally {
    deleteBusy.value = false
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
/** An action in a row's "⋯" menu. */
const menuItemClass =
  'block w-full px-4 py-2 text-left text-sm font-semibold hover:bg-slate-50 disabled:opacity-50'

/** The cards over the list (user, 2026-12-24): approved totals and how many wait for approval. */
const totalCards = computed<TotalCard[] | null>(() => {
  const m = list.value?.meta
  if (!m) return null
  const cards: TotalCard[] = [
    {
      key: 'count',
      label: 'Payment Receipts',
      tone: 'border-l-indigo-900 text-indigo-900',
      value: m.totals.count,
    },
    {
      key: 'pending',
      label: 'Pending approval',
      tone: 'border-l-amber-500 text-amber-800',
      attrs: { 'data-pending-count': '' },
      value: m.pending.count,
    },
    {
      key: 'total',
      label: 'Total paid',
      tone: 'border-l-orange-600 text-orange-700',
      fill: 'bg-orange-50',
      attrs: { 'data-total-amount': '' },
      value: `৳ ${formatMoney(m.totals.amount)}`,
    },
    {
      key: 'cash',
      label: 'From cash in hand',
      tone: 'border-l-green-700 text-green-800',
      value: `৳ ${formatMoney(m.totals.cash)}`,
    },
    {
      key: 'bank',
      label: 'From bank',
      tone: 'border-l-blue-700 text-blue-800',
      value: `৳ ${formatMoney(m.totals.bank)}`,
    },
    {
      key: 'mobile',
      label: 'Mobile banking',
      tone: 'border-l-violet-600 text-violet-800',
      attrs: { 'data-total-mobile': '' },
      value: `৳ ${formatMoney(m.totals.mobile_banking)}`,
    },
  ]
  return cards
})
</script>

<template>
  <div>
    <div class="flex flex-wrap items-end justify-between gap-4">
      <h2 class="text-lg font-bold text-primary-900">Cash Payment</h2>
      <button
        v-if="can('accounts.prepare')"
        type="button"
        class="btn btn-accent"
        data-create
        @click="openCreate"
      >
        New payment
      </button>
    </div>

    <TotalCards v-if="totalCards" :cards="totalCards" columns="md:grid-cols-3 xl:grid-cols-6" />

    <section class="glass-card mt-4 p-4 sm:p-6" aria-label="Cash payments">
      <SearchFilterPanel :count="filterCount" @clear="clearFilters">
        <div class="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div class="sm:col-span-3 lg:col-span-2">
            <label :for="ids.search" class="block text-sm font-medium text-slate-700">Search</label>
            <input
              :id="ids.search"
              v-model="search"
              type="search"
              autocomplete="off"
              placeholder="Payment no, payee, purpose or bill no"
              :class="inputClass"
              data-search
              @input="debounced.run()"
            />
          </div>
          <div>
            <label :for="ids.from" class="block text-sm font-medium text-slate-700">From</label>
            <input :id="ids.from" v-model.lazy="from" type="date" :class="inputClass" data-from />
          </div>
          <div>
            <label :for="ids.to" class="block text-sm font-medium text-slate-700">To</label>
            <input :id="ids.to" v-model.lazy="to" type="date" :class="inputClass" data-to />
          </div>
          <div>
            <label :for="ids.who" class="block text-sm font-medium text-slate-700">Paid to</label>
            <select :id="ids.who" v-model="payeeType" :class="inputClass" data-payee-type-filter>
              <option value="">All</option>
              <option value="client">Parties</option>
              <option value="owner">Owners</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label :for="ids.type" class="block text-sm font-medium text-slate-700">For</label>
            <select
              :id="ids.type"
              v-model="paymentType"
              :class="inputClass"
              data-payment-type-filter
            >
              <option value="">All</option>
              <option value="refund">Refund</option>
              <option value="owner_loan">Owner loan</option>
              <option value="expense">Expense</option>
            </select>
          </div>
          <div>
            <label :for="ids.expense" class="block text-sm font-medium text-slate-700"
              >Expense type</label
            >
            <select
              :id="ids.expense"
              v-model="expenseCategory"
              :class="inputClass"
              data-expense-type-filter
            >
              <option value="">All</option>
              <option v-for="t in expenseTypes" :key="t.value" :value="t.value">
                {{ t.label }}
              </option>
            </select>
          </div>
          <div>
            <label :for="ids.via" class="block text-sm font-medium text-slate-700">Paid via</label>
            <select :id="ids.via" v-model="paymentMethod" :class="inputClass" data-method-filter>
              <option value="">All</option>
              <option value="cash">Cash in hand</option>
              <option value="bank">Bank</option>
              <option value="mobile_banking">Mobile banking</option>
            </select>
          </div>
          <div>
            <label :for="ids.status" class="block text-sm font-medium text-slate-700">Status</label>
            <select :id="ids.status" v-model="status" :class="inputClass" data-status-filter>
              <option value="">All</option>
              <option value="pending">Pending approval</option>
              <option value="approved">Approved</option>
              <option value="rejected">Returned</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
      </SearchFilterPanel>

      <div class="mt-6 border-t border-stroke pt-2" :aria-busy="isLoading">
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center" data-error>
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>

        <div v-else-if="!list" class="animate-pulse space-y-3 py-4" data-skeleton>
          <div v-for="n in 6" :key="n" class="h-4 rounded bg-slate-200" />
          <span class="sr-only">Loading payments…</span>
        </div>

        <div v-else-if="list.data.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{ hasFilters ? 'No payments match these filters.' : 'No payments yet.' }}
          </p>
          <button
            v-if="!hasFilters && can('accounts.prepare')"
            type="button"
            class="btn btn-accent mt-5 text-sm"
            @click="openCreate"
          >
            New payment
          </button>
        </div>

        <div v-else :class="{ 'opacity-60 transition-opacity': isLoading }">
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead :class="TABLE_HEAD">
                <tr>
                  <th scope="col" :class="TABLE_TH">Payment no</th>
                  <th scope="col" :class="TABLE_TH">Date</th>
                  <th scope="col" :class="TABLE_TH">Paid to</th>
                  <th scope="col" :class="TABLE_TH">For</th>
                  <th scope="col" :class="TABLE_TH">Paid via</th>
                  <th scope="col" :class="[TABLE_TH, 'text-right']">Amount</th>
                  <th scope="col" :class="TABLE_TH">Status</th>
                  <th scope="col" class="py-3"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke">
                <tr v-for="p in list.data" :key="p.id" class="align-top" :data-payment="p.id">
                  <td :class="[TABLE_TD, 'whitespace-nowrap']">
                    <span class="font-mono text-xs">{{ p.payment_no }}</span>
                    <!-- The payment voucher, in a new tab -->
                    <PrintLink
                      :to="{ name: 'accounts-cash-payment-print', params: { id: p.id } }"
                      :label="p.payment_no"
                      :approved="p.status !== 'rejected'"
                    />
                  </td>
                  <td :class="[TABLE_TD, 'whitespace-nowrap']">{{ toDisplayDate(p.date) }}</td>
                  <td :class="TABLE_TD">
                    <RouterLink
                      v-if="p.party"
                      :to="{ name: 'accounts-party-ledger', params: { id: p.party.id } }"
                      class="font-semibold text-primary-800 underline-offset-4 hover:underline"
                    >
                      {{ p.party.name }}
                    </RouterLink>
                    <span v-else class="font-semibold text-ink">{{ p.payee_name }}</span>
                    <span class="block text-xs text-muted">
                      <template v-if="p.party">
                        {{ p.party.code }} · {{ p.payee_type_label }} · {{ p.party.mobile }}
                      </template>
                      <template v-else>Other payee</template>
                    </span>
                    <span v-if="p.note" class="block text-xs text-muted">{{ p.note }}</span>
                  </td>
                  <td :class="TABLE_TD">
                    {{ p.expense_category_label ?? p.payment_type_label }}
                    <span v-if="p.purpose" class="block text-xs text-muted">{{ p.purpose }}</span>
                    <span v-if="p.bill_no" class="block text-xs text-muted" data-bill-no>
                      Bill no. {{ p.bill_no }}
                    </span>
                    <button
                      v-if="p.bill_copy"
                      type="button"
                      class="mt-0.5 text-xs font-semibold text-primary-700 underline-offset-4 hover:underline print:hidden"
                      data-view-bill-copy
                      @click="viewBillCopy(p)"
                    >
                      Bill copy<span class="sr-only"> of {{ p.payment_no }}</span>
                    </button>
                  </td>
                  <td :class="TABLE_TD">
                    {{ p.payment_method_label }}
                    <span v-if="p.payment_method === 'bank'" class="block text-xs text-muted">
                      {{ p.bank_name }}, {{ p.bank_branch }}
                      <template v-if="p.bank_account_number">
                        <br />{{ p.bank_account_name }} · {{ p.bank_account_number }}
                      </template>
                    </span>
                    <span
                      v-else-if="p.payment_method === 'mobile_banking'"
                      class="block text-xs text-muted"
                    >
                      {{ p.mobile_provider_label }}, {{ p.mobile_number }}
                    </span>
                    <!-- Cash deposited to their bank or sent by mobile banking (user, 2026-12-24). -->
                    <span
                      v-else-if="p.cash_handover === 'bank_deposit'"
                      class="block text-xs text-muted"
                      data-handover
                    >
                      Deposited to {{ p.bank_name }}, {{ p.bank_branch }} <br />{{
                        p.bank_account_name
                      }}
                      · {{ p.bank_account_number }}
                    </span>
                    <span
                      v-else-if="p.cash_handover === 'mobile_send'"
                      class="block text-xs text-muted"
                      data-handover
                    >
                      Sent by {{ p.mobile_provider_label }}, {{ p.mobile_number }}
                    </span>
                  </td>
                  <td
                    :class="[TABLE_TD, 'text-right font-semibold tabular-nums whitespace-nowrap']"
                  >
                    <span :class="{ 'text-red-700 line-through': p.status === 'cancelled' }">{{
                      formatMoney(p.amount)
                    }}</span>
                  </td>
                  <td :class="TABLE_TD">
                    <ApprovalBadge
                      :status="p.status"
                      :label="p.status_label"
                      :reason="p.return_reason"
                      :by="p.returned_by"
                      :cancel-reason="p.cancel_reason"
                      :cancelled-by="p.cancelled_by"
                    />
                    <span v-if="p.approved_by" class="block text-xs text-muted"
                      >by {{ p.approved_by }}</span
                    >
                    <EditRequestBadge v-if="p.edit_request" :request="p.edit_request" />
                  </td>
                  <td class="py-3">
                    <!-- Approve, return, edit and delete: under the "⋯" menu -->
                    <div class="flex justify-end">
                      <RowMenu
                        v-if="
                          p.can.approve ||
                          p.can.send_back ||
                          p.can.update ||
                          p.can.delete ||
                          p.can.request_edit ||
                          p.can.request_cancel ||
                          hasHistory(p) ||
                          p.can.submit_edit
                        "
                        :label="`Actions for ${p.payment_no}`"
                      >
                        <button
                          v-if="p.can.approve"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-green-800']"
                          :disabled="actions.isBusy(approvalTarget(p))"
                          data-approve
                          @click="actions.approve(approvalTarget(p))"
                        >
                          Approve
                        </button>
                        <button
                          v-if="p.can.send_back"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-amber-800']"
                          data-return
                          @click="actions.askReturn(approvalTarget(p))"
                        >
                          Return
                        </button>
                        <button
                          v-if="p.can.update"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-primary-800']"
                          data-edit
                          @click="openEdit(p)"
                        >
                          Edit
                        </button>
                        <button
                          v-if="p.can.submit_edit"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-primary-800']"
                          data-correct
                          @click="openCorrection(p)"
                        >
                          Edit (allowed)
                        </button>
                        <button
                          v-if="p.can.request_edit"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-primary-800']"
                          data-request-edit
                          @click="
                            editRequest.ask({
                              ...approvalTarget(p),
                              amount: p.amount,
                              date: p.date,
                              who: p.payee_name,
                            })
                          "
                        >
                          Request edit
                        </button>
                        <button
                          v-if="p.can.request_cancel"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-red-700']"
                          data-request-cancel
                          @click="
                            editRequest.ask(
                              {
                                ...approvalTarget(p),
                                amount: p.amount,
                                date: p.date,
                                who: p.payee_name,
                              },
                              'cancel',
                            )
                          "
                        >
                          Request cancel
                        </button>
                        <button
                          v-if="hasHistory(p)"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-slate-700']"
                          data-history
                          @click="openHistory(p)"
                        >
                          History
                        </button>
                        <button
                          v-if="p.can.delete"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-red-700']"
                          data-delete
                          @click="askDelete(p)"
                        >
                          Delete
                        </button>
                      </RowMenu>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <ListPager :meta="list.meta" :page-link="pageLink" />
        </div>
      </div>
    </section>

    <CashPaymentFormDialog
      v-model:open="formOpen"
      :correction="correcting && !!editing"
      @corrected="onCorrected"
      :payment="editing"
      :preset-party="presetParty"
      @saved="onSaved"
    />

    <ReturnReasonDialog
      v-model:open="actions.returnOpen.value"
      :title="`Return ${actions.returnTarget.value?.label ?? ''}`"
      :busy="actions.returnBusy.value"
      :error="actions.returnError.value"
      @confirm="actions.confirmReturn"
    />

    <ConfirmDialog
      v-model:open="deleteOpen"
      title="Delete payment"
      confirm-label="Delete"
      danger
      :busy="deleteBusy"
      :error="deleteError"
      @confirm="confirmDelete"
    >
      <p v-if="deleteTarget">
        Delete payment <strong>{{ deleteTarget.payment_no }}</strong> of
        <strong>৳ {{ formatMoney(deleteTarget.amount) }}</strong> to {{ deleteTarget.payee_name }}?
        <template v-if="deleteTarget.party">Its line in the ledger is removed too.</template>
        This cannot be undone.
      </p>
    </ConfirmDialog>

    <ReturnReasonDialog
      v-model:open="editRequest.open.value"
      :title="`Request ${editRequest.kind.value === 'cancel' ? 'cancel' : 'edit'} of ${editRequest.target.value?.label ?? ''}`"
      :busy="editRequest.busy.value"
      :error="editRequest.error.value"
      :placeholder="
        editRequest.kind.value === 'cancel'
          ? 'e.g. Entered by mistake: the party did not pay'
          : 'e.g. The amount should be 50,000, not 5,00,000'
      "
      :missing-text="
        editRequest.kind.value === 'cancel'
          ? 'Write why this entry must be cancelled.'
          : 'Write what is wrong and what it should be.'
      "
      confirm-label="Send to super admin"
      busy-label="Sending…"
      @confirm="editRequest.confirm"
    >
      <dl
        v-if="editRequest.target.value"
        class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-stroke bg-slate-50 px-3 py-2.5 text-sm"
        data-request-edit-entry
      >
        <dt class="text-muted">Entry</dt>
        <dd class="font-semibold">{{ editRequest.target.value.label }}</dd>
        <template v-if="editRequest.target.value.date">
          <dt class="text-muted">Date</dt>
          <dd>{{ toDisplayDate(editRequest.target.value.date) }}</dd>
        </template>
        <template v-if="editRequest.target.value.who">
          <dt class="text-muted">Paid to</dt>
          <dd>{{ editRequest.target.value.who }}</dd>
        </template>
        <dt class="text-muted">Amount</dt>
        <dd class="font-semibold tabular-nums" data-request-edit-amount>
          ৳ {{ formatMoney(editRequest.target.value.amount ?? 0) }}
        </dd>
      </dl>
      <p
        v-if="editRequest.kind.value === 'cancel'"
        class="text-sm text-muted"
        data-request-cancel-note
      >
        The super admin must approve the cancel. Then the entry no longer counts anywhere (cash,
        bank, cash book, ledger, Payment Report), but it is kept on record as Cancelled.
      </p>
      <p v-else class="text-sm text-muted" data-request-edit-note>
        This entry is approved and locked. The super admin must allow the edit; until your edit is
        approved, the entry counts as it is.
      </p>
    </ReturnReasonDialog>

    <EntryHistoryDialog
      v-model:open="historyOpen"
      :type="historyFor?.type ?? null"
      :id="historyFor?.id ?? null"
      :label="historyFor?.label ?? ''"
    />
  </div>
</template>
