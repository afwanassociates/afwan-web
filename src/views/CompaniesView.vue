<script setup lang="ts">
import { can } from '@/lib/permissions'
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type LocationQuery } from 'vue-router'
import SearchSelect from '@/components/SearchSelect.vue'
import ReportPassportsDialog from '@/components/reports/ReportPassportsDialog.vue'
import { searchCompanies } from '@/api/companies'
import { searchReferences } from '@/api/references'
import {
  downloadCompanyReportCsv,
  fetchAllCompanyPassports,
  fetchCompanyPassports,
  fetchCompanyReport,
  fetchReportReferences,
} from '@/api/reports'
import { useToast } from '@/composables/useToast'
import { usePageHeading } from '@/composables/usePageHeading'
import {
  COMPANY_COUNT_COLUMNS as COUNT_COLUMNS,
  SORTABLE,
  balanceClass,
  countClass,
  countryName,
  formatBalance,
  nextSort,
  parseSort,
  rememberRows,
} from '@/lib/companyReport'
import { errorMessage } from '@/lib/errors'
import { canAccessArea } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth'
import { useCountriesStore } from '@/stores/countries'
import type { CompanySummary, ReferenceSummary } from '@/types/passport'
import type {
  CompanyReport,
  CompanyReportParams,
  CompanyReportSortKey,
  ReportPlace,
} from '@/types/report'

/**
 * Companies: one row per company with its passport counts, quota and balance, plus a
 * totals row over every filtered company. Read-only for everyone (accounts included).
 * Always one country at a time: the default company country (settings, else Malaysia) unless
 * another is chosen. The company and reference filters (searchable dropdowns), country, sort and
 * page live in the URL. The reference filter counts only that reference's passports and lists only
 * companies that have some.
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const countries = useCountriesStore()
const toast = useToast()

const countryId = useId()

/** Only data-entry users and admins may load the country list (and open passports). */
const isDataEntry = computed(() => {
  const role = auth.user?.role
  return role !== undefined && canAccessArea(role, 'data_entry')
})

/** Used when the settings cannot be read (accounts) or have no default company country. */
const FALLBACK_COUNTRY = 'MY'
/** The default company country; null until known, so the first request already uses it. */
const defaultCountry = ref<string | null>(isDataEntry.value ? null : FALLBACK_COUNTRY)
if (isDataEntry.value) {
  countries.load().finally(() => {
    defaultCountry.value = countries.defaults?.default_company_country_code || FALLBACK_COUNTRY
  })
}

/*
 * The dropdowns' options. Data-entry users and admins use the lookups; accounts cannot, so
 * they use the company report and the reports' reference options instead.
 */
async function searchReportCompanies(query: string): Promise<CompanySummary[]> {
  const { data } = await fetchCompanyReport({ search: query || undefined, per_page: 20 })
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    country: { code: c.country_code, name: countryName(c.country_code) },
  }))
}
const fetchCompanies = (query: string) =>
  isDataEntry.value ? searchCompanies(query) : searchReportCompanies(query)
/** With a company chosen, only references that have passports of that company. */
const fetchReferences = (query: string) => {
  const companyId = params.value.company_id
  return isDataEntry.value
    ? searchReferences({ q: query, company_id: companyId })
    : fetchReportReferences({ q: query, company_id: companyId })
}
const companySubtitle = (item: CompanySummary) => item.country?.name
const referenceSubtitle = (item: ReferenceSummary) => item.type_label

const report = shallowRef<CompanyReport | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
const isExporting = ref(false)

const HEADING = {
  title: 'Companies',
  subtitle: "Passports per company, with each company's quota and balance.",
}
usePageHeading(() => HEADING)

/* ---------- Filters (in the URL) ---------- */

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** A positive whole number from the URL, else undefined. */
const idFrom = (value: unknown) => {
  const id = Number(text(value))
  return Number.isInteger(id) && id > 0 ? id : undefined
}

const params = computed<CompanyReportParams>(() => {
  const page = Number(text(route.query.page)) || 1
  return {
    company_id: idFrom(route.query.company_id),
    reference_id: idFrom(route.query.reference_id),
    country_code: text(route.query.country) || defaultCountry.value || undefined,
    // Only a column the page shows (an old ?sort=not_started link falls back to names).
    sort: SORTABLE.includes(text(route.query.sort).replace(/^-/, '') as CompanyReportSortKey)
      ? text(route.query.sort)
      : undefined,
    page: page > 1 ? page : undefined,
  }
})

const sort = computed(() => parseSort(route.query.sort))
/** How many filters are in use: company, reference, and a country other than the default. */
const searchCount = computed(
  () =>
    [params.value.company_id, params.value.reference_id, text(route.query.country)].filter(Boolean)
      .length,
)
const hasFilters = computed(() => searchCount.value > 0)

/** The filter fields are shown on demand (Search filter); open while any is in use. */
const filtersOpen = ref(hasFilters.value)

/** The chosen company and reference; after a reload their names come from the report. */
const selectedCompany = ref<CompanySummary | null>(null)
const selectedReference = ref<ReferenceSummary | null>(null)
const country = ref(params.value.country_code ?? '')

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

function onCompanySelected(value: CompanySummary | null) {
  selectedCompany.value = value
  setFilter({ company_id: value ? String(value.id) : undefined })
}

function onReferenceSelected(value: ReferenceSummary | null) {
  selectedReference.value = value
  setFilter({ reference_id: value ? String(value.id) : undefined })
}

watch(country, (code) => {
  if (code !== params.value.country_code) {
    // A company of another country would leave the list empty.
    selectedCompany.value = null
    setFilter({ country: code === defaultCountry.value ? undefined : code, company_id: undefined })
  }
})

/** Clears the company and reference filters and goes back to the default country. */
function clearFilters() {
  selectedCompany.value = null
  selectedReference.value = null
  setFilter({ company_id: undefined, reference_id: undefined, country: undefined })
}

function sortBy(key: CompanyReportSortKey) {
  const value = nextSort(text(route.query.sort), key)
  router.replace({
    query: queryWith({ sort: value === 'name' ? undefined : value, page: undefined }),
  })
}

const ariaSort = (key: CompanyReportSortKey) =>
  sort.value.key === key ? (sort.value.desc ? 'descending' : 'ascending') : undefined

const pageLink = (page: number) => ({ query: queryWith({ page: page > 1 ? page : undefined }) })

/* ---------- Loading ---------- */

/** Countries seen in the report, for users who cannot load the country list. */
const seenCountries = ref(new Set<string>())

const countryOptions = computed(() => {
  if (isDataEntry.value && countries.countries.length > 0)
    return countries.countries.map((c) => ({ code: c.code, name: c.name }))
  const codes = new Set(seenCountries.value)
  if (country.value) codes.add(country.value)
  return [...codes]
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name))
})

let requestId = 0

async function load() {
  const id = ++requestId
  isLoading.value = true
  loadError.value = null
  try {
    const result = await fetchCompanyReport(params.value)
    if (id !== requestId) return
    report.value = result
    rememberRows(result.data)
    const { company, reference } = result.filters ?? {}
    if (company && selectedCompany.value?.id !== company.id)
      selectedCompany.value = {
        id: company.id,
        name: company.name,
        country: { code: company.country_code, name: countryName(company.country_code) },
      }
    if (reference && selectedReference.value?.id !== reference.id)
      selectedReference.value = reference
    const codes = new Set(seenCountries.value)
    for (const row of result.data) codes.add(row.country_code)
    seenCountries.value = codes
  } catch (error) {
    if (id !== requestId) return
    loadError.value = errorMessage(error, 'Could not load the companies. Please try again.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(
  () => JSON.stringify(params.value),
  () => {
    // Back / forward: drop a selection the URL no longer has.
    if (!params.value.company_id) selectedCompany.value = null
    if (!params.value.reference_id) selectedReference.value = null
    country.value = params.value.country_code ?? ''
    // Wait for the default country, so the list never shows every country.
    if (params.value.country_code) load()
  },
  { immediate: true },
)

async function exportCsv() {
  if (isExporting.value) return
  isExporting.value = true
  try {
    const { company_id, reference_id, country_code, sort: s } = params.value
    const fileName = await downloadCompanyReportCsv({
      company_id,
      reference_id,
      country_code,
      sort: s,
    })
    toast.success(`Downloaded ${fileName}.`)
  } catch (error) {
    toast.error(errorMessage(error, 'Could not export the companies. Please try again.'))
  } finally {
    isExporting.value = false
  }
}

const rows = computed(() => report.value?.data ?? [])
const meta = computed(() => report.value?.meta ?? null)
const showingFrom = computed(() =>
  meta.value && meta.value.total > 0 ? (meta.value.current_page - 1) * meta.value.per_page + 1 : 0,
)
const showingTo = computed(() =>
  meta.value ? Math.min(meta.value.current_page * meta.value.per_page, meta.value.total) : 0,
)

const companyLink = (id: number) => ({ name: 'company-report', params: { id } })

/* ---------- A number's passports (the dialog) ---------- */

const shown = shallowRef<{
  companyId: number | null
  place: ReportPlace
  title: string
  key: string
} | null>(null)
const shownOpen = ref(false)

/** Opens the passports behind a number (a company's, or every company's for totals). */
function showPassports(companyId: number | null, name: string, place: ReportPlace, label: string) {
  const reference = selectedReference.value ? ` · ${selectedReference.value.name}` : ''
  shown.value = {
    companyId,
    place,
    title: `${name} — ${label}${reference}`,
    key: `${companyId ?? 'all'}-${place}-${JSON.stringify(params.value)}`,
  }
  shownOpen.value = true
}

/** One page of the shown number's passports, with the report's reference (and country) filter. */
function loadShown(page: { page: number; per_page: number }) {
  const s = shown.value!
  const filters = {
    ...page,
    place: s.place === 'total' ? undefined : s.place,
    reference_id: params.value.reference_id,
  }
  return s.companyId === null
    ? fetchAllCompanyPassports({
        ...filters,
        country_code: params.value.country_code,
        company_id: params.value.company_id,
      })
    : fetchCompanyPassports(s.companyId, filters)
}

const numberButton =
  'rounded px-1 underline decoration-dotted underline-offset-4 hover:bg-primary-100 hover:text-primary-900 focus-visible:outline-2'
/** Count headers wrap onto two lines ("Medical / pending"), so every column fits on screen. */
const countTh = 'px-2 py-2 align-bottom font-semibold text-right'
const countSortButton =
  'ml-auto inline-flex max-w-[5.5rem] items-end justify-end gap-0.5 rounded text-right leading-tight uppercase tracking-wide hover:text-primary-800'
const countTd = 'px-2 py-2 text-right tabular-nums'

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
const sortButton =
  'inline-flex items-center gap-1 rounded uppercase tracking-wider hover:text-primary-800'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <section class="glass-card p-4 sm:p-6" aria-label="Companies">
      <!-- Search filter (shows the search fields) on the left, Export CSV on the right -->
      <div class="flex flex-wrap items-center justify-between gap-3" data-toolbar>
        <div class="flex flex-wrap items-center gap-3">
          <button
            type="button"
            class="btn btn-primary text-sm"
            :aria-expanded="filtersOpen"
            aria-controls="companies-filters"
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
          <button
            v-if="hasFilters"
            type="button"
            class="text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
            data-clear-filters
            @click="clearFilters"
          >
            Clear filters
          </button>
        </div>
        <button
          v-if="can('reports.export')"
          type="button"
          class="btn btn-white text-sm"
          :disabled="isExporting || !report"
          data-export
          @click="exportCsv"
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
            <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" />
          </svg>
          {{ isExporting ? 'Exporting…' : 'Export CSV' }}
        </button>
      </div>

      <div
        v-show="filtersOpen"
        id="companies-filters"
        role="search"
        class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        data-filters
      >
        <SearchSelect
          :model-value="selectedCompany"
          :fetch="fetchCompanies"
          :subtitle-of="companySubtitle"
          label="Filter by company"
          placeholder="Search company…"
          none-label="All companies"
          clearable
          data-company-filter
          @update:model-value="onCompanySelected"
        />
        <SearchSelect
          :model-value="selectedReference"
          :fetch="fetchReferences"
          :subtitle-of="referenceSubtitle"
          label="Filter by reference"
          placeholder="Search reference…"
          none-label="All references"
          clearable
          data-reference-filter
          @update:model-value="onReferenceSelected"
        />
        <div>
          <label :for="countryId" class="block text-sm font-medium text-slate-700">Country</label>
          <select :id="countryId" v-model="country" :class="inputClass" data-country>
            <option v-for="c in countryOptions" :key="c.code" :value="c.code">{{ c.name }}</option>
          </select>
        </div>
      </div>

      <div class="mt-6 border-t border-stroke pt-2" :aria-busy="isLoading">
        <!-- Error -->
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center" data-error>
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>

        <!-- First load -->
        <div v-else-if="!report" class="animate-pulse space-y-3 py-4" data-skeleton>
          <div v-for="n in 6" :key="n" class="flex gap-4">
            <div class="h-4 w-1/4 rounded bg-slate-200" />
            <div class="h-4 w-1/6 rounded bg-slate-200" />
            <div class="h-4 w-1/5 rounded bg-slate-200" />
            <div class="hidden h-4 w-1/6 rounded bg-slate-200 md:block" />
          </div>
          <span class="sr-only">Loading companies…</span>
        </div>

        <!-- Empty -->
        <div v-else-if="rows.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{ hasFilters ? 'No companies match these filters.' : 'No companies yet.' }}
          </p>
          <p v-if="!hasFilters" class="mt-1 text-sm text-muted">
            Companies are added from the Add Passport form.
          </p>
        </div>

        <div v-else :class="{ 'opacity-60 transition-opacity': isLoading }">
          <!-- Scrolls inside, so the column headers and the totals stay in view -->
          <div class="max-h-[70vh] overflow-auto" data-table-scroll>
            <table class="pin-first-col w-full text-left text-sm" data-report-table>
              <caption class="sr-only">
                Companies with passport counts. Column headers sort the table.
              </caption>
              <thead
                class="sticky top-0 z-10 bg-white text-xs text-muted shadow-[inset_0_-1px_0_var(--color-stroke,#e2e8f0)]"
              >
                <tr>
                  <th
                    scope="col"
                    class="w-44 px-2 py-3 align-bottom font-semibold whitespace-nowrap"
                    :aria-sort="ariaSort('name')"
                  >
                    <button type="button" :class="sortButton" @click="sortBy('name')">
                      Company
                      <span aria-hidden="true">{{
                        sort.key === 'name' ? (sort.desc ? '↓' : '↑') : ''
                      }}</span>
                    </button>
                  </th>
                  <th scope="col" :class="countTh" :aria-sort="ariaSort('quota')">
                    <button type="button" :class="countSortButton" @click="sortBy('quota')">
                      Quota
                      <span aria-hidden="true">{{
                        sort.key === 'quota' ? (sort.desc ? '↓' : '↑') : ''
                      }}</span>
                    </button>
                  </th>
                  <th
                    v-for="col in COUNT_COLUMNS"
                    :key="col.key"
                    scope="col"
                    :class="countTh"
                    :aria-sort="ariaSort(col.key)"
                  >
                    <button
                      type="button"
                      :class="countSortButton"
                      :data-sort="col.key"
                      @click="sortBy(col.key)"
                    >
                      {{ col.label }}
                      <span aria-hidden="true">{{
                        sort.key === col.key ? (sort.desc ? '↓' : '↑') : ''
                      }}</span>
                    </button>
                  </th>
                  <th scope="col" :class="countTh" :aria-sort="ariaSort('balance')">
                    <button
                      type="button"
                      :class="countSortButton"
                      data-sort="balance"
                      @click="sortBy('balance')"
                    >
                      Balance
                      <span aria-hidden="true">{{
                        sort.key === 'balance' ? (sort.desc ? '↓' : '↑') : ''
                      }}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke">
                <tr
                  v-for="row in rows"
                  :key="row.id"
                  class="align-top hover:bg-primary-50/60"
                  :data-company-row="row.id"
                >
                  <th
                    scope="row"
                    class="max-w-[11rem] px-2 py-2 text-left leading-snug font-semibold break-words"
                  >
                    <RouterLink
                      :to="companyLink(row.id)"
                      class="text-primary-800 underline-offset-4 hover:underline"
                      data-company-link
                    >
                      {{ row.name }}
                    </RouterLink>
                    <span class="block text-xs font-normal text-muted">
                      {{ countryName(row.country_code) }}
                    </span>
                  </th>
                  <td :class="[countTd, row.quota ? 'text-ink' : 'text-slate-400']">
                    {{ row.quota ?? '—' }}
                  </td>
                  <td
                    v-for="col in COUNT_COLUMNS"
                    :key="col.key"
                    :class="[countTd, countClass(col.key, row[col.key])]"
                    :data-count="col.key"
                  >
                    <button
                      v-if="row[col.key] > 0"
                      type="button"
                      :class="numberButton"
                      :aria-label="`${row.name}: ${col.label} passports (${row[col.key]})`"
                      data-show-passports
                      @click="showPassports(row.id, row.name, col.key, col.label)"
                    >
                      {{ row[col.key] }}
                    </button>
                    <template v-else>0</template>
                  </td>
                  <td :class="[countTd, balanceClass(row.balance)]" data-balance>
                    {{ formatBalance(row.balance) }}
                    <span v-if="row.balance !== null && row.balance < 0" class="sr-only">
                      (over quota)
                    </span>
                  </td>
                </tr>
              </tbody>
              <tfoot
                v-if="report.totals"
                class="sticky bottom-0 z-10 bg-primary-50 shadow-[inset_0_2px_0_var(--color-primary-200,#bfdbfe)]"
              >
                <tr class="font-semibold" data-totals>
                  <th scope="row" class="max-w-[11rem] px-2 py-2 text-left text-ink">
                    Totals
                    <span class="block text-xs font-normal text-muted">
                      All {{ meta?.total ?? rows.length }}
                      {{ (meta?.total ?? rows.length) === 1 ? 'company' : 'companies' }}
                    </span>
                  </th>
                  <td :class="[countTd, 'text-ink']" data-total="quota">
                    {{ report.totals.quota ?? '—' }}
                  </td>
                  <td
                    v-for="col in COUNT_COLUMNS"
                    :key="col.key"
                    :class="[countTd, countClass(col.key, report.totals[col.key])]"
                    :data-total="col.key"
                  >
                    <button
                      v-if="report.totals[col.key] > 0"
                      type="button"
                      :class="numberButton"
                      :aria-label="`All companies: ${col.label} passports (${report.totals[col.key]})`"
                      data-show-passports
                      @click="showPassports(null, 'All companies', col.key, col.label)"
                    >
                      {{ report.totals[col.key] }}
                    </button>
                    <template v-else>0</template>
                  </td>
                  <td :class="[countTd, balanceClass(report.totals.balance)]" data-total="balance">
                    {{ formatBalance(report.totals.balance) }}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p class="mt-2 text-xs text-muted" data-count-note>
            Each passport is counted once, where it is now: Medical slip + Medical fit (Calling
            not done yet) + Calling done (waiting for Visa) + Visa done (waiting for BMET) + BMET
            done (waiting for the flight) + Flight done (flown abroad) + Returned + Unfit, plus the
            passports not sent to medical yet = Total. In process = Medical slip to Flight done.
            Click a number to see its passports.
          </p>

          <nav
            v-if="meta"
            aria-label="Pagination"
            class="mt-4 flex flex-col items-center justify-between gap-3 border-t border-stroke pt-4 sm:flex-row"
          >
            <p class="text-sm text-muted">
              Showing {{ showingFrom }}–{{ showingTo }} of {{ meta.total }}
            </p>
            <div v-if="meta.last_page > 1" class="flex items-center gap-2">
              <RouterLink
                v-if="meta.current_page > 1"
                :to="pageLink(meta.current_page - 1)"
                class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
              >
                Previous
              </RouterLink>
              <span class="text-sm text-muted">
                Page {{ meta.current_page }} of {{ meta.last_page }}
              </span>
              <RouterLink
                v-if="meta.current_page < meta.last_page"
                :to="pageLink(meta.current_page + 1)"
                class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
              >
                Next
              </RouterLink>
            </div>
          </nav>
        </div>
      </div>
    </section>

    <ReportPassportsDialog
      v-if="shown"
      v-model:open="shownOpen"
      :title="shown.title"
      :fetch-page="loadShown"
      :load-key="shown.key"
    />
  </div>
</template>
