<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SearchSelect from '@/components/SearchSelect.vue'
import StepPassportsDialog from '@/components/accounts/StepPassportsDialog.vue'
import { fetchStepDues } from '@/api/accounts'
import { fetchCompanyReport, fetchReportReferences } from '@/api/reports'
import { usePageHeading } from '@/composables/usePageHeading'
import { formatMoney } from '@/lib/accounts'
import { countryName } from '@/lib/companyReport'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { StepDueRow, StepDues, StepKey } from '@/types/accounts'
import type { CompanySummary, ReferenceSummary } from '@/types/passport'

/**
 * Step payments (user, 2026-12-10), laid out like the agent sheet: one row per reference and
 * company; for each step (Fit, Calling, Visa, Flight) how many passports have done it, the
 * reference's amount per passport, the total, what was paid (filling Fit first) and what is
 * due; then the row's total due. A reference without step amounts owes each passport's whole
 * price once it is fit (no step split). The step amounts are set on Party Rates.
 * The user's pick of four layouts (2026-12-19): step buttons over one simple table. All: passports
 * per step with the row's total, paid and due; one step (?step=): its passports, rate, total,
 * paid and due, only the rows that reached it. The headings and the Total row are pinned.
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

/** The step shown (?step=), or null for all of them. */
const route = useRoute()
const router = useRouter()
const step = computed(() => steps.value.find((s) => s.key === route.query.step) ?? null)
function showStep(key: string | null) {
  const query = { ...route.query }
  if (key) query.step = key
  else delete query.step
  router.replace({ query })
}

/** One step lists only the rows with passports that reached it. */
const rows = computed(() => {
  const all = report.value?.data ?? []
  const key = step.value?.key
  return key ? all.filter((row) => row.steps[key].qty > 0) : all
})

/** A row's amounts for a step: the slip charge always has them, other steps need step amounts. */
const hasAmounts = (row: StepDueRow, key: StepKey) => row.has_steps || key === 'slip'

/** Paid toward the steps done (an advance is not): what fills the step columns. */
const paidForSteps = (row: StepDueRow) =>
  row.has_steps
    ? steps.value.reduce((sum, s) => sum + row.steps[s.key].paid, 0)
    : Math.min(row.paid, row.total)

/** The Total, Paid and Due of a row; null: no amounts for this step (no step amounts set). */
const amounts = (row: StepDueRow) => {
  if (!step.value) return { total: row.total, paid: paidForSteps(row), due: row.due }
  return hasAmounts(row, step.value.key) ? row.steps[step.value.key] : null
}
const totals = computed(() => {
  const t = report.value!.totals
  if (step.value) return t.steps[step.value.key]
  return {
    total: t.total,
    paid: rows.value.reduce((sum, r) => sum + paidForSteps(r), 0),
    due: t.due,
  }
})

/** Short amounts: no .00 (paisa still show when there are any). */
const money = (value: number) =>
  Math.abs(value) < 0.005 ? '0' : formatMoney(value).replace(/\.00$/, '')
const rate = (row: StepDueRow) => {
  const cell = step.value && hasAmounts(row, step.value.key) ? row.steps[step.value.key] : null
  return !cell ? '—' : cell.rate === null ? 'varies' : money(cell.rate)
}

/** A count clicked: its passports in a window (user, 2026-12-30). */
const listOpen = ref(false)
const listRow = shallowRef<StepDueRow | null>(null)
const listStep = shallowRef<{ key: StepKey; label: string } | null>(null)
function showPassports(row: StepDueRow, key: StepKey) {
  listRow.value = row
  listStep.value = steps.value.find((s) => s.key === key) ?? null
  listOpen.value = true
}
const countButton =
  'rounded px-1.5 underline decoration-dotted underline-offset-4 hover:bg-primary-100 hover:decoration-solid focus-visible:outline-2 focus-visible:outline-primary-600'

/** Balance: negative = the party owes us (due), positive = money held (advance). */
const balanceClass = (b: number) =>
  b < -0.004 ? 'text-red-700' : b > 0.004 ? 'text-sky-700' : 'text-green-800'
const balanceWord = (b: number) => (b < -0.004 ? 'due' : b > 0.004 ? 'advance' : '')

function print() {
  window.print()
}

const th = 'px-2.5 py-2.5 text-xs font-semibold tracking-wide whitespace-nowrap uppercase'
const td = 'px-2.5 py-2 whitespace-nowrap tabular-nums'
</script>

<template>
  <div class="mx-auto max-w-[100rem]">
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <section
      class="glass-card p-3 sm:px-4 print:p-0 print:shadow-none"
      aria-label="Passport step payment"
      :aria-busy="loading ? 'true' : 'false'"
    >
      <div class="mb-3 flex flex-wrap items-center gap-2 print:hidden" data-filters>
        <div
          role="group"
          aria-label="Step"
          class="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 xl:mr-auto"
        >
          <button
            v-for="s in [null, ...steps]"
            :key="s?.key ?? 'all'"
            type="button"
            class="rounded-lg px-3 py-2 text-sm font-semibold transition-colors"
            :class="
              (step?.key ?? null) === (s?.key ?? null)
                ? 'bg-primary-900 text-white shadow-sm'
                : 'text-slate-700 hover:bg-white'
            "
            :aria-pressed="(step?.key ?? null) === (s?.key ?? null) ? 'true' : 'false'"
            :data-step="s?.key ?? 'all'"
            @click="showStep(s?.key ?? null)"
          >
            {{ s?.label ?? 'All' }}
            <span v-if="s && report" class="tabular-nums opacity-75" data-step-count>{{
              report.totals.steps[s.key].qty
            }}</span>
          </button>
        </div>
        <div class="w-full sm:w-48">
          <SearchSelect
            v-model="reference"
            :fetch="fetchReferences"
            :subtitle-of="(item: ReferenceSummary) => item.type_label"
            label="Reference"
            label-hidden
            placeholder="All references"
            none-label="All references"
            clearable
            data-reference-filter
          />
        </div>
        <div class="w-full sm:w-48">
          <SearchSelect
            v-model="company"
            :fetch="fetchCompanies"
            :subtitle-of="(item: CompanySummary) => item.country?.name"
            label="Company"
            label-hidden
            placeholder="All companies"
            none-label="All companies"
            clearable
            data-company-filter
          />
        </div>
        <button type="button" class="btn btn-primary text-sm" data-print @click="print">
          Print
        </button>
      </div>

      <p v-if="loadError" role="alert" class="py-4 text-red-700">{{ loadError }}</p>
      <p v-else-if="report && !rows.length" class="py-6 text-center text-muted" data-empty>
        {{
          step
            ? `No passport has reached ${step.label} yet.`
            : 'No reference has a passport at Fit or later.'
        }}
      </p>

      <!-- The headings and the Total row stay in place; only the rows scroll. -->
      <div
        v-else-if="report"
        class="step-scroll"
        role="region"
        aria-label="Step payments by reference and company"
        tabindex="0"
        data-table-scroll
      >
        <p class="mb-2 hidden font-semibold print:block">{{ step?.label ?? 'All steps' }}</p>
        <table class="step-table w-full text-left text-sm" data-step-table>
          <thead>
            <tr>
              <th scope="col" :class="th">Agent</th>
              <th scope="col" :class="th">Company</th>
              <template v-if="step">
                <th scope="col" :class="[th, 'text-right']">Passports</th>
                <th scope="col" :class="[th, 'text-right']">Rate</th>
              </template>
              <template v-else>
                <th v-for="s in steps" :key="s.key" scope="col" :class="[th, 'text-center']">
                  {{ s.label }}
                </th>
              </template>
              <th scope="col" :class="[th, 'text-right']">Total</th>
              <th scope="col" :class="[th, 'text-right']">Paid</th>
              <th scope="col" :class="[th, 'text-right']">Due</th>
              <th scope="col" :class="[th, 'text-right']">Received</th>
              <th scope="col" :class="[th, 'text-right']">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="`${row.reference.id}-${row.company.id}`"
              :data-row="`${row.reference.id}-${row.company.id}`"
            >
              <td :class="td" class="wide name agent">
                <span class="font-semibold text-ink">{{ row.reference.name }}</span>
                {{ ' '
                }}<span class="text-xs whitespace-nowrap text-muted"
                  >{{ row.reference.code
                  }}<template v-if="row.reference.rl_number">
                    · RL {{ row.reference.rl_number }}</template
                  ></span
                >
              </td>
              <td :class="td" class="wide name" data-company>
                {{ row.company.name }}
                <span v-if="!row.has_steps" class="block text-xs text-amber-800" data-no-steps
                  >No step amounts: whole price due</span
                >
              </td>
              <template v-if="step">
                <td
                  :class="[td, 'text-right font-bold text-primary-900']"
                  data-label="Passports"
                  data-cell="qty"
                >
                  <button
                    type="button"
                    :class="countButton"
                    :aria-label="`${row.steps[step.key].qty} passports at ${step.label}: show them`"
                    data-show-passports
                    @click="showPassports(row, step.key)"
                  >
                    {{ row.steps[step.key].qty }}
                  </button>
                </td>
                <td :class="[td, 'text-right']" data-label="Rate" data-cell="rate">
                  {{ rate(row) }}
                </td>
              </template>
              <template v-else>
                <td
                  v-for="s in steps"
                  :key="s.key"
                  :class="[
                    td,
                    'text-center',
                    row.steps[s.key].qty ? 'font-bold text-primary-900' : 'text-slate-400',
                  ]"
                  :data-label="s.label"
                  :data-cell="`${s.key}-qty`"
                >
                  <button
                    v-if="row.steps[s.key].qty"
                    type="button"
                    :class="countButton"
                    :aria-label="`${row.steps[s.key].qty} passports at ${s.label}: show them`"
                    data-show-passports
                    @click="showPassports(row, s.key)"
                  >
                    {{ row.steps[s.key].qty }}
                  </button>
                  <template v-else>0</template>
                </td>
              </template>
              <td :class="[td, 'text-right']" data-label="Total" data-cell="total">
                {{ amounts(row) ? money(amounts(row)!.total) : '—' }}
              </td>
              <td :class="[td, 'text-right text-green-800']" data-label="Paid" data-cell="paid">
                {{ amounts(row) ? money(amounts(row)!.paid) : '—' }}
              </td>
              <td :class="[td, 'text-right']" data-label="Due" data-cell="due">
                <span
                  class="font-bold"
                  :class="(amounts(row)?.due ?? 0) > 0.004 ? 'text-red-700' : 'text-green-800'"
                  >{{ amounts(row) ? money(amounts(row)!.due) : '—' }}</span
                >
                <template v-if="!step">
                  <span v-if="row.waiting > 0.004" class="block text-xs text-amber-700"
                    >{{ money(row.waiting) }} waiting approval</span
                  >
                  <span v-if="row.ahead > 0.004" class="block text-xs text-sky-700"
                    >{{ money(row.ahead) }} paid ahead</span
                  >
                </template>
              </td>
              <!-- The reference's money with us: once, on its first row. -->
              <td :class="[td, 'text-right']" data-label="Received" data-cell="received">
                {{ row.balance ? money(row.balance.received) : '' }}
              </td>
              <td :class="[td, 'text-right']" data-label="Balance" data-cell="balance">
                <span
                  v-if="row.balance"
                  class="font-bold"
                  :class="balanceClass(row.balance.balance)"
                  >{{ money(Math.abs(row.balance.balance)) }}
                  <span class="text-xs font-normal">{{
                    balanceWord(row.balance.balance)
                  }}</span></span
                >
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="font-bold" data-totals>
              <th scope="row" colspan="2" :class="[th, 'wide text-left']">Total</th>
              <template v-if="step">
                <td
                  :class="[td, 'text-right text-primary-900']"
                  data-label="Passports"
                  data-total-qty
                >
                  {{ report.totals.steps[step.key].qty }}
                </td>
                <td :class="td" class="blank" />
              </template>
              <template v-else>
                <td
                  v-for="s in steps"
                  :key="s.key"
                  :class="[td, 'text-center text-primary-900']"
                  :data-label="s.label"
                  data-total-qty
                >
                  {{ report.totals.steps[s.key].qty }}
                </td>
              </template>
              <td :class="[td, 'text-right']" data-label="Total" data-total-total>
                {{ money(totals.total) }}
              </td>
              <td :class="[td, 'text-right text-green-800']" data-label="Paid" data-total-paid>
                {{ money(totals.paid) }}
              </td>
              <td :class="[td, 'text-right text-red-700']" data-label="Due" data-total-due>
                {{ money(totals.due) }}
              </td>
              <td :class="[td, 'text-right']" data-label="Received" data-total-received>
                {{ money(report.totals.received ?? 0) }}
              </td>
              <td :class="[td, 'text-right']" data-label="Balance" data-total-balance>
                <span :class="balanceClass(report.totals.balance ?? 0)"
                  >{{ money(Math.abs(report.totals.balance ?? 0)) }}
                  <span class="text-xs font-normal">{{
                    balanceWord(report.totals.balance ?? 0)
                  }}</span></span
                >
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>

    <StepPassportsDialog v-if="listOpen" v-model:open="listOpen" :row="listRow" :step="listStep" />
  </div>
</template>

<style scoped>
/* Separate borders: collapsed ones scroll away from pinned cells. */
.step-table {
  border-collapse: separate;
  border-spacing: 0;
}
.step-table thead th {
  background: var(--color-primary-900);
  color: white;
  print-color-adjust: exact;
}
.step-table tbody td {
  border-bottom: 1px solid var(--color-stroke);
}
.step-table tbody tr:hover td {
  background: var(--color-primary-50);
}
.step-table tfoot tr > * {
  border-top: 2px solid var(--color-primary-900);
  background: var(--color-slate-100);
}

/* Long agent names wrap (code below) so the table fits without scrolling sideways. */
@media screen and (min-width: 1024px) {
  .step-table .agent {
    white-space: normal;
    min-width: 10rem;
    max-width: 17rem;
  }
}

/* The table view: headings and totals pinned, sized so both are on the screen. */
@media screen and (min-width: 1024px) {
  .step-scroll {
    max-height: max(20rem, calc(100dvh - 18.25rem));
    overflow: auto;
    border: 1px solid var(--color-stroke);
    border-radius: 0.5rem;
  }
  .step-table thead th {
    position: sticky;
    top: 0;
    z-index: 10;
  }
  .step-table tfoot tr > * {
    position: sticky;
    bottom: 0;
    z-index: 10;
  }
}
@media screen and (min-width: 1024px) and (max-width: 1279px) {
  .step-table {
    font-size: 0.75rem;
  }
  .step-table td,
  .step-table th {
    padding-inline: 0.375rem;
  }
  .step-table .name {
    white-space: normal;
  }
}

/* Phones and tablets: each row is a card, its figures with their names. */
@media screen and (max-width: 1023px) {
  .step-table,
  .step-table tbody,
  .step-table tfoot {
    display: block;
  }
  .step-table thead,
  .step-table .blank {
    display: none;
  }
  .step-table tr {
    display: grid;
    grid-template-columns: 1fr 1fr;
    margin-bottom: 0.75rem;
    overflow: hidden;
    border: 1px solid var(--color-slate-300);
    border-radius: 0.75rem;
  }
  .step-table tr > * {
    border-width: 0 !important;
    padding: 0.375rem 0.75rem;
    white-space: normal;
  }
  .step-table .wide {
    grid-column: 1 / -1;
  }
  .step-table td[data-label] {
    text-align: right;
  }
  .step-table td[data-label]::before {
    content: attr(data-label);
    float: left;
    color: var(--color-slate-500);
    font-weight: 400;
  }
}
@media print {
  .step-table {
    font-size: 10px;
  }
  .step-table td,
  .step-table th {
    padding: 4px 5px;
  }
  .step-table .name {
    white-space: normal;
  }
  .step-table tr {
    break-inside: avoid;
  }
}
</style>
