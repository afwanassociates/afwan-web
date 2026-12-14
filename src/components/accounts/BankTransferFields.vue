<script setup lang="ts">
import { onMounted, ref, useId } from 'vue'
import { lookupBankAccounts } from '@/api/bankAccounts'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { CompanyBankAccountSummary } from '@/types/bankAccounts'

/**
 * The bank part of a cash payment or receipt (user, 2026-12-14): our account (picked from the
 * accounts head's Bank Accounts list) and the other side's bank (typed; the form fills it from
 * last time). On a payment our account is the sender and the payee's bank the receiver; on a
 * receipt the party's bank is the sender and our account the receiver.
 */
const accountId = defineModel<number | null>('accountId', { required: true })
const bankName = defineModel<string>('bankName', { required: true })
const bankBranch = defineModel<string>('bankBranch', { required: true })
const accountName = defineModel<string>('accountName', { required: true })
const accountNumber = defineModel<string>('accountNumber', { required: true })
const props = defineProps<{
  direction: 'payment' | 'receipt'
  errors: Record<string, string>
  /** The entry's own account when editing (it may be inactive now: still shown). */
  current?: CompanyBankAccountSummary | null
  /** "Filled from …" under the other side's bank, when the form filled it. */
  filledNote?: string | null
}>()

const id = useId()
const accounts = ref<CompanyBankAccountSummary[] | null>(null)
const loadError = ref<string | null>(null)

onMounted(async () => {
  try {
    const active = await lookupBankAccounts()
    const current = props.current
    accounts.value =
      current && !active.some((a) => a.id === current.id) ? [current, ...active] : active
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load our bank accounts.')
    accounts.value = props.current ? [props.current] : []
  }
})

const isPayment = props.direction === 'payment'
const ourTitle = isPayment ? 'Sender: our bank account' : 'Receiver: our bank account'
const ourLabel = isPayment ? 'Paid from our account' : 'Received into our account'
const otherTitle = isPayment ? 'Receiver bank' : 'Sender bank'
const otherHint = isPayment ? 'The bank the money was sent to.' : 'The bank the money came from.'

const FIELDS = [
  { key: 'bank_account_name', label: 'Account name', max: 150, numeric: false },
  { key: 'bank_account_number', label: 'Account number', max: 40, numeric: true },
  { key: 'bank_name', label: 'Bank name', max: 150, numeric: false },
  { key: 'bank_branch', label: 'Branch name', max: 150, numeric: false },
] as const
const models = {
  bank_account_name: accountName,
  bank_account_number: accountNumber,
  bank_name: bankName,
  bank_branch: bankBranch,
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
const border = (field: string) => (props.errors[field] ? 'border-red-500' : 'border-slate-300')
</script>

<template>
  <div class="flex flex-col gap-4" data-bank-transfer>
    <fieldset
      class="rounded-lg border border-slate-200 p-4"
      :class="isPayment ? 'order-1' : 'order-2'"
      data-our-account
    >
      <legend class="px-1 text-sm font-semibold text-ink">{{ ourTitle }}</legend>
      <label :for="`${id}-ours`" class="block text-sm font-medium text-slate-700">
        {{ ourLabel }}<span class="text-red-700" aria-hidden="true"> *</span>
      </label>
      <select
        :id="`${id}-ours`"
        :value="accountId ?? ''"
        :class="[inputClass, border('company_bank_account_id')]"
        :aria-invalid="errors.company_bank_account_id ? 'true' : undefined"
        :disabled="accounts === null"
        data-input="company_bank_account_id"
        @change="
          accountId = ($event.target as HTMLSelectElement).value
            ? Number(($event.target as HTMLSelectElement).value)
            : null
        "
      >
        <option value="" disabled>
          {{ accounts === null ? 'Loading…' : 'Choose our bank account' }}
        </option>
        <option v-for="a in accounts ?? []" :key="a.id" :value="a.id">{{ a.label }}</option>
      </select>
      <p v-if="errors.company_bank_account_id" class="mt-1 text-sm text-red-700">
        {{ errors.company_bank_account_id }}
      </p>
      <p v-else-if="loadError" class="mt-1 text-sm text-red-700">{{ loadError }}</p>
      <p
        v-else-if="accounts && accounts.length === 0"
        class="mt-1 text-sm text-amber-800"
        data-no-accounts
      >
        No bank account of ours yet. The accounts head adds them on the Bank Accounts page.
      </p>
    </fieldset>

    <fieldset
      class="rounded-lg border border-slate-200 p-4"
      :class="isPayment ? 'order-2' : 'order-1'"
      data-other-bank
    >
      <legend class="px-1 text-sm font-semibold text-ink">{{ otherTitle }}</legend>
      <p class="text-xs text-muted">
        {{ otherHint }}
        <span v-if="filledNote" class="font-medium text-primary-800" data-filled-note>{{
          filledNote
        }}</span>
      </p>
      <div class="mt-2 grid gap-4 sm:grid-cols-2">
        <div v-for="f in FIELDS" :key="f.key" :data-field="f.key">
          <label :for="`${id}-${f.key}`" class="block text-sm font-medium text-slate-700">
            {{ f.label }}<span class="text-red-700" aria-hidden="true"> *</span>
          </label>
          <input
            :id="`${id}-${f.key}`"
            v-model="models[f.key].value"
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
  </div>
</template>
