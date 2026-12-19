<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import SearchSelect from '@/components/SearchSelect.vue'
import { fetchStepDues } from '@/api/accounts'
import { fetchCompanyReport, fetchReportReferences } from '@/api/reports'
import { usePageHeading } from '@/composables/usePageHeading'
import { formatMoney } from '@/lib/accounts'
import { countryName } from '@/lib/companyReport'
import { errorMessage, errorStatus } from '@/lib/errors'
import { can } from '@/lib/permissions'
import type { StepDueCell, StepDueRow, StepDues } from '@/types/accounts'
import type { CompanySummary, ReferenceSummary } from '@/types/passport'

/**
 * Step payments (user, 2026-12-10), laid out like the agent sheet: one row per reference and
 * company; for each step (Fit, Calling, Visa, Flight) how many passports have done it, the
 * reference's amount per passport, the total, what was paid (filling Fit first) and what is
 * due; then the row's total due. A reference without step amounts owes each passport's whole
 * price once it is fit (no step split). The step amounts are set on Party Rates.
 */
const HEADING = {
  title: 'Passport Step Payment Report',
  subtitle:
    'Per reference and company: passports per step, the rate, what was paid and what is due.',
}
usePageHeading(() => HEADING)

const report = shallowRef<StepDues | null>(null)
const loadError = ref<string | null>(null)
const loading = ref(false)
const reference = ref<ReferenceSummary | null>(null)
const company = ref<CompanySummary | null>(null)
let request = 0

async function load() {
  const current = ++request
  loading.value = true
  loadError.value = null
  try {
    const result = await fetchStepDues({
      reference_id: reference.value?.id,
      company_id: company.value?.id,
    })
    if (current === request) report.value = result
  } catch (error) {
    if (current === request && errorStatus(error) !== 401)
      loadError.value = errorMessage(
        error,
        'Could not load the passport step payments. Please try again.',
      )
  } finally {
    if (current === request) loading.value = false
  }
}
watch([reference, company], load, { immediate: true })

const fetchReferences = (query: string) => fetchReportReferences({ q: query })
async function fetchCompanies(query: string): Promise<CompanySummary[]> {
  const { data } = await fetchCompanyReport({ search: query || undefined, per_page: 20 })
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    country: { code: c.country_code, name: countryName(c.country_code) },
  }))
}

const steps = computed(() => report.value?.steps ?? [])
const rows = computed(() => report.value?.data ?? [])
const canSetPrices = computed(() => can('accounts.set_prices'))

const money = (value: number) => (Math.abs(value) < 0.005 ? '0' : formatMoney(value))
const rate = (row: StepDueRow, cell: StepDueCell) =>
  !row.has_steps ? '—' : cell.rate === null ? (cell.qty ? 'varies' : '—') : money(cell.rate)

function print() {
  window.print()
}

const th =
  'border border-stroke px-2 py-2 text-[11px] font-semibold tracking-wide whitespace-nowrap uppercase'
const td = 'border border-stroke px-2 py-1.5 tabular-nums whitespace-nowrap'
/** One colour per step, as on the sheet. */
const STEP_HEAD: Record<string, string> = {
  medical: 'bg-blue-600 text-white',
  calling: 'bg-slate-800 text-white',
  visa: 'bg-indigo-800 text-white',
  flight: 'bg-red-900 text-white',
}
</script>

<template>
  <div class="mx-auto max-w-[100rem]">
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <div class="glass-card flex flex-wrap items-end gap-3 p-4 print:hidden" data-filters>
      <div class="w-full sm:w-72">
        <SearchSelect
          v-model="reference"
          :fetch="fetchReferences"
          :subtitle-of="(item: ReferenceSummary) => item.type_label"
          label="Reference"
          placeholder="Search reference…"
          none-label="All references"
          clearable
          data-reference-filter
        />
      </div>
      <div class="w-full sm:w-72">
        <SearchSelect
          v-model="company"
          :fetch="fetchCompanies"
          :subtitle-of="(item: CompanySummary) => item.country?.name"
          label="Company"
          placeholder="Search company…"
          none-label="All companies"
          clearable
          data-company-filter
        />
      </div>
      <div class="ml-auto flex gap-2">
        <RouterLink
          :to="{ name: 'payment-report' }"
          class="rounded-full px-4 py-2 text-sm font-semibold text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50"
          >Payment report</RouterLink
        >
        <button type="button" class="btn btn-primary text-sm" data-print @click="print">
          Print
        </button>
      </div>
    </div>

    <p v-if="loadError" role="alert" class="glass-card mt-4 p-4 text-red-700">{{ loadError }}</p>

    <section
      v-else-if="report"
      class="glass-card mt-4 p-4 sm:p-6 print:p-0 print:shadow-none"
      aria-label="Passport step payment"
      :aria-busy="loading ? 'true' : 'false'"
    >
      <p class="text-sm text-muted print:hidden">
        Each step done adds its amount (Fit, Calling, Visa); Flight is the rest of the price. Paid
        money fills Fit first, then Calling, Visa and Flight. Waiting-for-approval receipts count as
        paid. Money is for the whole reference: what one passport does not owe pays the others. Only
        references with a fit passport are listed. Total due counts only passports at Fit, Calling
        done or Visa done (not flown ones).
        <template v-if="canSetPrices">
          Step amounts are set on
          <RouterLink
            :to="{ name: 'accounts-party-rates', query: { tab: 'steps' } }"
            class="font-semibold underline underline-offset-2"
            >Party Rates</RouterLink
          >.
        </template>
      </p>

      <p v-if="!rows.length" class="mt-6 py-6 text-center text-muted" data-empty>
        No reference has a passport at Fit or later.
      </p>

      <div v-else class="mt-4 overflow-x-auto">
        <table class="w-full border-collapse text-left text-xs" data-step-table>
          <thead>
            <tr class="bg-red-950 text-white">
              <th scope="col" rowspan="2" :class="th">Agent ID</th>
              <th scope="col" rowspan="2" :class="th">Agent name</th>
              <th scope="col" rowspan="2" :class="th">Company</th>
              <th
                v-for="s in steps"
                :key="s.key"
                scope="colgroup"
                colspan="5"
                :class="[th, 'text-center', STEP_HEAD[s.key]]"
              >
                {{ s.label }}
              </th>
              <th scope="col" rowspan="2" :class="[th, 'text-right']">Total due</th>
            </tr>
            <tr>
              <template v-for="s in steps" :key="s.key">
                <th scope="col" :class="[th, 'text-right', STEP_HEAD[s.key]]">Qty</th>
                <th scope="col" :class="[th, 'text-right', STEP_HEAD[s.key]]">Rate</th>
                <th scope="col" :class="[th, 'text-right', STEP_HEAD[s.key]]">Total</th>
                <th scope="col" :class="[th, 'text-right', STEP_HEAD[s.key]]">Paid</th>
                <th scope="col" :class="[th, 'text-right', STEP_HEAD[s.key]]">Due</th>
              </template>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="`${row.reference.id}-${row.company.id}`"
              :data-row="`${row.reference.id}-${row.company.id}`"
            >
              <td :class="[td, 'font-mono']">{{ row.reference.code }}</td>
              <td :class="[td, 'font-semibold whitespace-normal text-ink']">
                {{ row.reference.name }}
                <span v-if="row.reference.rl_number" class="block font-normal text-muted"
                  >RL {{ row.reference.rl_number }}</span
                >
              </td>
              <td :class="[td, 'whitespace-normal']">
                {{ row.company.name }}
                <span v-if="!row.has_steps" class="block text-amber-800" data-no-steps
                  >No step amounts: whole price due</span
                >
              </td>
              <template v-for="s in steps" :key="s.key">
                <td
                  :class="[
                    td,
                    'text-right',
                    row.steps[s.key].qty
                      ? 'bg-primary-50 text-base font-bold text-primary-900 print:bg-transparent'
                      : 'text-muted',
                  ]"
                  :data-cell="`${s.key}-qty`"
                >
                  {{ row.steps[s.key].qty }}
                </td>
                <td :class="[td, 'text-right']" :data-cell="`${s.key}-rate`">
                  {{ rate(row, row.steps[s.key]) }}
                </td>
                <td :class="[td, 'text-right']" :data-cell="`${s.key}-total`">
                  {{ money(row.steps[s.key].total) }}
                </td>
                <td :class="[td, 'text-right']" :data-cell="`${s.key}-paid`">
                  {{ money(row.steps[s.key].paid) }}
                </td>
                <td
                  :class="[td, 'text-right', row.steps[s.key].due > 0.004 ? 'text-red-700' : '']"
                  :data-cell="`${s.key}-due`"
                >
                  {{ money(row.steps[s.key].due) }}
                </td>
              </template>
              <td :class="[td, 'text-right font-bold']" data-cell="due">
                <span :class="row.due > 0.004 ? 'text-red-700' : 'text-green-800'">{{
                  money(row.due)
                }}</span>
                <span v-if="row.waiting > 0.004" class="block font-normal text-amber-700"
                  >{{ money(row.waiting) }} waiting approval</span
                >
                <span v-if="row.ahead > 0.004" class="block font-normal text-sky-700"
                  >{{ money(row.ahead) }} paid ahead</span
                >
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="bg-slate-100 font-bold" data-totals>
              <th scope="row" colspan="3" :class="[th, 'text-left']">Total</th>
              <template v-for="s in steps" :key="s.key">
                <td :class="[td, 'text-right text-base text-primary-900']" data-total-qty>
                  {{ report.totals.steps[s.key].qty }}
                </td>
                <td :class="td" />
                <td :class="[td, 'text-right']">{{ money(report.totals.steps[s.key].total) }}</td>
                <td :class="[td, 'text-right']">{{ money(report.totals.steps[s.key].paid) }}</td>
                <td :class="[td, 'text-right']">{{ money(report.totals.steps[s.key].due) }}</td>
              </template>
              <td :class="[td, 'text-right text-red-700']" data-total-due>
                {{ money(report.totals.due) }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  </div>
</template>
