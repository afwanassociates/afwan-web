<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import SearchSelect from '@/components/SearchSelect.vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { saveStepRates } from '@/api/accounts'
import { fetchCompanyReport, fetchReportReferences } from '@/api/reports'
import { useToast } from '@/composables/useToast'
import { formatMoney, parseAmount } from '@/lib/accounts'
import { countryName } from '@/lib/companyReport'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { StepAmounts, StepRate } from '@/types/accounts'
import type { CompanySummary, ReferenceSummary } from '@/types/passport'

/**
 * Sets a reference's passport step payment (the accounts head; Party Rates › Passport step
 * payment, user 2026-12-10), apart from its price: what it pays per passport when each step is
 * done, Fit, Calling and Visa; Flight is the rest of each passport's price. For all its
 * companies, or for one company (user, 2026-12-15), used instead for that company. With `rate`
 * it edits that one (and can remove it); without, the party and the company are chosen here.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  /** Every passport step payment now (to warn when the chosen party already has one). */
  stepRates: StepRate[]
  rate?: StepRate | null
}>()
const emit = defineEmits<{ saved: [] }>()

const STEPS: { key: keyof StepAmounts; label: string }[] = [
  { key: 'medical', label: 'Fit (medical)' },
  { key: 'calling', label: 'Calling' },
  { key: 'visa', label: 'Visa' },
]

const id = useId()
const toast = useToast()
const party = ref<ReferenceSummary | null>(null)
/** Empty: all companies. */
const company = ref<CompanySummary | null>(null)
const values = ref<Record<keyof StepAmounts, string>>({ medical: '', calling: '', visa: '' })
const updateExisting = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)

watch(open, (isOpen) => {
  if (!isOpen) return
  party.value = null
  company.value = null
  const saved = props.rate?.steps
  values.value = {
    medical: saved ? String(saved.medical) : '',
    calling: saved ? String(saved.calling) : '',
    visa: saved ? String(saved.visa) : '',
  }
  updateExisting.value = false
  error.value = null
})

const partyId = computed(() => props.rate?.reference.id ?? party.value?.id ?? null)
const companyId = computed(() =>
  props.rate ? (props.rate.company?.id ?? null) : (company.value?.id ?? null),
)
/** The chosen party's step payment for the chosen company (or all), when adding one it has. */
const existing = computed(() =>
  !props.rate && partyId.value
    ? (props.stepRates.find(
        (r) => r.reference.id === partyId.value && (r.company?.id ?? null) === companyId.value,
      ) ?? null)
    : null,
)
/** Its passports' lowest and highest price (known once it has a step payment). */
const prices = computed(() => {
  const row = props.rate ?? existing.value
  return row && row.price_low !== null && row.price_high !== null
    ? { low: row.price_low, high: row.price_high }
    : null
})

/** The typed amounts (empty: 0), or the first error. */
function read(): { amounts: StepAmounts; error?: string } {
  const amounts: StepAmounts = { medical: 0, calling: 0, visa: 0 }
  for (const step of STEPS) {
    const parsed = parseAmount(values.value[step.key], { allowZero: true })
    if (parsed.error) return { amounts, error: `${step.label}: ${parsed.error}` }
    amounts[step.key] = parsed.amount ?? 0
  }
  return { amounts }
}
const sum = computed(() => {
  const { amounts } = read()
  return amounts.medical + amounts.calling + amounts.visa
})

const fetchReferences = (q: string) => fetchReportReferences({ q })
async function fetchCompanies(q: string): Promise<CompanySummary[]> {
  const { data } = await fetchCompanyReport({ search: q || undefined, per_page: 20 })
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    country: { code: c.country_code, name: countryName(c.country_code) },
  }))
}
const companySubtitle = (item: CompanySummary) => item.country?.name ?? ''

const title = computed(() =>
  props.rate
    ? `Passport step payment: ${props.rate.reference.name} · ${props.rate.company?.name ?? 'All companies'}`
    : 'Add passport step payment',
)

async function save(remove = false) {
  if (!partyId.value) {
    error.value = 'Choose the party.'
    return
  }
  const { amounts, error: readError } = read()
  if (!remove && readError) {
    error.value = readError
    return
  }
  if (!remove && sum.value <= 0) {
    error.value = 'Enter at least one step amount.'
    return
  }
  if (!remove && prices.value && sum.value - prices.value.low > 0.004) {
    error.value = `Fit, Calling and Visa add up to more than the lowest price of this party's passports (${formatMoney(prices.value.low)}). Flight takes the rest of each price.`
    return
  }
  if (saving.value) return
  saving.value = true
  error.value = null
  try {
    const result = await saveStepRates(
      partyId.value,
      companyId.value,
      remove ? null : amounts,
      updateExisting.value,
    )
    const returned = result.returned
      ? ` ${result.returned} returned passport${result.returned === 1 ? '' : 's'} got the new charge.`
      : ''
    toast.success(
      (remove ? 'Passport step payment removed.' : 'Passport step payment saved.') + returned,
    )
    open.value = false
    emit('saved')
  } catch (e) {
    if (errorStatus(e) !== 401) error.value = errorMessage(e, 'Could not save. Please try again.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <BaseDialog v-model:open="open" :title="title" :busy="saving">
    <p
      v-if="error"
      role="alert"
      class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
      data-error
    >
      {{ error }}
    </p>
    <form class="space-y-4" novalidate @submit.prevent="save()">
      <p class="text-sm text-muted">
        What this party pays per passport when each step is done. Leave the company empty for all
        its companies, or choose one company to give it its own amounts. Flight is the rest of each
        passport's price. Without a passport step payment the whole price is due once it is fit.
      </p>
      <div v-if="!rate" data-field="party">
        <SearchSelect
          v-model="party"
          :fetch="fetchReferences"
          :subtitle-of="(item: ReferenceSummary) => item.type_label"
          label="Reference / party"
          placeholder="Search party…"
          clearable
          data-new-party
        />
      </div>
      <div v-if="!rate" data-field="company">
        <SearchSelect
          v-model="company"
          :fetch="fetchCompanies"
          :subtitle-of="companySubtitle"
          label="Company"
          placeholder="All companies (or search one)…"
          clearable
          data-new-company
        />
        <p v-if="existing" class="mt-1 text-xs text-amber-800" data-has-steps>
          {{ existing.reference.name }} already has a passport step payment for
          {{ existing.company?.name ?? 'all companies' }}. Saving changes it.
        </p>
      </div>

      <div class="grid gap-3 sm:grid-cols-3">
        <div v-for="step in STEPS" :key="step.key">
          <label :for="`${id}-${step.key}`" class="block text-sm font-medium text-slate-700">{{
            step.label
          }}</label>
          <input
            :id="`${id}-${step.key}`"
            v-model="values[step.key]"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="0"
            class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 tabular-nums"
            :data-step="step.key"
          />
        </div>
      </div>
      <p v-if="prices" class="text-sm" data-flight>
        <span v-if="sum - prices.low > 0.004" class="font-semibold text-red-700">
          The steps add up to {{ formatMoney(sum) }}, more than the lowest passport price ({{
            formatMoney(prices.low)
          }}).
        </span>
        <template v-else-if="prices.low === prices.high">
          Flight: <strong class="tabular-nums">{{ formatMoney(prices.low - sum) }}</strong> (the
          rest of {{ formatMoney(prices.low) }}).
        </template>
        <template v-else>
          Flight: the rest of each passport's price,
          <strong class="tabular-nums"
            >{{ formatMoney(prices.low - sum) }} to {{ formatMoney(prices.high - sum) }}</strong
          >.
        </template>
      </p>

      <label class="flex items-start gap-2 text-sm text-slate-700">
        <input
          v-model="updateExisting"
          type="checkbox"
          class="mt-0.5 h-4 w-4 rounded border-slate-300"
          data-update-existing
        />
        <span>
          Also change passports already returned
          <span class="block text-xs text-muted">
            A returned passport owes the steps it had done. Leave this off to keep what returned
            passports owe now. Cleared passports never change.
          </span>
        </span>
      </label>

      <div class="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <button
          v-if="rate"
          type="button"
          class="rounded-full px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50"
          :disabled="saving"
          data-action="remove"
          @click="save(true)"
        >
          Remove passport step payment
        </button>
        <span v-else />
        <div class="flex flex-col-reverse gap-3 sm:flex-row">
          <button
            type="button"
            class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
            :disabled="saving"
            @click="open = false"
          >
            Cancel
          </button>
          <button type="submit" class="btn btn-primary" :disabled="saving" data-action="save">
            {{ saving ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
    </form>
  </BaseDialog>
</template>
