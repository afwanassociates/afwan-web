<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { createBankAccount, updateBankAccount } from '@/api/bankAccounts'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'
import type { CompanyBankAccount, CompanyBankAccountPayload } from '@/types/bankAccounts'

/**
 * Add or edit one of our bank accounts (the accounts head). Every field but notes is required.
 * Held by (user, 2026-12-15): the company, or another person whose own account holds company
 * money; it counts as ours either way.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ account: CompanyBankAccount | null }>()
const emit = defineEmits<{ saved: [account: CompanyBankAccount, created: boolean] }>()

const id = useId()
const FIELDS = [
  { key: 'bank_name', label: 'Bank name', required: true, max: 150 },
  { key: 'branch', label: 'Branch', required: true, max: 150 },
  { key: 'account_name', label: 'Account name', required: true, max: 150 },
  { key: 'account_number', label: 'Account number', required: true, max: 40 },
  { key: 'notes', label: 'Notes', required: false, max: 500 },
] as const
type Key = (typeof FIELDS)[number]['key']

const form = ref<Record<Key, string>>({
  bank_name: '',
  branch: '',
  account_name: '',
  account_number: '',
  notes: '',
})
const heldByPerson = ref(false)
const heldBy = ref('')
const errors = ref<Record<string, string>>({})
const banner = ref<string | null>(null)
const isSaving = ref(false)

const title = computed(() => (props.account ? 'Edit bank account' : 'New bank account'))

watch(open, (isOpen) => {
  if (!isOpen) return
  const a = props.account
  form.value = {
    bank_name: a?.bank_name ?? '',
    branch: a?.branch ?? '',
    account_name: a?.account_name ?? '',
    account_number: a?.account_number ?? '',
    notes: a?.notes ?? '',
  }
  heldByPerson.value = Boolean(a?.held_by)
  heldBy.value = a?.held_by ?? ''
  errors.value = {}
  banner.value = null
})

const squish = (value: string) => value.trim().replace(/\s+/g, ' ')

async function save() {
  if (isSaving.value) return
  banner.value = null
  const e: Record<string, string> = {}
  for (const f of FIELDS)
    if (f.required && !squish(form.value[f.key])) e[f.key] = `Enter the ${f.label.toLowerCase()}.`
  const number = form.value.account_number.replace(/\s+/g, '')
  if (number && !/^[0-9A-Za-z-]+$/.test(number))
    e.account_number = 'Use only digits, letters and dashes.'
  if (heldByPerson.value && !squish(heldBy.value))
    e.held_by = 'Enter the name of the person who holds this account.'
  errors.value = e
  if (Object.keys(e).length) return

  const payload: CompanyBankAccountPayload = {
    bank_name: squish(form.value.bank_name),
    branch: squish(form.value.branch),
    account_name: squish(form.value.account_name),
    account_number: number,
    held_by: heldByPerson.value ? squish(heldBy.value) : null,
    notes: squish(form.value.notes) || null,
  }
  isSaving.value = true
  try {
    const saved = props.account
      ? await updateBankAccount(props.account.id, payload)
      : await createBankAccount(payload)
    emit('saved', saved, !props.account)
    open.value = false
  } catch (error) {
    const status = errorStatus(error)
    if (status === 422) {
      errors.value = fieldErrors(error)
      if (Object.keys(errors.value).length === 0) banner.value = errorMessage(error)
    } else if (status === 403) {
      banner.value = 'Only the accounts head keeps our bank accounts.'
    } else if (status !== 401) {
      banner.value = errorMessage(error, 'Could not save the bank account. Please try again.')
    }
  } finally {
    isSaving.value = false
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 focus:border-primary-600'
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
    <form class="space-y-4" novalidate @submit.prevent="save">
      <div v-for="f in FIELDS" :key="f.key" :data-field="f.key">
        <label :for="`${id}-${f.key}`" class="block text-sm font-medium text-slate-700">
          {{ f.label }}<span v-if="f.required" class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="`${id}-${f.key}`"
          v-model="form[f.key]"
          type="text"
          :maxlength="f.max"
          autocomplete="off"
          :class="[
            inputClass,
            errors[f.key] ? 'border-red-500' : 'border-slate-300',
            f.key === 'account_number' ? 'tabular-nums' : '',
          ]"
          :aria-invalid="errors[f.key] ? 'true' : undefined"
        />
        <p v-if="errors[f.key]" class="mt-1 text-sm text-red-700">{{ errors[f.key] }}</p>
      </div>
      <fieldset data-field="held_by">
        <legend class="block text-sm font-medium text-slate-700">Account held by</legend>
        <div class="mt-1 flex flex-wrap gap-x-6 gap-y-2">
          <label class="inline-flex items-center gap-2 text-sm text-slate-800">
            <input v-model="heldByPerson" type="radio" :value="false" data-held-company />
            Company
          </label>
          <label class="inline-flex items-center gap-2 text-sm text-slate-800">
            <input v-model="heldByPerson" type="radio" :value="true" data-held-person />
            Other person
          </label>
        </div>
        <template v-if="heldByPerson">
          <label :for="`${id}-held-by`" class="mt-3 block text-sm font-medium text-slate-700">
            Person's name<span class="text-red-700" aria-hidden="true"> *</span>
          </label>
          <input
            :id="`${id}-held-by`"
            v-model="heldBy"
            type="text"
            maxlength="150"
            autocomplete="off"
            placeholder="e.g. Md. Karim (owner)"
            :class="[inputClass, errors.held_by ? 'border-red-500' : 'border-slate-300']"
            :aria-invalid="errors.held_by ? 'true' : undefined"
          />
          <p v-if="errors.held_by" class="mt-1 text-sm text-red-700">{{ errors.held_by }}</p>
          <p v-else class="mt-1 text-xs text-muted">
            Company money kept in this person's account. It counts like our own accounts.
          </p>
        </template>
      </fieldset>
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
          {{ isSaving ? 'Saving…' : account ? 'Save changes' : 'Add account' }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
