<script setup lang="ts">
import { usePerPage } from '@/composables/usePerPage'
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type LocationQuery } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import PassportListBody from '@/components/PassportListBody.vue'
import SearchSelect from '@/components/SearchSelect.vue'
import SelectionActionBar from '@/components/SelectionActionBar.vue'
import { searchCompanies } from '@/api/companies'
import {
  bulkUndoPassportReturns,
  downloadReturnedPassportsCsv,
  listReturnedPassports,
  undoPassportReturn,
} from '@/api/passports'
import { fetchCompanyReport } from '@/api/reports'
import { useDebounce } from '@/composables/useDebounce'
import { useToast } from '@/composables/useToast'
import { countryName } from '@/lib/companyReport'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { referenceSubtitle, searchReferenceOptions } from '@/lib/referenceOptions'
import { canAccessArea } from '@/lib/roles'
import { can } from '@/lib/permissions'
import { TABLE_HEAD } from '@/lib/tableClasses'
import { useAuthStore } from '@/stores/auth'
import { useWorkflowStore } from '@/stores/workflow'
import { usePageHeading } from '@/composables/usePageHeading'
import type { Paginated } from '@/types/auth'
import type {
  CompanySummary,
  ReferenceSummary,
  ReturnedPassport,
  ReturnedPassportFilters,
} from '@/types/passport'

/** Rows per page (the dropdown by the pagination): reload from page 1 when it changes. */
const perPage = usePerPage(() => load())

/**
 * Returned Passports: every passport handed back to its owner, reference-wise (a heading row
 * per reference with its count, A to Z, no reference last), newest return first within each.
 * Read-only for every staff role; the operations head may undo a return (the passport goes
 * back to the step it was at). Search, company, reference and return date range live in the
 * URL, behind the Search filter button.
 */

const HEADING = {
  title: 'Returned Passports',
  subtitle: 'Passports handed back to their owners. Newest return first.',
}
usePageHeading(() => HEADING)

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const toast = useToast()
const workflow = useWorkflowStore()

const searchId = useId()
const dateFromId = useId()
const dateToId = useId()

/** The passport team opens passports and uses the lookups; others use the reports. */
const isDataEntry = computed(() => {
  const role = auth.user?.role
  return role !== undefined && canAccessArea(role, 'data_entry')
})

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
const fetchReferences = (query: string) =>
  searchReferenceOptions(query, isDataEntry.value, filters.value.company_id ?? undefined)

/* ---------- Filters (in the URL) ---------- */

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const idFrom = (value: unknown) => {
  const id = Number(text(value))
  return Number.isInteger(id) && id > 0 ? id : null
}

const filters = computed(() => {
  const page = Number(text(route.query.page))
  return {
    q: text(route.query.q).trim(),
    company_id: idFrom(route.query.company_id),
    reference_id: idFrom(route.query.reference_id),
    date_from: text(route.query.date_from),
    date_to: text(route.query.date_to),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  }
})
type Filters = typeof filters.value

/** How many searches are in use: shown on the Search filter button. */
const searchCount = computed(() => {
  const f = filters.value
  return [f.q, f.company_id, f.reference_id, f.date_from || f.date_to].filter(Boolean).length
})
const hasFilters = computed(() => searchCount.value > 0)

/** The search fields are shown on demand (Search filter); open while any is in use. */
const filtersOpen = ref(searchCount.value > 0)

function queryWith(changes: Partial<Filters>): LocationQuery {
  const next = { ...filters.value, page: 1, ...changes }
  const query: LocationQuery = {}
  for (const [key, value] of Object.entries(next)) {
    // Page 1 is the default and stays out of the URL; any other 1 (company or reference id 1)
    // is a real choice and must stay.
    if (key === 'page' && value === 1) continue
    if (value) query[key] = String(value)
  }
  return query
}

/** The API query for the current filters (without the page). */
const apiFilters = computed<Omit<ReturnedPassportFilters, 'page' | 'per_page'>>(() => {
  const f = filters.value
  return {
    q: f.q || undefined,
    company_id: f.company_id ?? undefined,
    reference_id: f.reference_id ?? undefined,
    date_from: f.date_from || undefined,
    date_to: f.date_to || undefined,
  }
})

const search = ref(filters.value.q)
const selectedReference = ref<ReferenceSummary | null>(null)
const selectedCompany = ref<CompanySummary | null>(null)

const searchDebounce = useDebounce(
  () => router.replace({ query: queryWith({ q: search.value.trim() }) }),
  300,
)

function onReferenceSelected(value: ReferenceSummary | null) {
  selectedReference.value = value
  router.replace({ query: queryWith({ reference_id: value?.id ?? null }) })
}

function onCompanySelected(value: CompanySummary | null) {
  selectedCompany.value = value
  router.replace({ query: queryWith({ company_id: value?.id ?? null }) })
}

function onDate(key: 'date_from' | 'date_to', event: Event) {
  router.replace({ query: queryWith({ [key]: (event.target as HTMLInputElement).value }) })
}

function clearFilters() {
  search.value = ''
  selectedReference.value = null
  selectedCompany.value = null
  searchDebounce.cancel()
  router.replace({ query: {} })
}

watch(filters, (f) => {
  if (f.q !== search.value.trim()) search.value = f.q
  if (!f.reference_id && selectedReference.value) selectedReference.value = null
  if (!f.company_id && selectedCompany.value) selectedCompany.value = null
})

/**
 * The page opened with ?company_id= / ?reference_id= (reload, Back, a shared link): show the
 * chosen company and reference in their boxes, not an empty box over a filtered list. The
 * names come from the listed rows (each carries its company and reference), else the lookups.
 */
async function restoreChoices(rows: ReturnedPassport[]) {
  const f = filters.value
  if (f.company_id && selectedCompany.value?.id !== f.company_id) {
    const fromRow = rows.find((r) => r.company.id === f.company_id)?.company
    const found =
      fromRow ?? (await fetchCompanies('').catch(() => [])).find((c) => c.id === f.company_id)
    if (found && filters.value.company_id === f.company_id)
      selectedCompany.value = found as CompanySummary
  }
  if (f.reference_id && selectedReference.value?.id !== f.reference_id) {
    const fromRow = rows.find((r) => r.reference?.id === f.reference_id)?.reference
    const found =
      fromRow ?? (await fetchReferences('').catch(() => [])).find((r) => r.id === f.reference_id)
    if (found && filters.value.reference_id === f.reference_id)
      selectedReference.value = found as ReferenceSummary
  }
}

/** "Returned to" before "Returned from": say so instead of a failed load. */
const dateError = computed(() => {
  const f = filters.value
  return f.date_from && f.date_to && f.date_to < f.date_from
    ? 'The "Returned to" date must be on or after the "Returned from" date.'
    : null
})

/* ---------- Loading ---------- */

const list = shallowRef<Paginated<ReturnedPassport> | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

async function load() {
  const id = ++requestId
  const f = filters.value
  if (dateError.value) {
    isLoading.value = false
    return
  }
  isLoading.value = true
  loadError.value = null
  try {
    const result = await listReturnedPassports({
      ...apiFilters.value,
      page: f.page,
      per_page: perPage.value,
    })
    if (id !== requestId) return
    const { current_page, last_page } = result.meta
    if (result.data.length === 0 && current_page > last_page && last_page >= 1) {
      router.replace({ query: queryWith({ ...f, page: last_page }) })
      return
    }
    list.value = result
    restoreChoices(result.data)
  } catch (error) {
    if (id !== requestId) return
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the returned passports.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(
  () => JSON.stringify(filters.value),
  () => {
    if (route.name === 'returned-passports') load()
  },
  { immediate: true },
)

const pageLink = (page: number) => ({ query: queryWith({ ...filters.value, page }) })

/* ---------- Reference-wise ---------- */

/** Returns per reference with these searches (every page): "" is no reference. */
const referenceCounts = computed(() => {
  const meta = list.value?.meta as {
    reference_counts?: { reference_id: number | null; count: number }[]
  }
  return new Map((meta?.reference_counts ?? []).map((r) => [String(r.reference_id ?? ''), r.count]))
})
const referenceKey = (row: ReturnedPassport) => String(row.reference?.id ?? '')

/** A heading row before the first row of each reference on the page. */
const startsReference = (index: number) => {
  const rows = list.value?.data ?? []
  return index === 0 || referenceKey(rows[index]!) !== referenceKey(rows[index - 1]!)
}

/* ---------- Export ---------- */

const isExporting = ref(false)

async function exportCsv() {
  if (isExporting.value) return
  isExporting.value = true
  try {
    const fileName = await downloadReturnedPassportsCsv(apiFilters.value)
    toast.success(`Downloaded ${fileName}.`)
  } catch (error) {
    toast.error(errorMessage(error, 'Could not export the returned passports. Please try again.'))
  } finally {
    isExporting.value = false
  }
}

/* ---------- Undo return (the operations head) ---------- */

const undoTarget = ref<ReturnedPassport | null>(null)
const undoOpen = ref(false)
const undoBusy = ref(false)
const undoError = ref<string | null>(null)

function askUndo(row: ReturnedPassport) {
  undoTarget.value = row
  undoError.value = null
  undoOpen.value = true
}

async function confirmUndo() {
  const row = undoTarget.value
  if (!row) return
  undoBusy.value = true
  undoError.value = null
  try {
    await undoPassportReturn(row.passport.id)
    undoOpen.value = false
    toast.success(`${row.passport.passport_number}: back in ${row.stage_label}.`)
    load()
    workflow.refresh()
  } catch (error) {
    const code = errorStatus(error)
    if (code === 403) undoError.value = 'Only the Operations Head can undo a return.'
    else if (code !== 401)
      undoError.value = errorMessage(error, 'Could not undo the return. Please try again.')
  } finally {
    undoBusy.value = false
  }
}

/* ---------- Undo many returns at once (the operations head) ---------- */

/** Tick boxes only for the people who undo returns. */
const canUndoMany = computed(() => can('passport.undo_return'))
/** Ticked passports (their ids); ticks survive paging, another search clears them. */
const selected = ref(new Set<number>())
const seenRows = new Map<number, ReturnedPassport>()
watch(list, (page) => page?.data.forEach((row) => seenRows.set(row.passport.id, row)))
watch(
  () => JSON.stringify({ ...filters.value, page: undefined }),
  () => (selected.value = new Set()),
)

const undoableOnPage = computed(() => (list.value?.data ?? []).filter((row) => row.can_undo))
const allOnPageTicked = computed(
  () =>
    undoableOnPage.value.length > 0 &&
    undoableOnPage.value.every((row) => selected.value.has(row.passport.id)),
)

function tick(id: number) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

function tickAllOnPage() {
  const next = new Set(selected.value)
  const all = allOnPageTicked.value
  for (const row of undoableOnPage.value) {
    if (all) next.delete(row.passport.id)
    else next.add(row.passport.id)
  }
  selected.value = next
}

/** "Shamim Ahmed (3), Karim Mia (1)": who the ticked passports belong to. */
const tickedReferences = computed(() => {
  const counts = new Map<string, number>()
  for (const id of selected.value) {
    const name = seenRows.get(id)?.reference?.name ?? 'No reference'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.entries()].map(([name, n]) => `${name} (${n})`).join(', ')
})

const undoManyOpen = ref(false)
const undoManyBusy = ref(false)
const undoManyError = ref<string | null>(null)

function askUndoMany() {
  undoManyError.value = null
  undoManyOpen.value = true
}

async function confirmUndoMany() {
  if (undoManyBusy.value || selected.value.size === 0) return
  undoManyBusy.value = true
  undoManyError.value = null
  try {
    const result = await bulkUndoPassportReturns([...selected.value])
    if (result.updated.length)
      toast.success(`${result.updated.length} passport(s) back where they were.`)
    // The skipped ones stay ticked, with the reason.
    selected.value = new Set(result.skipped.map((p) => p.id))
    if (result.skipped.length) {
      undoManyError.value = result.skipped
        .map((p) => `${p.passport_number ?? `#${p.id}`}: ${p.reason}`)
        .join(' ')
    } else undoManyOpen.value = false
    load()
    workflow.refresh()
  } catch (error) {
    const code = errorStatus(error)
    if (code === 403) undoManyError.value = 'Only the Operations Head can undo a return.'
    else if (code !== 401)
      undoManyError.value = errorMessage(error, 'Could not undo the returns. Please try again.')
  } finally {
    undoManyBusy.value = false
  }
}

const emptyTitle = computed(() =>
  hasFilters.value ? 'No returned passports match these searches.' : 'No passports returned yet.',
)

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
const th = 'py-3 pr-4 font-semibold whitespace-nowrap'
const td = 'py-3 pr-4 text-slate-800'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <section class="glass-card p-4 sm:p-6" aria-label="Returned passports">
      <!-- Search filter (shows the search fields) on the left, Export CSV on the right -->
      <div class="flex flex-wrap items-center justify-between gap-3" data-toolbar>
        <div class="flex flex-wrap items-center gap-3">
          <button
            type="button"
            class="btn btn-primary text-sm"
            :aria-expanded="filtersOpen"
            aria-controls="returned-filters"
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
            @click="clearFilters"
          >
            Clear searches
          </button>
        </div>
        <button
          v-if="can('reports.export')"
          type="button"
          class="btn btn-white text-sm"
          :disabled="isExporting || !list"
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
        id="returned-filters"
        role="search"
        class="mt-4 space-y-4"
        data-filters
      >
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label :for="searchId" class="block text-sm font-medium text-slate-700">Search</label>
            <input
              :id="searchId"
              v-model="search"
              type="search"
              autocomplete="off"
              placeholder="SL, name or passport number"
              :class="inputClass"
              data-search
              @input="searchDebounce.run()"
            />
          </div>
          <SearchSelect
            :model-value="selectedCompany"
            :fetch="fetchCompanies"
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
        </div>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label :for="dateFromId" class="block text-sm font-medium text-slate-700">
              Returned from
            </label>
            <input
              :id="dateFromId"
              type="date"
              :value="filters.date_from"
              :max="filters.date_to || undefined"
              :class="inputClass"
              data-date-from
              @change="onDate('date_from', $event)"
            />
          </div>
          <div>
            <label :for="dateToId" class="block text-sm font-medium text-slate-700">
              Returned to
            </label>
            <input
              :id="dateToId"
              type="date"
              :value="filters.date_to"
              :min="filters.date_from || undefined"
              :class="inputClass"
              data-date-to
              @change="onDate('date_to', $event)"
            />
          </div>
        </div>
        <p v-if="dateError" role="alert" class="text-sm text-red-700" data-date-error>
          {{ dateError }}
        </p>
      </div>

      <div v-if="canUndoMany" class="mt-4">
        <SelectionActionBar
          v-if="selected.size > 0"
          :count="selected.size"
          label="Undo return"
          data-bulk-undo-return
          @run="askUndoMany"
          @clear="selected = new Set()"
        />
        <p v-else class="text-xs text-muted" data-bulk-hint>
          Tick passports to undo their returns together.
        </p>
      </div>

      <div class="mt-6 border-t border-stroke pt-2">
        <PassportListBody
          :list="list"
          :is-loading="isLoading"
          :load-error="loadError"
          :page-link="pageLink"
          :empty-title="emptyTitle"
          @retry="load"
        >
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead :class="TABLE_HEAD">
                <tr>
                  <th v-if="canUndoMany" scope="col" class="w-8 py-3 pr-2">
                    <input
                      type="checkbox"
                      class="h-4 w-4 rounded border-slate-300"
                      :checked="allOnPageTicked"
                      :indeterminate="
                        !allOnPageTicked &&
                        undoableOnPage.some((row) => selected.has(row.passport.id))
                      "
                      :disabled="undoableOnPage.length === 0"
                      aria-label="Tick all on this page"
                      data-select-all
                      @change="tickAllOnPage"
                    />
                  </th>
                  <th scope="col" :class="[th, 'text-right']">No.</th>
                  <th scope="col" :class="th">Passport</th>
                  <th scope="col" :class="th">Company</th>
                  <th scope="col" :class="th">Was at</th>
                  <th scope="col" :class="th">Return date</th>
                  <th scope="col" :class="th">Receiver</th>
                  <th scope="col" :class="th">Phone</th>
                  <th scope="col" :class="th">NID / Passport no.</th>
                  <th scope="col" :class="th">Returned by</th>
                  <th scope="col" class="py-3 font-semibold">
                    <span class="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke">
                <template v-for="(row, index) in list?.data ?? []" :key="row.id">
                  <tr
                    v-if="startsReference(index)"
                    class="bg-primary-50/60"
                    :data-reference-group="row.reference?.id ?? 'none'"
                  >
                    <th
                      scope="colgroup"
                      :colspan="canUndoMany ? 11 : 10"
                      class="px-3 py-2 text-left text-sm"
                    >
                      <span class="font-semibold text-primary-900">{{
                        row.reference?.name ?? 'No reference'
                      }}</span>
                      <span class="ml-2 font-normal text-muted"
                        >{{ referenceCounts.get(referenceKey(row)) ?? 0 }} returned</span
                      >
                    </th>
                  </tr>
                  <tr class="align-top" data-row>
                    <td v-if="canUndoMany" class="py-3 pr-2">
                      <input
                        v-if="row.can_undo"
                        type="checkbox"
                        class="h-4 w-4 rounded border-slate-300"
                        :checked="selected.has(row.passport.id)"
                        :aria-label="`Tick ${row.passport.passport_name}`"
                        :data-select-row="row.passport.id"
                        @change="tick(row.passport.id)"
                      />
                    </td>
                    <td :class="[td, 'text-right tabular-nums']">{{ row.passport.entry_no }}</td>
                    <td :class="td">
                      <RouterLink
                        v-if="isDataEntry"
                        :to="{ name: 'passport-detail', params: { id: row.passport.id } }"
                        class="rounded-sm font-semibold text-primary-900 underline-offset-4 hover:underline"
                      >
                        {{ row.passport.passport_name }}
                      </RouterLink>
                      <span v-else class="font-semibold text-primary-900">
                        {{ row.passport.passport_name }}
                      </span>
                      <span class="block font-mono text-xs tracking-wider text-slate-600">
                        {{ row.passport.passport_number }}
                      </span>
                    </td>
                    <td :class="td">{{ row.company.name }}</td>
                    <td :class="[td, 'whitespace-nowrap']">{{ row.stage_label }}</td>
                    <td :class="[td, 'whitespace-nowrap']">{{ toDisplayDate(row.return_date) }}</td>
                    <td :class="td">{{ row.receiver_name }}</td>
                    <td :class="[td, 'whitespace-nowrap']">{{ row.receiver_phone }}</td>
                    <td :class="td">{{ row.receiver_id_no || '—' }}</td>
                    <td :class="td">{{ row.returned_by?.name ?? '—' }}</td>
                    <td class="py-3 text-right">
                      <button
                        v-if="row.can_undo"
                        type="button"
                        class="rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap text-primary-700 hover:bg-primary-50"
                        data-undo-return
                        @click="askUndo(row)"
                      >
                        Undo return<span class="sr-only"> {{ row.passport.passport_number }}</span>
                      </button>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </PassportListBody>
      </div>
    </section>

    <ConfirmDialog
      v-model:open="undoOpen"
      title="Undo return"
      confirm-label="Undo return"
      :busy="undoBusy"
      :error="undoError"
      @confirm="confirmUndo"
    >
      <p v-if="undoTarget">
        Bring <strong>{{ undoTarget.passport.passport_name }}</strong> back into the workflow? It
        goes back to {{ undoTarget.stage_label }}, exactly where it was. The return stays in the
        history.
      </p>
    </ConfirmDialog>

    <ConfirmDialog
      v-model:open="undoManyOpen"
      :title="`Undo ${selected.size} returns`"
      confirm-label="Undo returns"
      :busy="undoManyBusy"
      :error="undoManyError"
      @confirm="confirmUndoMany"
    >
      <p>
        Bring these <strong>{{ selected.size }} passports</strong> back into the workflow? Each goes
        back to the step it was at. The returns stay in the history.
      </p>
      <p class="mt-2 text-sm text-muted" data-undo-references>{{ tickedReferences }}</p>
    </ConfirmDialog>
  </div>
</template>
