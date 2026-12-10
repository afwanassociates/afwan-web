<script setup lang="ts">
import { can } from '@/lib/permissions'
import { usePerPage } from '@/composables/usePerPage'
import { computed, ref, shallowRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import LatestStatusText from '@/components/LatestStatusText.vue'
import PassportListBody from '@/components/PassportListBody.vue'
import WorkflowStepper from '@/components/WorkflowStepper.vue'
import {
  downloadCompanyPassportsCsv,
  fetchCompanyPassports,
  fetchCompanyReport,
} from '@/api/reports'
import { useToast } from '@/composables/useToast'
import {
  COUNT_COLUMNS,
  balanceClass,
  countClass,
  listGroups,
  countryName,
  formatBalance,
  rememberRows,
  rememberedRow,
} from '@/lib/companyReport'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { CompanyReportRow, ReportPassports, ReportPlace } from '@/types/report'

/** Rows per page (the dropdown by the pagination): reload from page 1 when it changes. */
const perPage = usePerPage(() => load())

/**
 * One company of the Companies report: a header card with the company and its counts, then the
 * company's passports (newest first) with an Export CSV of all of them. Read-only: no row
 * actions, and the step bar is display only.
 */
const route = useRoute()
const router = useRouter()
const toast = useToast()

const companyId = computed(() => Number(route.params.id))
const page = computed(() => {
  const value = Number(route.query.page)
  return Number.isInteger(value) && value > 1 ? value : 1
})

/* ---------- Header (the company's report row) ---------- */

const row = shallowRef<CompanyReportRow | null>(null)
const rowMissing = ref(false)

/** Finds the company's report row: searching by name when known, else page by page. */
async function findRow(id: number, nameHint: string | null): Promise<CompanyReportRow | null> {
  if (nameHint) {
    const result = await fetchCompanyReport({ search: nameHint, per_page: 100 })
    rememberRows(result.data)
    const found = result.data.find((r) => r.id === id)
    if (found) return found
  }
  for (let p = 1; p <= 20; p++) {
    const result = await fetchCompanyReport({ page: p, per_page: 100 })
    rememberRows(result.data)
    const found = result.data.find((r) => r.id === id)
    if (found) return found
    if (p >= result.meta.last_page) break
  }
  return null
}

let headerLoadedFor: number | null = null

async function loadHeader(id: number, nameHint: string | null) {
  rowMissing.value = false
  try {
    row.value = rememberedRow(id) ?? (await findRow(id, nameHint))
    rowMissing.value = row.value === null
  } catch {
    rowMissing.value = row.value === null
  }
}

/** The Company report's columns (each passport counted once, where it is now). */
const MINI_COUNTS = COUNT_COLUMNS

/* ---------- The list's column filter (in the URL) ---------- */

/** ?place= (a column: Medical pending, In process, …) narrows the passports. */
const place = computed<ReportPlace | undefined>(() => {
  const value = String(route.query.place ?? '')
  return MINI_COUNTS.some((c) => c.key === value && c.key !== 'total')
    ? (value as ReportPlace)
    : undefined
})
const placeLabel = computed(() => MINI_COUNTS.find((c) => c.key === place.value)?.label)
const isFiltered = computed(() => place.value !== undefined)

/** Shows the passports of one column (Total: all of them). */
function filterBy(newPlace: ReportPlace | undefined) {
  router.replace({
    query: {
      ...route.query,
      place: newPlace && newPlace !== 'total' ? newPlace : undefined,
      page: undefined,
    },
  })
}

const isActive = (key: ReportPlace) => isFiltered.value && place.value === key

/* ---------- Passports ---------- */

const list = shallowRef<ReportPassports | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
const notFound = ref(false)
let requestId = 0

async function load() {
  const id = companyId.value
  const request = ++requestId
  isLoading.value = true
  loadError.value = null
  notFound.value = false
  try {
    const result = await fetchCompanyPassports(id, {
      page: page.value,
      per_page: perPage.value,
      place: place.value,
    })
    if (request !== requestId) return
    list.value = result
    // Once per company (not per page): the header row and the agent's phone and email.
    // A row cached from the Companies list still needs the contact lookup.
    if (headerLoadedFor !== id) {
      headerLoadedFor = id
      loadHeader(id, result.data[0]?.company?.name ?? null)
    }
  } catch (error) {
    if (request !== requestId) return
    if (errorStatus(error) === 404) notFound.value = true
    else loadError.value = errorMessage(error, 'Could not load the passports. Please try again.')
  } finally {
    if (request === requestId) isLoading.value = false
  }
}

watch(
  [companyId, page, place],
  ([id], old) => {
    if (!old || old[0] !== id) {
      row.value = rememberedRow(id) ?? null
      list.value = null
    }
    load()
  },
  { immediate: true },
)

const pageLink = (p: number) => ({ query: { ...route.query, page: p > 1 ? String(p) : undefined } })
/* ---------- Export ---------- */

const isExporting = ref(false)

/** Downloads every passport of this company (all pages) as CSV. */
async function exportCsv() {
  if (isExporting.value) return
  isExporting.value = true
  try {
    const fileName = await downloadCompanyPassportsCsv(companyId.value, { place: place.value })
    toast.success(`Downloaded ${fileName}.`)
  } catch (error) {
    toast.error(errorMessage(error, 'Could not export the passports. Please try again.'))
  } finally {
    isExporting.value = false
  }
}

const title = computed(() => row.value?.name ?? list.value?.data[0]?.company?.name ?? 'Company')
const th = 'py-3 pr-4 font-semibold'
/** Reference-wise group headings (the API sorts a company's passports by reference). */
const groups = computed(() => listGroups(list.value))
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <RouterLink
      :to="{ name: 'companies' }"
      class="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
    >
      <span aria-hidden="true">←</span> All companies
    </RouterLink>

    <div v-if="notFound" class="glass-card mt-4 p-8 text-center" role="alert" data-not-found>
      <p class="font-semibold text-ink">This company does not exist.</p>
      <p class="mt-1 text-sm text-muted">It may have been removed.</p>
    </div>

    <template v-else>
      <!-- Header card -->
      <section class="glass-card mt-4 p-5 sm:p-6" aria-labelledby="company-heading" data-header>
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 id="company-heading" class="text-2xl font-bold text-primary-900 sm:text-3xl">
              {{ title }}
            </h1>
            <p v-if="row" class="mt-1 text-sm text-muted">{{ countryName(row.country_code) }}</p>
          </div>
          <div v-if="row" class="text-right" data-balance>
            <p class="text-xs font-semibold tracking-wider text-muted uppercase">Balance</p>
            <p class="text-2xl font-bold tabular-nums" :class="balanceClass(row.balance)">
              {{ formatBalance(row.balance) }}
            </p>
            <p class="text-xs text-muted">
              <template v-if="row.quota === null">No quota set</template>
              <template v-else>of a quota of {{ row.quota }}</template>
            </p>
          </div>
        </div>

        <div v-if="!row && !rowMissing" class="mt-4 animate-pulse space-y-2" data-header-skeleton>
          <div class="h-4 w-1/3 rounded bg-slate-200" />
          <div class="h-4 w-1/4 rounded bg-slate-200" />
          <span class="sr-only">Loading company details…</span>
        </div>
        <p v-else-if="!row" class="mt-4 text-sm text-muted">Company details are not available.</p>

        <template v-else>
          <ul class="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5" data-mini-counts>
            <li v-for="c in MINI_COUNTS" :key="c.key" :data-mini="c.key">
              <button
                type="button"
                class="w-full rounded-xl bg-white/80 px-3 py-2 text-left ring-1 ring-stroke hover:ring-primary-300"
                :class="{ 'ring-2 ring-primary-600': isActive(c.key) }"
                :aria-pressed="isActive(c.key)"
                @click="filterBy(c.key)"
              >
                <span class="block text-xs text-muted">{{ c.label }}</span>
                <span class="text-lg font-bold tabular-nums" :class="countClass(c.key, row[c.key])">
                  {{ row[c.key] }}
                </span>
              </button>
            </li>
          </ul>
        </template>
      </section>

      <!-- Passports: the heading and Export CSV above the card, the list inside it. -->
      <div class="mt-6 flex flex-wrap items-end justify-between gap-4" data-passports-header>
        <div class="flex flex-wrap items-center gap-3">
          <h2 id="passports-heading" class="text-lg font-semibold text-ink">Passports</h2>
          <span
            v-if="isFiltered"
            class="inline-flex items-center gap-2 rounded-full bg-primary-100 px-3 py-1 text-sm font-semibold text-primary-900"
            data-list-filter
          >
            {{ placeLabel }}
            <button
              type="button"
              class="text-primary-700 underline underline-offset-2"
              data-show-all
              @click="filterBy(undefined)"
            >
              Show all
            </button>
          </span>
        </div>
        <button
          v-if="can('reports.export')"
          type="button"
          class="btn btn-white text-sm"
          :disabled="isExporting || !list || list.data.length === 0"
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
      <section class="glass-card mt-3 p-4 sm:p-6" aria-labelledby="passports-heading">
        <div>
          <PassportListBody
            :list="list"
            :is-loading="isLoading"
            :load-error="loadError"
            :page-link="pageLink"
            :empty-title="
              isFiltered ? 'No passports match this filter.' : 'This company has no passports yet.'
            "
            @retry="load"
          >
            <div class="overflow-x-auto">
              <table class="w-full text-left text-sm" data-passports>
                <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
                  <tr>
                    <th scope="col" :class="[th, 'text-right']">No.</th>
                    <th scope="col" :class="th">Name</th>
                    <th scope="col" :class="th">Passport no</th>
                    <th scope="col" :class="th">Reference</th>
                    <th scope="col" :class="th">Latest status</th>
                    <th scope="col" :class="[th, 'pr-0']">Progress</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-stroke">
                  <template v-for="(p, index) in list?.data ?? []" :key="p.id">
                    <tr
                      v-if="groups.startsAt(index)"
                      class="bg-primary-50/60"
                      :data-group="groups.id(p)"
                    >
                      <th scope="colgroup" colspan="6" class="px-3 py-2 text-left text-sm">
                        <span class="font-semibold text-primary-900">{{ groups.name(p) }}</span>
                        <span class="ml-2 font-normal text-muted">
                          {{ groups.count(p) }}
                          {{ groups.count(p) === 1 ? 'passport' : 'passports' }}
                        </span>
                      </th>
                    </tr>
                    <tr class="align-top" :data-passport-row="p.id">
                      <td
                        class="py-3 pr-4 text-right text-slate-700 tabular-nums"
                        data-cell="entry_no"
                      >
                        {{ p.entry_no }}
                      </td>
                      <th scope="row" class="py-3 pr-4 text-left font-semibold text-ink">
                        {{ p.passport_name }}
                      </th>
                      <td class="py-3 pr-4 font-mono tracking-wider whitespace-nowrap text-ink">
                        {{ p.passport_number }}
                      </td>
                      <td class="py-3 pr-4 text-slate-700">{{ p.reference?.name ?? '—' }}</td>
                      <td class="py-3 pr-4">
                        <LatestStatusText :latest-status="p.latest_status" />
                      </td>
                      <td class="py-3">
                        <!-- Display only: no workflow buttons on this page. -->
                        <WorkflowStepper :steps="p.workflow.steps" compact />
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </div>
          </PassportListBody>
        </div>
      </section>
    </template>
  </div>
</template>
