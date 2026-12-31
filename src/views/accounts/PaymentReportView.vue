<script setup lang="ts">
import ListPager from '@/components/accounts/ListPager.vue'
import { usePerPage } from '@/composables/usePerPage'
import { can } from '@/lib/permissions'
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type LocationQuery } from 'vue-router'
import SearchSelect from '@/components/SearchSelect.vue'
import { fetchPaymentReport } from '@/api/accounts'
import { fetchCompanyReport, fetchReportReferences } from '@/api/reports'
import { useDebounce } from '@/composables/useDebounce'
import { usePageHeading } from '@/composables/usePageHeading'
import { ACCOUNTS_ROLES, formatMoney } from '@/lib/accounts'
import { countryName } from '@/lib/companyReport'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage } from '@/lib/errors'
import { useAuthStore } from '@/stores/auth'
import type {
  PaymentReport,
  PaymentReportParams,
  PaymentReportPartyReceipt,
  PaymentReportReference,
  PaymentReportStatus,
  PriceSource,
} from '@/types/accounts'
import type { CompanySummary, ReferenceSummary } from '@/types/passport'

/**
 * Payment report (accounts head and super admin): money per reference and company, not per
 * passport (user, 2026-12-06). Each reference: its passports × their price, what it paid
 * (approved receipts, plus what waits for approval) and the due, by company; its passports with
 * their price only; its receipts once, newest first, each with its whole amount (the latest 5,
 * the rest behind "Show all"). Prices come from the Party
 * Rates page (standard and party rates); there is no special price on one passport (removed
 * 2026-12-05). Filters live in the URL. Returned passports are counted apart (not in the
 * passport total); money paid for one stays on its receipt as the reference's credit.
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
/** Only the accounts head sets prices; the super admin reads. */
const canSetPrices = computed(() => can('accounts.set_prices'))

const searchId = useId()
/** Only the accounts team opens party ledgers (the super admin has no accounts pages). */
const canOpenLedger = computed(() => !!auth.user && ACCOUNTS_ROLES.includes(auth.user.role))
/** A receipt's print view: the accounts team, as the Cash Receive page. */
const canPrintReceipts = computed(() => canOpenLedger.value && can('accounts.cash'))

/*
 * Money is shown per party and company, not per passport (user, 2026-12-06): no paid / part
 * paid / unpaid per passport, so the only tabs are all and returned.
 */
const STATUS_TABS: { value: '' | PaymentReportStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'returned', label: 'Returned' },
]

const APPROVAL_TEXT: Record<PaymentReportPartyReceipt['status'], { text: string; cls: string }> = {
  approved: { text: 'Approved', cls: 'text-green-700' },
  pending: { text: 'Waiting approval', cls: 'text-amber-700' },
  rejected: { text: 'Returned', cls: 'text-red-700' },
  cancelled: { text: 'Cancelled', cls: 'text-red-700 line-through' },
}

/* ---------- Filters (in the URL) ---------- */

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const idFrom = (value: unknown) => {
  const id = Number(text(value))
  return Number.isInteger(id) && id > 0 ? id : undefined
}

/**
 * Rows per page (the dropdown by the pagination): back to page 1 when it changes. The params
 * watcher below reloads (per_page is one of the params).
 */
const perPage = usePerPage(() => undefined)

const params = computed<PaymentReportParams>(() => {
  const page = Number(text(route.query.page)) || 1
  const status = text(route.query.status)
  return {
    q: text(route.query.q).trim() || undefined,
    reference_id: idFrom(route.query.reference_id),
    company_id: idFrom(route.query.company_id),
    status: STATUS_TABS.some((t) => t.value && t.value === status)
      ? (status as PaymentReportStatus)
      : undefined,
    page: page > 1 ? page : undefined,
    per_page: perPage.value,
  }
})

/** How many searches are in use (search, reference, company); status is the tabs below. */
const searchCount = computed(
  () => [params.value.q, params.value.reference_id, params.value.company_id].filter(Boolean).length,
)
const hasFilters = computed(() => searchCount.value > 0)

/** The search fields are shown on demand (Search filter); open while any is in use. */
const filtersOpen = ref(hasFilters.value)

function queryWith(changes: Record<string, string | number | undefined>): LocationQuery {
  const query: LocationQuery = { ...route.query }
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || value === '') delete query[key]
    else query[key] = String(value)
  }
  return query
}

/** A filter change goes back to page 1. */
function setFilter(changes: Record<string, string | undefined>) {
  router.replace({ query: queryWith({ ...changes, page: undefined }) })
}

const search = ref(params.value.q ?? '')
const debounced = useDebounce(() => setFilter({ q: search.value.trim() || undefined }), 300)

const selectedReference = ref<ReferenceSummary | null>(null)
const selectedCompany = ref<CompanySummary | null>(null)

async function searchReportCompanies(query: string): Promise<CompanySummary[]> {
  const { data } = await fetchCompanyReport({ search: query || undefined, per_page: 20 })
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    country: { code: c.country_code, name: countryName(c.country_code) },
  }))
}
const fetchReferences = (query: string) => fetchReportReferences({ q: query })
const referenceSubtitle = (item: ReferenceSummary) => item.type_label
const companySubtitle = (item: CompanySummary) => item.country?.name

function onReferenceSelected(value: ReferenceSummary | null) {
  selectedReference.value = value
  setFilter({ reference_id: value ? String(value.id) : undefined })
}

function onCompanySelected(value: CompanySummary | null) {
  selectedCompany.value = value
  setFilter({ company_id: value ? String(value.id) : undefined })
}

function setStatus(value: '' | PaymentReportStatus) {
  setFilter({ status: value || undefined })
}

function clearFilters() {
  search.value = ''
  debounced.cancel()
  selectedReference.value = null
  selectedCompany.value = null
  setFilter({ q: undefined, reference_id: undefined, company_id: undefined, status: undefined })
}

const pageLink = (page: number) => ({ query: queryWith({ page: page > 1 ? page : undefined }) })

/* ---------- Loading ---------- */

const report = shallowRef<PaymentReport | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

async function load() {
  const id = ++requestId
  isLoading.value = true
  loadError.value = null
  try {
    const result = await fetchPaymentReport(params.value)
    if (id !== requestId) return
    report.value = result
    const { reference, company } = result.filters
    if (reference && selectedReference.value?.id !== reference.id)
      selectedReference.value = reference
    if (company && selectedCompany.value?.id !== company.id)
      selectedCompany.value = {
        id: company.id,
        name: company.name,
        country: { code: company.country_code ?? '', name: countryName(company.country_code) },
      }
  } catch (error) {
    if (id !== requestId) return
    loadError.value = errorMessage(error, 'Could not load the payment report. Please try again.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(
  () => JSON.stringify(params.value),
  () => {
    // Back / forward: drop what the URL no longer has.
    if (!params.value.reference_id) selectedReference.value = null
    if (!params.value.company_id) selectedCompany.value = null
    if ((params.value.q ?? '') !== search.value.trim()) search.value = params.value.q ?? ''
    load()
  },
  { immediate: true },
)

const rows = computed(() => report.value?.data ?? [])

/* ---------- Passport details per company (opened on click; open while searching) ---------- */

const passportsId = useId()
const openPassports = ref(new Set<string>())
/** While searching, the matching passports start open; a click flips one company. */
const isOpen = (referenceId: number, companyId: number) =>
  Boolean(params.value.q) !== openPassports.value.has(`${referenceId}-${companyId}`)
function togglePassports(referenceId: number, companyId: number) {
  const key = `${referenceId}-${companyId}`
  const next = new Set(openPassports.value)
  if (!next.delete(key)) next.add(key)
  openPassports.value = next
}
/*
 * A reference card's passport details (its companies table): closed until asked for, open
 * while searching or filtered to one reference; a click flips one card.
 */
const referenceDetailsId = useId()
const openReferences = ref(new Set<number>())
const isReferenceOpen = (referenceId: number) =>
  Boolean(params.value.q || params.value.reference_id) !== openReferences.value.has(referenceId)
function toggleReference(referenceId: number) {
  const next = new Set(openReferences.value)
  if (!next.delete(referenceId)) next.add(referenceId)
  openReferences.value = next
}
/*
 * A party's receipts (newest first, from the API): the latest RECEIPTS_SHOWN, the rest behind
 * "Show all", in a box with its own scroll, so a party with many receipts keeps a short card.
 */
const RECEIPTS_SHOWN = 5
const allReceipts = ref(new Set<number>())
const showsAllReceipts = (referenceId: number) => allReceipts.value.has(referenceId)
function toggleAllReceipts(referenceId: number) {
  const next = new Set(allReceipts.value)
  if (!next.delete(referenceId)) next.add(referenceId)
  allReceipts.value = next
}
const shownReceipts = (group: PaymentReportReference) =>
  showsAllReceipts(group.reference.id) ? group.receipts : group.receipts.slice(0, RECEIPTS_SHOWN)
/** Approved and waiting totals of a party's receipts, for the heading. */
function receiptTotals(group: PaymentReportReference): { approved: number; waiting: number } {
  let approved = 0
  let waiting = 0
  for (const r of group.receipts) {
    if (r.status === 'approved') approved += r.amount
    else if (r.status === 'pending') waiting += r.amount
  }
  return { approved, waiting }
}

/** The share of the price received (approved), 0 to 100, for the card's progress bar. */
function receivedPercent(paid: number, price: number): number {
  if (price <= 0) return paid > 0 ? 100 : 0
  return Math.min(100, Math.max(0, Math.round((paid / price) * 100)))
}
/** The card's accent: red while money is due, green when cleared. */
function accentClass(due: number | null): string {
  if (due === null) return 'border-l-slate-300'
  if (due > 0.004) return 'border-l-red-500'
  if (due < -0.004) return 'border-l-sky-500'
  return 'border-l-green-500'
}

const summary = computed(() => report.value?.summary ?? null)
const meta = computed(() => report.value?.meta ?? null)

function tabCount(value: '' | PaymentReportStatus): number | null {
  if (!summary.value) return null
  return value ? summary.value[value] : summary.value.total
}

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
const th = 'px-3 py-3 text-xs font-semibold tracking-wider whitespace-nowrap uppercase'
const td = 'px-3 py-3 align-top'

const PRICE_SOURCE_TEXT: Record<PriceSource, string> = {
  company: 'Standard rate',
  reference: 'Party rate',
  special: 'Special price',
}

/** Due: red when owed, green when settled, "credit" when paid more. */
function dueClass(due: number | null): string {
  if (due === null) return 'text-muted'
  if (due > 0.004) return 'font-bold text-red-700'
  if (due < -0.004) return 'font-semibold text-sky-700'
  return 'font-semibold text-green-700'
}
function dueText(due: number | null): string {
  if (due === null) return '—'
  if (due < -0.004) return `${formatMoney(-due)} credit`
  return formatMoney(due)
}

const HEADING = {
  title: 'Payment Report',
  subtitle:
    'Each reference: passports × visa price, what it paid and what is due, by company, with its receipts.',
}
usePageHeading(() => HEADING)
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <!-- Summary -->
    <dl class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-summary>
      <div
        class="relative rounded-xl border border-l-4 bg-white py-3 pr-4 pl-[4.5rem] shadow-sm border-sky-200 border-l-sky-600"
      >
        <dt class="text-xs font-semibold text-slate-600">
          <span
            class="absolute top-3.5 left-4 flex h-10 w-10 items-center justify-center rounded-full ring-1 bg-sky-50 text-sky-700 ring-sky-200"
            aria-hidden="true"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h6"
              />
            </svg>
          </span>
          Passports
        </dt>
        <dd class="mt-0.5 text-xl font-bold text-ink tabular-nums" data-summary-total>
          {{ summary?.total ?? '–' }}
        </dd>
        <dd v-if="summary?.returned" class="mt-0.5 text-xs text-violet-700" data-summary-returned>
          + {{ summary.returned }} returned (not counted)
        </dd>
      </div>
      <div
        class="relative rounded-xl border border-l-4 bg-white py-3 pr-4 pl-[4.5rem] shadow-sm border-indigo-200 border-l-indigo-600"
      >
        <dt class="text-xs font-semibold text-slate-600">
          <span
            class="absolute top-3.5 left-4 flex h-10 w-10 items-center justify-center rounded-full ring-1 bg-indigo-50 text-indigo-700 ring-indigo-200"
            aria-hidden="true"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01"
              />
            </svg>
          </span>
          Total visa price
        </dt>
        <dd class="mt-0.5 text-xl font-bold break-words text-ink tabular-nums" data-summary-price>
          {{ summary ? formatMoney(summary.price_total) : '–' }}
        </dd>
        <dd
          v-if="summary?.slip_total"
          class="text-xs font-semibold text-violet-800 tabular-nums"
          data-summary-slip
        >
          + MYGRAM slip {{ formatMoney(summary.slip_total) }} ({{ summary.slip_count }})
        </dd>
      </div>
      <div
        class="relative rounded-xl border border-l-4 bg-white py-3 pr-4 pl-[4.5rem] shadow-sm border-green-200 border-l-green-600"
      >
        <dt class="text-xs font-semibold text-slate-600">
          <span
            class="absolute top-3.5 left-4 flex h-10 w-10 items-center justify-center rounded-full ring-1 bg-green-50 text-green-700 ring-green-200"
            aria-hidden="true"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3" />
            </svg>
          </span>
          Received (approved)
        </dt>
        <dd
          class="mt-0.5 text-xl font-bold break-words text-green-700 tabular-nums"
          data-summary-paid-amount
        >
          {{ summary ? formatMoney(summary.paid_amount) : '–' }}
        </dd>
        <dd v-if="summary && summary.pending_amount > 0" class="mt-0.5 text-xs text-amber-700">
          + {{ formatMoney(summary.pending_amount) }} waiting approval
        </dd>
      </div>
      <div
        class="relative rounded-xl border border-l-4 bg-white py-3 pr-4 pl-[4.5rem] shadow-sm border-red-200 border-l-red-600"
      >
        <dt class="text-xs font-semibold text-slate-600">
          <span
            class="absolute top-3.5 left-4 flex h-10 w-10 items-center justify-center rounded-full ring-1 bg-red-50 text-red-700 ring-red-200"
            aria-hidden="true"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"
              />
            </svg>
          </span>
          Due now
        </dt>
        <dd
          class="mt-0.5 text-xl break-words tabular-nums"
          :class="dueClass(summary?.due_now ?? null)"
          data-summary-due-now
        >
          {{ summary ? dueText(summary.due_now ?? null) : '–' }}
        </dd>
        <dd
          v-if="summary && (summary.advance_held ?? 0) > 0.004"
          class="mt-0.5 text-xs text-sky-700"
          data-summary-advance
        >
          Advance held: {{ formatMoney(summary.advance_held!) }}
        </dd>
        <dd v-if="summary" class="mt-0.5 text-xs text-muted" data-summary-due>
          Full price still to come: {{ dueText(summary.due) }}
        </dd>
      </div>
    </dl>
    <p
      v-if="summary && summary.no_price > 0"
      class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
      data-no-price
    >
      {{ summary.no_price }} passport{{ summary.no_price === 1 ? ' has' : 's have' }} no visa price,
      so the due leaves {{ summary.no_price === 1 ? 'it' : 'them' }} out.
      <RouterLink
        v-if="canSetPrices"
        :to="{ name: 'accounts-party-rates' }"
        class="font-semibold underline underline-offset-2"
        >Set the rates</RouterLink
      >.
    </p>

    <section class="glass-card mt-6 p-4 sm:p-6" aria-label="Passport payments">
      <!-- Filters -->
      <!-- Status tabs on the left, Search filter (shows the search fields) on the right -->
      <div class="flex flex-wrap items-center justify-between gap-3" data-toolbar>
        <!-- Status tabs -->
        <div class="flex flex-wrap gap-2" role="group" aria-label="Payment status" data-status-tabs>
          <button
            v-for="tab in STATUS_TABS"
            :key="tab.value"
            type="button"
            class="rounded-full border px-3 py-1.5 text-sm font-semibold"
            :class="
              (params.status ?? '') === tab.value
                ? 'border-primary-900 bg-primary-900 text-white'
                : 'border-slate-300 bg-white text-primary-900 hover:bg-primary-50'
            "
            :aria-pressed="(params.status ?? '') === tab.value ? 'true' : 'false'"
            :data-status-tab="tab.value || 'all'"
            @click="setStatus(tab.value)"
          >
            {{ tab.label }}
            <span class="ml-1 tabular-nums opacity-80">{{ tabCount(tab.value) ?? '' }}</span>
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <button
            v-if="hasFilters || params.status"
            type="button"
            class="text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
            data-clear-filters
            @click="clearFilters"
          >
            Clear filters
          </button>
          <button
            type="button"
            class="btn btn-primary text-sm"
            :aria-expanded="filtersOpen"
            aria-controls="payment-report-filters"
            data-filters-toggle
            @click="filtersOpen = !filtersOpen"
          >
            <svg
              class="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 5h18M6 12h12M10 19h4" />
            </svg>
            Search filter
            <span
              v-if="searchCount"
              class="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-primary-900"
              data-filters-count
              >{{ searchCount }}</span
            >
          </button>
        </div>
      </div>

      <div v-show="filtersOpen" id="payment-report-filters" role="search" class="mt-4" data-filters>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label :for="searchId" class="block text-sm font-medium text-slate-700">Search</label>
            <input
              :id="searchId"
              v-model="search"
              type="search"
              autocomplete="off"
              :class="inputClass"
              placeholder="SL, name or passport number"
              data-search
              @input="debounced.run()"
            />
          </div>
          <SearchSelect
            :model-value="selectedReference"
            :fetch="fetchReferences"
            :subtitle-of="referenceSubtitle"
            label="Reference"
            placeholder="Search reference…"
            none-label="All references"
            clearable
            data-reference-filter
            @update:model-value="onReferenceSelected"
          />
          <SearchSelect
            :model-value="selectedCompany"
            :fetch="searchReportCompanies"
            :subtitle-of="companySubtitle"
            label="Company"
            placeholder="Search company…"
            none-label="All companies"
            clearable
            data-company-filter
            @update:model-value="onCompanySelected"
          />
        </div>
      </div>

      <div class="mt-5 border-t border-stroke pt-2" :aria-busy="isLoading">
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center" data-error>
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>

        <div v-else-if="!report" class="animate-pulse space-y-3 py-4" data-skeleton>
          <div v-for="n in 6" :key="n" class="flex gap-4">
            <div class="h-4 w-1/4 rounded bg-slate-200" />
            <div class="h-4 w-1/6 rounded bg-slate-200" />
            <div class="h-4 w-1/5 rounded bg-slate-200" />
            <div class="hidden h-4 w-1/6 rounded bg-slate-200 md:block" />
          </div>
          <span class="sr-only">Loading the payment report…</span>
        </div>

        <div v-else-if="rows.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{
              hasFilters || params.status
                ? 'No passports match these filters.'
                : 'No passports with a reference yet.'
            }}
          </p>
        </div>

        <div v-else :class="{ 'opacity-60 transition-opacity': isLoading }">
          <ul class="space-y-4 pt-2" data-references>
            <li
              v-for="group in rows"
              :key="group.reference.id"
              class="overflow-hidden rounded-xl border border-l-4 border-stroke bg-white shadow-sm ring-1 ring-primary-100 transition-shadow hover:shadow-md motion-reduce:transition-none"
              :class="accentClass(group.due)"
              :data-reference="group.reference.id"
            >
              <!-- Reference: totals -->
              <div
                class="flex flex-wrap items-start justify-between gap-4 bg-linear-to-r from-primary-50 to-white px-4 py-4 sm:px-5"
              >
                <div class="min-w-0">
                  <RouterLink
                    v-if="canOpenLedger"
                    :to="{ name: 'accounts-party-ledger', params: { id: group.reference.id } }"
                    class="text-base font-bold text-primary-800 underline-offset-4 hover:underline"
                  >
                    {{ group.reference.name }}
                  </RouterLink>
                  <span v-else class="text-base font-bold text-ink">{{
                    group.reference.name
                  }}</span>
                  <p class="text-xs text-muted">
                    <template v-if="group.reference.code">{{ group.reference.code }} · </template
                    >{{ group.reference.type_label
                    }}<template v-if="group.reference.mobile">
                      · {{ group.reference.mobile }}</template
                    >
                  </p>
                  <p class="mt-1 text-xs text-muted" data-reference-counts>
                    <span class="font-semibold text-ink">{{ group.counts.total }}</span>
                    {{ group.counts.total === 1 ? 'passport' : 'passports' }}
                    <template v-if="group.receipts.length">
                      · {{ group.receipts.length }}
                      {{ group.receipts.length === 1 ? 'receipt' : 'receipts' }}
                    </template>
                    <template v-if="group.counts.returned">
                      · <span class="text-violet-700">{{ group.counts.returned }} returned</span>
                    </template>
                  </p>
                  <!-- Received share of the price (short, inline) -->
                  <div class="mt-2 flex items-center gap-2" data-reference-progress>
                    <div
                      class="h-1.5 w-28 overflow-hidden rounded-full bg-slate-200"
                      role="progressbar"
                      :aria-valuenow="
                        receivedPercent(
                          group.paid_amount,
                          group.price_total + (group.slip_total ?? 0),
                        )
                      "
                      aria-valuemin="0"
                      aria-valuemax="100"
                      aria-label="Received share of the visa price"
                    >
                      <div
                        class="h-full rounded-full bg-green-500"
                        :style="{
                          width: `${receivedPercent(group.paid_amount, group.price_total + (group.slip_total ?? 0))}%`,
                        }"
                      ></div>
                    </div>
                    <span class="text-xs font-semibold text-green-700 tabular-nums">
                      {{
                        receivedPercent(
                          group.paid_amount,
                          group.price_total + (group.slip_total ?? 0),
                        )
                      }}% received
                    </span>
                  </div>
                </div>
                <dl
                  class="grid w-full gap-2 text-right sm:w-auto sm:gap-3"
                  :class="
                    (group.advance_held ?? 0) > 0.004 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
                  "
                >
                  <!-- Money received but not owed yet: only when there is some. -->
                  <div
                    v-if="(group.advance_held ?? 0) > 0.004"
                    class="rounded-lg bg-sky-50 px-3 py-2 ring-1 ring-sky-200"
                    data-reference-advance
                  >
                    <dt class="text-xs font-medium text-sky-800">Advance held</dt>
                    <dd class="font-semibold text-sky-700 tabular-nums">
                      {{ formatMoney(group.advance_held!) }}
                    </dd>
                  </div>
                  <div class="rounded-lg bg-white px-3 py-2 ring-1 ring-stroke">
                    <dt class="text-xs font-medium text-muted">Visa price</dt>
                    <dd class="font-semibold text-ink tabular-nums">
                      {{ formatMoney(group.price_total) }}
                    </dd>
                    <dd
                      v-if="group.slip_total"
                      class="text-xs font-semibold text-violet-800 tabular-nums"
                      data-reference-slip
                    >
                      + MYGRAM slip {{ formatMoney(group.slip_total) }} ({{ group.slip_count }})
                    </dd>
                  </div>
                  <div class="rounded-lg bg-green-50 px-3 py-2 ring-1 ring-green-200">
                    <dt class="text-xs font-medium text-green-800">Received</dt>
                    <dd class="font-semibold text-green-700 tabular-nums" data-reference-paid>
                      {{ formatMoney(group.paid_amount) }}
                    </dd>
                    <dd v-if="group.pending_amount > 0" class="text-xs text-amber-700 tabular-nums">
                      + {{ formatMoney(group.pending_amount) }} waiting
                    </dd>
                  </div>
                  <div
                    class="rounded-lg px-3 py-2 ring-1"
                    :class="
                      group.due !== null && group.due > 0.004
                        ? 'bg-red-50 ring-red-200'
                        : 'bg-white ring-stroke'
                    "
                  >
                    <dt class="text-xs font-medium text-muted">Due</dt>
                    <dd
                      class="text-lg tabular-nums"
                      :class="dueClass(group.due)"
                      data-reference-due
                    >
                      {{ dueText(group.due) }}
                    </dd>
                    <dd
                      v-if="group.due_now != null && group.due_now !== group.due"
                      class="text-xs font-semibold text-red-700"
                      data-reference-due-now
                    >
                      Due now {{ formatMoney(group.due_now) }}
                    </dd>
                  </div>
                </dl>
              </div>
              <!-- The party's money with us: received − refunded − what its passports cost now. -->
              <p
                v-if="group.balance"
                class="flex flex-wrap gap-x-3 gap-y-1 border-t border-stroke px-4 py-2 text-xs text-muted tabular-nums sm:px-5"
                data-reference-balance
              >
                <span>Received ৳ {{ formatMoney(group.balance.received) }}</span>
                <span>· Refunded ৳ {{ formatMoney(group.balance.refunded) }}</span>
                <span>· Passports cost now ৳ {{ formatMoney(group.balance.charged) }}</span>
                <span v-if="group.balance.other > 0"
                  >· Other charges ৳ {{ formatMoney(group.balance.other) }}</span
                >
                <span
                  class="font-semibold"
                  :class="group.balance.balance < -0.004 ? 'text-red-700' : 'text-emerald-800'"
                  >· Balance ৳ {{ formatMoney(Math.abs(group.balance.balance)) }}
                  {{
                    group.balance.balance < -0.004
                      ? 'due'
                      : group.balance.balance > 0.004
                        ? 'advance'
                        : ''
                  }}</span
                >
              </p>

              <!-- Show / hide the passport details (the companies table) -->
              <button
                type="button"
                class="flex w-full items-center justify-between gap-2 border-y border-stroke bg-slate-50 px-4 py-2.5 text-sm font-semibold text-primary-800 hover:bg-primary-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600 sm:px-5"
                :aria-expanded="isReferenceOpen(group.reference.id) ? 'true' : 'false'"
                :aria-controls="`${referenceDetailsId}-${group.reference.id}`"
                data-toggle-reference
                @click="toggleReference(group.reference.id)"
              >
                <span>
                  {{ isReferenceOpen(group.reference.id) ? 'Hide' : 'Show' }} passport details
                  <span class="font-normal text-muted">
                    · {{ group.companies.length }}
                    {{ group.companies.length === 1 ? 'company' : 'companies' }} ·
                    {{ group.counts.total }}
                    {{ group.counts.total === 1 ? 'passport' : 'passports' }}
                  </span>
                </span>
                <svg
                  class="h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none"
                  :class="isReferenceOpen(group.reference.id) ? 'rotate-180' : ''"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M5 7l5 6 5-6H5z" />
                </svg>
              </button>

              <!-- Companies: price, received and due for each -->
              <div
                v-if="isReferenceOpen(group.reference.id)"
                :id="`${referenceDetailsId}-${group.reference.id}`"
                class="overflow-x-auto"
              >
                <table class="w-full text-left text-sm" data-companies-table>
                  <caption class="sr-only">
                    Companies of
                    {{
                      group.reference.name
                    }}
                    with the passports and their visa price.
                  </caption>
                  <thead class="border-b border-stroke text-muted">
                    <tr>
                      <th scope="col" :class="th">Company</th>
                      <th scope="col" :class="th">Passports</th>
                      <th scope="col" :class="[th, 'text-right']">Rate</th>
                      <th scope="col" :class="[th, 'text-right']">Visa price</th>
                      <th scope="col" :class="th"><span class="sr-only">Passports</span></th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-stroke">
                    <template v-for="c in group.companies" :key="c.company.id">
                      <tr :data-company="c.company.id">
                        <th scope="row" :class="[td, 'text-left font-semibold text-ink']">
                          {{ c.company.name ?? '—' }}
                          <span class="block text-xs font-normal text-muted">
                            {{ countryName(c.company.country_code) }}
                          </span>
                        </th>
                        <td :class="[td, 'text-xs whitespace-nowrap']">
                          <span class="text-sm font-semibold text-ink tabular-nums">{{
                            c.counts.total
                          }}</span>
                          <span v-if="c.counts.returned" class="block text-violet-700">
                            + {{ c.counts.returned }} returned
                          </span>
                        </td>
                        <td :class="[td, 'text-right whitespace-nowrap']" data-company-rate>
                          <span class="font-semibold text-ink tabular-nums">{{
                            c.reference_rate !== null
                              ? formatMoney(c.reference_rate)
                              : c.company_rate !== null
                                ? formatMoney(c.company_rate)
                                : 'Not set'
                          }}</span>
                          <span class="block text-xs text-muted">
                            {{
                              c.reference_rate !== null
                                ? 'Party rate'
                                : c.company_rate !== null
                                  ? 'Standard rate'
                                  : ''
                            }}
                          </span>
                        </td>
                        <td :class="[td, 'text-right tabular-nums whitespace-nowrap']">
                          {{ formatMoney(c.price_total) }}
                          <span
                            v-if="c.slip_total"
                            class="block text-xs font-semibold text-violet-800"
                            data-company-slip
                          >
                            + MYGRAM slip {{ formatMoney(c.slip_total) }} ({{ c.slip_count }})
                          </span>
                          <span v-if="c.no_price" class="block text-xs text-amber-700">
                            {{ c.no_price }} without visa price
                          </span>
                        </td>
                        <td :class="[td, 'text-right whitespace-nowrap']">
                          <button
                            type="button"
                            class="inline-flex items-center gap-1 text-xs font-semibold text-primary-800 hover:underline"
                            :aria-expanded="
                              isOpen(group.reference.id, c.company.id) ? 'true' : 'false'
                            "
                            :aria-controls="`${passportsId}-${group.reference.id}-${c.company.id}`"
                            data-toggle-passports
                            @click="togglePassports(group.reference.id, c.company.id)"
                          >
                            {{ isOpen(group.reference.id, c.company.id) ? 'Hide' : 'Show' }}
                            {{ c.passports.length }}
                            {{ c.passports.length === 1 ? 'passport' : 'passports' }}
                            <svg
                              class="h-3.5 w-3.5 transition-transform motion-reduce:transition-none"
                              :class="isOpen(group.reference.id, c.company.id) ? 'rotate-90' : ''"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                              aria-hidden="true"
                            >
                              <path d="M7 5l6 5-6 5V5z" />
                            </svg>
                          </button>
                        </td>
                      </tr>

                      <!-- Passport details of this company -->
                      <tr
                        v-if="isOpen(group.reference.id, c.company.id)"
                        :id="`${passportsId}-${group.reference.id}-${c.company.id}`"
                        class="bg-slate-50/70"
                      >
                        <td colspan="5" class="px-3 py-3">
                          <div
                            class="max-w-xl overflow-x-auto rounded-md border border-stroke bg-white"
                          >
                            <table class="w-full text-left text-sm" data-passports-table>
                              <thead class="border-b border-stroke text-muted">
                                <tr>
                                  <th scope="col" :class="th">Passport</th>
                                  <th scope="col" :class="[th, 'text-right']">Visa price</th>
                                </tr>
                              </thead>
                              <tbody class="divide-y divide-stroke">
                                <tr v-for="p in c.passports" :key="p.id" :data-passport="p.id">
                                  <td :class="td">
                                    <span class="font-mono text-xs text-muted"
                                      >#{{ p.entry_no }}</span
                                    >
                                    <span class="block font-semibold text-ink">{{
                                      p.passport_name
                                    }}</span>
                                    <span class="block text-xs text-muted">
                                      {{ p.passport_number
                                      }}<template v-if="p.stage"> · {{ p.stage }}</template>
                                    </span>
                                    <RouterLink
                                      v-if="p.cleared"
                                      :to="{
                                        name: 'settlement-clearance',
                                        params: { id: p.cleared.id },
                                      }"
                                      target="_blank"
                                      class="mt-1 inline-block rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-900 ring-1 ring-green-300 underline-offset-4 hover:underline"
                                      data-cleared
                                      >Cleared · {{ p.cleared.clearance_no }}</RouterLink
                                    >
                                  </td>
                                  <td
                                    :class="[td, 'text-right whitespace-nowrap']"
                                    data-passport-price
                                  >
                                    <template v-if="p.price !== null">
                                      <span
                                        class="font-semibold tabular-nums"
                                        :class="
                                          p.is_returned ? 'text-muted line-through' : 'text-ink'
                                        "
                                        >{{ formatMoney(p.price) }}</span
                                      >
                                      <span class="block text-xs text-muted">
                                        {{
                                          p.is_returned
                                            ? p.return_charge
                                              ? `Returned: return charge ${formatMoney(p.return_charge)}`
                                              : 'Returned: no price due'
                                            : p.price_source
                                              ? PRICE_SOURCE_TEXT[p.price_source]
                                              : ''
                                        }}
                                      </span>
                                      <span
                                        v-if="p.is_returned && p.return_step_label"
                                        class="block text-xs text-muted"
                                        data-return-step
                                        >after {{ p.return_step_label.toLowerCase() }}</span
                                      >
                                    </template>
                                    <span v-else class="text-xs font-semibold text-amber-700"
                                      >No visa price</span
                                    >
                                    <span
                                      v-if="p.slip_charge"
                                      class="block text-xs font-semibold text-violet-800 tabular-nums"
                                      data-passport-slip
                                      >+ MYGRAM slip {{ formatMoney(p.slip_charge) }}</span
                                    >
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    </template>
                  </tbody>
                </table>

                <!-- The party's receipts: one amount each -->
                <div class="border-t border-stroke px-4 py-3 sm:px-5" data-party-receipts>
                  <h3 class="text-xs text-muted" data-receipts-heading>
                    <span class="font-semibold tracking-wider uppercase">Receipts</span>
                    <template v-if="group.receipts.length">
                      · <span class="font-semibold text-ink">{{ group.receipts.length }}</span>
                      · Approved
                      <span class="font-semibold text-green-700 tabular-nums">{{
                        formatMoney(receiptTotals(group).approved)
                      }}</span>
                      <template v-if="receiptTotals(group).waiting > 0">
                        · Waiting
                        <span class="font-semibold text-amber-700 tabular-nums">{{
                          formatMoney(receiptTotals(group).waiting)
                        }}</span>
                      </template>
                    </template>
                  </h3>
                  <ul
                    v-if="group.receipts.length"
                    class="mt-2 divide-y divide-stroke text-sm"
                    :class="
                      showsAllReceipts(group.reference.id) ? 'max-h-80 overflow-y-auto pr-1' : ''
                    "
                    data-receipt-list
                  >
                    <li
                      v-for="r in shownReceipts(group)"
                      :key="r.id"
                      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5"
                      :data-receipt="r.receipt_no"
                    >
                      <span>
                        <RouterLink
                          v-if="canOpenLedger"
                          :to="{ name: 'accounts-cash-receipts', query: { q: r.receipt_no } }"
                          class="font-mono font-semibold text-primary-800 underline-offset-4 hover:underline"
                          >{{ r.receipt_no }}</RouterLink
                        >
                        <span v-else class="font-mono font-semibold text-ink">{{
                          r.receipt_no
                        }}</span>
                        <span class="text-muted"> · {{ toDisplayDate(r.date) }} · </span>
                        <span class="text-muted">{{
                          r.is_full_payment ? 'Full payment' : 'Part payment'
                        }}</span>
                        <span class="font-medium" :class="APPROVAL_TEXT[r.status].cls">
                          · {{ APPROVAL_TEXT[r.status].text }}</span
                        >
                      </span>
                      <span class="flex items-center gap-3">
                        <span class="font-semibold text-ink tabular-nums" data-receipt-amount>{{
                          formatMoney(r.amount)
                        }}</span>
                        <span
                          v-if="canPrintReceipts && r.status !== 'approved'"
                          class="text-xs text-slate-400"
                          title="Only approved entries can be printed"
                          data-print-locked
                          >Print after approval</span
                        >
                        <RouterLink
                          v-else-if="canPrintReceipts"
                          :to="{ name: 'accounts-cash-receipt-print', params: { id: r.id } }"
                          target="_blank"
                          class="text-xs font-semibold text-primary-700 underline-offset-4 hover:underline"
                          data-print-receipt
                          >Print<span class="sr-only"> {{ r.receipt_no }}</span></RouterLink
                        >
                      </span>
                    </li>
                  </ul>
                  <button
                    v-if="group.receipts.length > RECEIPTS_SHOWN"
                    type="button"
                    class="mt-2 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
                    :aria-expanded="showsAllReceipts(group.reference.id) ? 'true' : 'false'"
                    data-toggle-receipts
                    @click="toggleAllReceipts(group.reference.id)"
                  >
                    {{
                      showsAllReceipts(group.reference.id)
                        ? `Show the latest ${RECEIPTS_SHOWN} only`
                        : `Show all ${group.receipts.length} receipts`
                    }}
                  </button>
                  <p v-else-if="group.receipts.length === 0" class="mt-1 text-sm text-muted">
                    No receipt yet.
                  </p>
                </div>
              </div>
            </li>
          </ul>

          <ListPager
            v-if="meta"
            :meta="meta"
            :page-link="pageLink"
            :noun="meta.total === 1 ? 'reference' : 'references'"
          />
        </div>
      </div>
    </section>
  </div>
</template>
