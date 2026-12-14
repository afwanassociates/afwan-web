<script setup lang="ts">
import AgentFilterBar from '@/components/agents/AgentFilterBar.vue'
import { usePerPage } from '@/composables/usePerPage'
import PerPageSelect from '@/components/PerPageSelect.vue'
import { computed, onMounted, ref, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type LocationQuery } from 'vue-router'
import ArrowIcon from '@/components/ArrowIcon.vue'
import MedicalSlipModal from '@/components/MedicalSlipModal.vue'
import PassportTable from '@/components/PassportTable.vue'
import ReturnPassportDialog from '@/components/ReturnPassportDialog.vue'
import SelectionActionBar from '@/components/SelectionActionBar.vue'
import { useBulkReturn } from '@/composables/useBulkReturn'
import BulkAssignAgentDialog from '@/components/agents/BulkAssignAgentDialog.vue'
import { can } from '@/lib/permissions'
import { bulkRequestAgentUndo, fetchAgentTabCounts, type AgentTabCounts } from '@/api/agents'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import { useToast } from '@/composables/useToast'
import SearchSelect from '@/components/SearchSelect.vue'
import { searchCompanies } from '@/api/companies'
import { listPassports } from '@/api/passports'
import { useDebounce } from '@/composables/useDebounce'
import { errorMessage, errorStatus } from '@/lib/errors'
import { referenceSubtitle, searchReferenceOptions } from '@/lib/referenceOptions'
import { useAuthStore } from '@/stores/auth'
import { useWorkflowStore } from '@/stores/workflow'
import type { Paginated } from '@/types/auth'
import type { CompanySummary, PassportEntry, ReferenceSummary } from '@/types/passport'
import { usePageHeading } from '@/composables/usePageHeading'

/** Rows per page (the dropdown by the pagination): reload from page 1 when it changes. */
const perPage = usePerPage(() => load())

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const workflow = useWorkflowStore()

usePageHeading(() => ({
  title: 'Passport Entry List',
  subtitle: 'Passports entered, waiting for their medical slip.',
}))
workflow.load()

const searchId = useId()

/**
 * This page lists only passports at the "Passport entered" stage: no medical slip date yet
 * (and so not unfit). Adding the medical slip moves a passport on to Medical → Pending.
 */
const STAGE = 'passport'

/* ---------- Filters, kept in the URL query ---------- */

/** Query keys of older versions of this page; ignored and dropped from the URL. */
const OLD_KEYS = [
  'reference_type',
  // The old reference text search (now Filter by reference, ?reference_id=).
  'reference',
  'reference_name',
  'company_name',
  'company_country_code',
  'company',
  'stage',
]

interface Filters {
  /** SL (digits only, exact), name or passport number */
  q: string
  /** Selected reference ID (Filter by reference) */
  reference_id: number | null
  /** Selected company ID */
  company_id: number | null
  /** YYYY-MM-DD: received date range start */
  received_from: string
  /** YYYY-MM-DD: received date range end */
  received_to: string
  /** none: passports without an approved recruitment agent · approved: one agent's passports */
  tab: AgentTab
  /** The agent shown on the Ready for Medical tab. */
  agent: number | null
  page: number
}

type AgentTab = 'none' | 'approved'

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const positiveInt = (value: unknown) => {
  const n = Number(text(value))
  return Number.isInteger(n) && n > 0 ? n : null
}

const filters = computed<Filters>(() => ({
  q: text(route.query.q).trim(),
  reference_id: positiveInt(route.query.reference_id),
  company_id: positiveInt(route.query.company_id),
  received_from: text(route.query.received_from).trim(),
  received_to: text(route.query.received_to).trim(),
  tab: route.query.tab === 'approved' ? 'approved' : 'none',
  agent: route.query.tab === 'approved' ? positiveInt(route.query.agent) : null,
  page: positiveInt(route.query.page) ?? 1,
}))

/** How many searches are in use: shown on the Search filter button. */
const searchCount = computed(
  () =>
    [
      filters.value.q,
      filters.value.reference_id,
      filters.value.company_id,
      filters.value.received_from || filters.value.received_to,
    ].filter(Boolean).length,
)
const hasFilters = computed(() => searchCount.value > 0)

/** The search fields are shown on demand (Search filter, right of the tabs); open while in use. */
const filtersOpen = ref(searchCount.value > 0)

/** Builds the URL query from the current filters plus `changes`. Changing a search resets the page. */
function queryWith(changes: Partial<Filters>): LocationQuery {
  const next = { ...filters.value, page: 1, ...changes }
  const query: LocationQuery = {}
  if (next.q) query.q = next.q
  if (next.reference_id) query.reference_id = String(next.reference_id)
  if (next.company_id) query.company_id = String(next.company_id)
  if (next.received_from) query.received_from = next.received_from
  if (next.received_to) query.received_to = next.received_to
  if (next.tab === 'approved') {
    query.tab = 'approved'
    if (next.agent) query.agent = String(next.agent)
  }
  if (next.page > 1) query.page = String(next.page)
  return query
}

// The searches: debounced, and `replace` so typing does not flood the browser history.
const search = ref(filters.value.q)
const selectedReference = ref<ReferenceSummary | null>(null)
const selectedCompany = ref<CompanySummary | null>(null)
const receivedFrom = ref(filters.value.received_from)
const receivedTo = ref(filters.value.received_to)
const receivedFromId = useId()
const receivedToId = useId()

/**
 * Puts all text searches in the URL at once.
 */
function applySearches() {
  router.replace({
    query: queryWith({
      q: search.value.trim(),
      received_from: receivedFrom.value,
      received_to: receivedTo.value,
    }),
  })
}

const debouncedSearch = useDebounce(applySearches, 300)
/** With a company chosen, only references that have passports of that company. */
const fetchReferences = (query: string) =>
  searchReferenceOptions(query, true, filters.value.company_id ?? undefined)

function onReferenceSelected(value: ReferenceSummary | null) {
  selectedReference.value = value
  router.replace({ query: queryWith({ reference_id: value?.id ?? null }) })
}

function onCompanySelected(value: CompanySummary | null) {
  selectedCompany.value = value
  router.replace({ query: queryWith({ company_id: value?.id ?? null }) })
}

// Back / forward: show what the URL says.
watch(filters, (f) => {
  if (f.q !== search.value.trim()) search.value = f.q
  if (!f.reference_id && selectedReference.value) selectedReference.value = null
  if (!f.company_id && selectedCompany.value) selectedCompany.value = null
  if (f.received_from !== receivedFrom.value) receivedFrom.value = f.received_from
  if (f.received_to !== receivedTo.value) receivedTo.value = f.received_to
})

function clearFilters() {
  search.value = ''
  selectedReference.value = null
  selectedCompany.value = null
  receivedFrom.value = ''
  receivedTo.value = ''
  debouncedSearch.cancel()
  // The tab and the agent stay: only the searches are cleared.
  const { tab, agent } = filters.value
  router.push({
    query: queryWith({
      q: '',
      reference_id: null,
      company_id: null,
      received_from: '',
      received_to: '',
      tab,
      agent,
    }),
  })
}

/* ---------- Tabs: Waiting for Agent / Ready for Medical (one agent at a time) ---------- */

const counts = ref<AgentTabCounts | null>(null)
let countsRequest = 0

async function loadCounts(): Promise<AgentTabCounts | null> {
  const id = ++countsRequest
  try {
    const result = await fetchAgentTabCounts(STAGE)
    if (id === countsRequest) counts.value = result
    return result
  } catch {
    // The counts just stay as they were (the list still loads).
    return null
  }
}

function setTab(tab: AgentTab) {
  if (filters.value.tab === tab) return
  router.push({ query: queryWith({ tab, agent: null }) })
}

/** The Ready for Medical tab's agent dropdown: null (all agents) or an agent id. */
const agentFilter = computed({
  get: () => filters.value.agent,
  set: (agent: number | 'none' | null) => {
    router.replace({
      query: queryWith({ tab: 'approved', agent: typeof agent === 'number' ? agent : null }),
    })
  },
})

/** The dropdown's counts: approved passports only (no "No agent" on this tab). */
const approvedCounts = computed(() => (counts.value ? { ...counts.value, none: 0 } : null))

/** The agent shown on the Ready for Medical tab (from the counts, with its name). */
const currentAgent = computed(
  () => counts.value?.agents.find((a) => a.id === filters.value.agent) ?? null,
)

onMounted(() => {
  if (OLD_KEYS.some((key) => key in route.query)) router.replace({ query: queryWith({}) })
})

/* ---------- Loading ---------- */

/**
 * A search with no result here may match a passport in the Unfit list (they are left out
 * of this list), so we check and say so.
 */
const unfitMatches = ref(0)

async function checkUnfitMatches(q: string, id: number) {
  try {
    const unfit = await listPassports({ q, medical_status: 'unfit', per_page: 1 })
    if (id === requestId) unfitMatches.value = unfit.meta.total
  } catch {
    // Only a hint: ignore failures.
  }
}

const list = ref<Paginated<PassportEntry> | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

async function load() {
  const id = ++requestId
  const f = filters.value
  isLoading.value = true
  loadError.value = null
  loadCounts()
  try {
    const result = await listPassports({
      q: f.q || undefined,
      reference_id: f.reference_id ?? undefined,
      company_id: f.company_id ?? undefined,
      received_from: f.received_from || undefined,
      received_to: f.received_to || undefined,
      stage: STAGE,
      // Ready for Medical: every approved passport, or one agent's; Waiting for Agent: none.
      ...(f.tab === 'approved'
        ? f.agent
          ? { recruitment_agent_id: f.agent }
          : { agent_status: 'approved' as const }
        : { recruitment_agent_id: 'none' as const }),
      page: f.page,
      per_page: perPage.value,
    })
    if (id !== requestId) return
    const { current_page, last_page } = result.meta
    // The page no longer exists (e.g. after deleting its last entry): go to the last one.
    if (result.data.length === 0 && current_page > last_page && last_page >= 1) {
      router.replace({ query: queryWith({ ...f, page: last_page }) })
      return
    }
    list.value = result
    unfitMatches.value = 0
    if (result.data.length === 0 && f.q) checkUnfitMatches(f.q, id)
  } catch (error) {
    if (id !== requestId) return
    if (errorStatus(error) !== 401) {
      loadError.value = errorMessage(error, 'Could not load passport entries. Please try again.')
    }
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(
  () => route.query,
  () => {
    if (route.name === 'passports') load()
  },
  { immediate: true },
)

const pageLink = (page: number) => ({ query: queryWith({ page }) })

/* ---------- Medical slip ---------- */

/** data_entry, admin and super_admin (everyone who can open this page) may add a slip. */
const slipOpen = ref(false)
const slipPassport = ref<PassportEntry | null>(null)

function openSlip(entry: PassportEntry) {
  slipPassport.value = entry
  slipOpen.value = true
}

/** The passport moved on to Medical → Pending: it leaves this list. Refresh list and counts. */
function afterSlip() {
  load()
  workflow.refresh()
}

// Everything here is "Passport entered": "Add medical slip" once the recruitment agent is approved
// (older API versions send no agent_status: no check then).
// Not while an undo of the agent waits for the Operations Head.
const slipAction = (entry: PassportEntry) =>
  can('medical.slip') &&
  entry.medical_status === 'not_started' &&
  (!entry.agent_status || entry.agent_status === 'approved') &&
  !entry.agent_undo
    ? 'Add medical slip'
    : null

/* ---------- recruitment agent (data entry assigns, the Operations Head approves) ---------- */

const canAssignAgents = computed(() => Boolean(auth.user && can('agents.assign')))
// No single Assign agent here: data entry assigns (and corrects returned ones) in bulk,
// "Assign agent to many passports".

/* ---------- Undo the approved agent: data entry asks, the Operations Head approves ---------- */

/**
 * Ready for Medical: data entry ticks passports (one or many) and asks the Operations Head to
 * undo their agents with one reason (before the medical slip, no request waiting).
 */
const canUndoAgent = (entry: PassportEntry) =>
  can('agents.request_undo') &&
  filters.value.tab === 'approved' &&
  entry.agent_status === 'approved' &&
  entry.medical_status === 'not_started' &&
  !entry.agent_undo

const toast = useToast()
const bulkUndoEnabled = computed(
  () => can('agents.request_undo') && filters.value.tab === 'approved',
)
const undoSelected = ref(new Set<number>())
watch(
  () => JSON.stringify({ ...filters.value, page: undefined }),
  () => (undoSelected.value = new Set()),
)
const undoOpen = ref(false)
const undoBusy = ref(false)
const undoError = ref<string | null>(null)

function askUndo() {
  undoError.value = null
  undoOpen.value = true
}

async function confirmUndoAgent(reason: string) {
  if (undoBusy.value || !undoSelected.value.size) return
  undoBusy.value = true
  undoError.value = null
  try {
    const result = await bulkRequestAgentUndo([...undoSelected.value], reason)
    undoOpen.value = false
    if (result.updated.length)
      toast.success(
        `${result.updated.length} undo request(s) sent to the Operations Head. Once approved they go back to Waiting for Agent.`,
      )
    if (result.skipped.length)
      toast.error(result.skipped.map((s) => `${s.passport_number}: ${s.reason}`).join(' · '))
    // The skipped ones stay ticked, to look at.
    undoSelected.value = new Set(result.skipped.map((s) => s.id))
    load()
  } catch (error) {
    if (errorStatus(error) !== 401)
      undoError.value = errorMessage(error, 'Could not send the undo. Please try again.')
  } finally {
    undoBusy.value = false
  }
}

const bulkAgentOpen = ref(false)

const rowActionClass =
  'rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap hover:bg-primary-50 focus-visible:bg-primary-50'

/* ---------- Return (the operations head) ---------- */

const returnTarget = ref<PassportEntry | null>(null)
const returnOpen = ref(false)

function askReturn(entry: PassportEntry) {
  returnTarget.value = entry
  returnOpen.value = true
}

function afterReturn() {
  load()
  workflow.refresh()
}

/* Ticked passports, returned together (one receiver and date); another tab or search
   starts with nothing ticked. */
const bulkReturn = useBulkReturn(
  () => list.value?.data,
  () => JSON.stringify({ ...filters.value, page: undefined }),
)

function afterReturnMany(result: Parameters<typeof bulkReturn.done>[0]) {
  bulkReturn.done(result)
  afterReturn()
}

const TABS: { key: AgentTab; label: string }[] = [
  { key: 'none', label: 'Waiting for Agent' },
  { key: 'approved', label: 'Ready for Medical' },
]
const tabClass = (active: boolean) =>
  active
    ? 'bg-primary-900 text-white'
    : 'bg-white text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50'

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description show in the header bar; this heading is for screen readers. -->
    <h1 class="sr-only">Passport Entry List</h1>

    <section class="glass-card p-4 sm:p-6" aria-labelledby="passport-list-heading">
      <h2 id="passport-list-heading" class="sr-only">Passport entries</h2>

      <!-- Tabs (Waiting for Agent, Ready for Medical) on the left; Search filter, Assign agent
           to many and Add passport (last) on the right -->
      <div class="mb-5 flex flex-wrap items-center justify-between gap-3 xl:flex-nowrap">
        <div
          class="flex flex-wrap gap-2 xl:flex-nowrap [&>*]:whitespace-nowrap"
          role="tablist"
          aria-label="Recruitment agent"
        >
          <button
            v-for="t in TABS"
            :key="t.key"
            type="button"
            role="tab"
            class="rounded-full px-4 py-2 text-sm font-semibold"
            :class="tabClass(filters.tab === t.key)"
            :aria-selected="filters.tab === t.key"
            :data-tab="t.key"
            @click="setTab(t.key)"
          >
            {{ t.label }}
            <span v-if="counts" class="ml-1 tabular-nums" data-tab-count
              >({{ counts[t.key] }})</span
            >
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2 xl:flex-nowrap [&>*]:whitespace-nowrap">
          <button
            v-if="hasFilters"
            type="button"
            class="text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
            @click="clearFilters"
          >
            Clear searches
          </button>
          <button
            type="button"
            class="btn btn-primary text-sm"
            :aria-expanded="filtersOpen"
            aria-controls="passport-list-filters"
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
            v-if="canAssignAgents && filters.tab === 'none'"
            type="button"
            class="btn btn-primary text-sm"
            data-bulk-agent
            @click="bulkAgentOpen = true"
          >
            Assign processing agent
          </button>
          <RouterLink
            :to="{ name: 'agent-groups' }"
            class="btn btn-white text-sm"
            data-agent-groups
          >
            Medical groups
          </RouterLink>
          <RouterLink
            :to="{ name: 'passport-new' }"
            class="btn btn-accent btn-icon text-sm"
            data-add-passport
          >
            Add passport <ArrowIcon />
          </RouterLink>
        </div>
      </div>

      <!-- Ready for Medical: the agent cards (all agents, or one) -->
      <AgentFilterBar
        v-if="filters.tab === 'approved'"
        v-model="agentFilter"
        :counts="approvedCounts"
        compact
        class="mb-5"
      />

      <!-- Search and filters (shown with the Search filter button) -->
      <div
        v-show="filtersOpen"
        id="passport-list-filters"
        role="search"
        class="mb-5 space-y-4 rounded-xl bg-surface p-4"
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
              @input="debouncedSearch.run()"
            />
          </div>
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
          <SearchSelect
            :model-value="selectedCompany"
            :fetch="searchCompanies"
            label="Filter by company"
            placeholder="Search company…"
            none-label="All companies"
            clearable
            data-company-filter
            @update:model-value="onCompanySelected"
          />
        </div>

        <!-- Received date range -->
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label :for="receivedFromId" class="block text-sm font-medium text-slate-700">
              Received from
            </label>
            <input
              :id="receivedFromId"
              v-model="receivedFrom"
              type="date"
              :max="receivedTo || undefined"
              :class="inputClass"
              data-received-from
              @change="applySearches"
            />
          </div>
          <div>
            <label :for="receivedToId" class="block text-sm font-medium text-slate-700">
              Received to
            </label>
            <input
              :id="receivedToId"
              v-model="receivedTo"
              type="date"
              :min="receivedFrom || undefined"
              :class="inputClass"
              data-received-to
              @change="applySearches"
            />
          </div>
        </div>
      </div>

      <div class="border-t border-stroke pt-2" :aria-busy="isLoading">
        <!-- Error -->
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center">
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>

        <!-- First load: skeleton -->
        <div v-else-if="!list" class="animate-pulse space-y-3 py-4" aria-label="Loading passports">
          <div v-for="n in 6" :key="n" class="flex gap-4">
            <div class="h-4 w-1/4 rounded bg-slate-200" />
            <div class="h-4 w-1/6 rounded bg-slate-200" />
            <div class="h-4 w-1/5 rounded bg-slate-200" />
            <div class="hidden h-4 w-1/5 rounded bg-slate-200 md:block" />
            <div class="hidden h-4 w-1/12 rounded bg-slate-200 md:block" />
          </div>
          <span class="sr-only">Loading passport entries…</span>
        </div>

        <!-- Empty -->
        <div v-else-if="list.data.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{
              hasFilters
                ? 'No passports match these searches.'
                : filters.tab === 'none'
                  ? 'Every passport here has an approved agent.'
                  : currentAgent
                    ? `No passports of ${currentAgent.name} are waiting for a medical slip.`
                    : 'No passport has an approved recruitment agent yet.'
            }}
          </p>
          <p class="mt-1 text-sm text-muted">
            {{
              hasFilters
                ? 'Check the name or passport number, reference, company and received date searches, or clear them.'
                : filters.tab === 'none'
                  ? 'New passports appear here until the Operations Head approves their recruitment agent.'
                  : 'Passports appear here once their agent is approved, until their medical slip is added.'
            }}
          </p>
          <p
            v-if="unfitMatches > 0"
            class="mx-auto mt-3 max-w-md rounded-lg bg-accent-50 px-3 py-2 text-sm text-accent-900"
            data-unfit-hint
          >
            Not found here. Check
            <RouterLink
              :to="{ name: 'medical', query: { tab: 'unfit', q: filters.q } }"
              class="font-semibold underline underline-offset-2"
              >Medical → Unfit</RouterLink
            >.
          </p>
          <button
            v-if="hasFilters"
            type="button"
            class="btn btn-white mt-5 text-sm"
            @click="clearFilters"
          >
            Clear searches
          </button>
          <RouterLink v-else :to="{ name: 'passport-new' }" class="btn btn-accent mt-5 text-sm">
            Add passport
          </RouterLink>
        </div>

        <div v-else :class="{ 'opacity-60 transition-opacity': isLoading }">
          <div v-if="bulkUndoEnabled" class="mb-3">
            <SelectionActionBar
              v-if="undoSelected.size > 0"
              :count="undoSelected.size"
              label="Undo agent (send for approval)"
              danger
              data-bulk-undo
              @run="askUndo"
              @clear="undoSelected = new Set()"
            />
            <p v-else class="text-xs text-muted" data-bulk-undo-hint>
              Tick passports to ask the Operations Head to undo their agents together.
            </p>
          </div>
          <div v-if="bulkReturn.enabled.value" class="mb-3">
            <SelectionActionBar
              v-if="bulkReturn.selected.value.size > 0"
              :count="bulkReturn.selected.value.size"
              label="Return to owner"
              danger
              data-bulk-return
              @run="bulkReturn.ask"
              @clear="bulkReturn.selected.value = new Set()"
            />
            <p v-else class="text-xs text-muted" data-bulk-hint>
              Tick passports to return them to their owners together.
            </p>
          </div>
          <PassportTable
            :entries="list.data"
            :current-user-id="auth.user?.id ?? null"
            :columns="
              filters.tab === 'none'
                ? ['reference', 'company', 'received', 'recruitment_agent', 'entered_by']
                : ['reference', 'company', 'received', 'entered_by']
            "
            show-entry-no
            wide-passport
            :selected="
              bulkReturn.enabled.value
                ? bulkReturn.selected.value
                : bulkUndoEnabled
                  ? undoSelected
                  : null
            "
            :selectable="bulkReturn.enabled.value ? bulkReturn.selectable : canUndoAgent"
            @update:selected="
              bulkReturn.enabled.value
                ? (bulkReturn.selected.value = $event)
                : (undoSelected = $event)
            "
            @return="askReturn"
          >
            <template #extra-actions="{ entry }">
              <span
                v-if="entry.agent_undo"
                class="rounded-md bg-amber-100 px-2 py-1.5 text-xs font-semibold whitespace-nowrap text-amber-900"
                :title="entry.agent_undo.reason ?? undefined"
                :data-agent-undo-pending="entry.id"
              >
                Undo requested
              </span>
              <button
                v-if="slipAction(entry)"
                type="button"
                :class="[
                  rowActionClass,
                  entry.medical_status === 'not_started'
                    ? 'bg-accent-100 text-primary-900 hover:bg-accent-200'
                    : 'text-primary-700',
                ]"
                :data-slip-action="entry.id"
                @click="openSlip(entry)"
              >
                {{ slipAction(entry)
                }}<span class="sr-only"> for passport {{ entry.passport_number }}</span>
              </button>
            </template>
          </PassportTable>

          <nav
            aria-label="Pagination"
            class="mt-4 flex flex-col items-center justify-between gap-3 border-t border-stroke pt-4 sm:flex-row"
          >
            <div class="flex flex-wrap items-center justify-center gap-4">
              <p class="text-sm text-muted">
                Showing {{ list.meta.from ?? 0 }}–{{ list.meta.to ?? 0 }} of {{ list.meta.total }}
              </p>
              <PerPageSelect />
            </div>
            <div class="flex items-center gap-2">
              <RouterLink
                v-if="list.meta.current_page > 1"
                :to="pageLink(list.meta.current_page - 1)"
                class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
              >
                Previous
              </RouterLink>
              <span class="px-2 text-sm text-muted" aria-current="page">
                Page {{ list.meta.current_page }} of {{ list.meta.last_page }}
              </span>
              <RouterLink
                v-if="list.meta.current_page < list.meta.last_page"
                :to="pageLink(list.meta.current_page + 1)"
                class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
              >
                Next
              </RouterLink>
            </div>
          </nav>
        </div>
      </div>
    </section>

    <MedicalSlipModal
      v-model:open="slipOpen"
      :passport="slipPassport"
      success-message="Moved to Medical Pending"
      @saved="afterSlip"
    />

    <ReturnReasonDialog
      v-model:open="undoOpen"
      title="Undo recruitment agent"
      :busy="undoBusy"
      :error="undoError"
      placeholder="e.g. Wrong agent picked"
      missing-text="Write why the agent should be undone."
      confirm-label="Send for approval"
      busy-label="Sending…"
      @confirm="confirmUndoAgent"
    >
      <p class="text-sm" data-undo-many>
        <strong>{{ undoSelected.size }}</strong> passport(s), one reason for all. The Operations
        Head approves the undo; the passports then go back to Waiting for Agent.
      </p>
    </ReturnReasonDialog>

    <BulkAssignAgentDialog v-model:open="bulkAgentOpen" @saved="load" />

    <ReturnPassportDialog
      v-model:open="returnOpen"
      :passport="returnTarget"
      @returned="afterReturn"
    />
    <ReturnPassportDialog
      v-model:open="bulkReturn.open.value"
      :passports="bulkReturn.passports.value"
      @bulk-returned="afterReturnMany"
    />
  </div>
</template>
