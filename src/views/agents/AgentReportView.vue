<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchAgentReport, fetchAgentReportPassports } from '@/api/agents'
import AgentPassportsPanel from '@/components/agents/AgentPassportsPanel.vue'
import ListPager from '@/components/accounts/ListPager.vue'
import { perPage } from '@/composables/usePerPage'
import { BUCKET_LABELS } from '@/lib/agents'
import { errorMessage, errorStatus } from '@/lib/errors'
import { usePageHeading } from '@/composables/usePageHeading'
import type { AgentBucket, AgentReport, AgentReportPassport, AgentSummary } from '@/types/agents'

/**
 * Agent report (the Operations Head and the Accounts Head): per recruitment agent, the passports
 * it has now and where they are, step by step from entry to flight. A "No agent" row
 * shows the passports without one. Clicking a row or number lists its passports
 * (?agent=<id>|none&bucket=<bucket>). No money here.
 */
const HEADING = {
  title: 'Processing Agent Report',
  subtitle: 'Passports per agent at every step, entry to flight. Click a number to see them.',
}
usePageHeading(() => HEADING)

/** The three totals over the table: label, colours and icon (24×24, stroked). */
const TOTAL_CARDS = [
  {
    key: 'current',
    label: 'Passports with a processing agent',
    tone: 'border-sky-200 border-l-sky-600 text-sky-900',
    chip: 'bg-sky-50 text-sky-700 ring-sky-200',
    icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
  },
  {
    key: 'done',
    label: 'Passports with flight done',
    tone: 'border-green-200 border-l-green-600 text-green-900',
    chip: 'bg-green-50 text-green-700 ring-green-200',
    icon: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  },
  {
    key: 'none',
    label: 'Passports without a processing agent',
    tone: 'border-amber-200 border-l-amber-500 text-amber-900',
    chip: 'bg-amber-50 text-amber-700 ring-amber-200',
    icon: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  },
] as const

const route = useRoute()
const router = useRouter()

const report = shallowRef<AgentReport | null>(null)
const loadError = ref<string | null>(null)

async function load() {
  loadError.value = null
  try {
    report.value = await fetchAgentReport()
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the agent report.')
  }
}
load()

const BUCKETS: AgentBucket[] = [
  'not_started',
  'medical_pending',
  'fit',
  'unfit',
  'calling',
  'visa',
  'bmet',
  'flight',
  'completed',
  'returned',
]

const totals = computed(() => {
  const r = report.value
  if (!r) return null
  return {
    current: r.agents.reduce((n, a) => n + a.current, 0),
    done: r.agents.reduce((n, a) => n + a.buckets.completed, 0),
    none: r.no_agent.current,
  }
})

/* ---------- One agent's passports ---------- */

const selectedAgent = computed<number | 'none' | null>(() => {
  const value = route.query.agent
  if (value === 'none') return 'none'
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : null
})
const selectedBucket = computed<AgentBucket | null>(() => {
  const value = route.query.bucket
  return typeof value === 'string' && (BUCKETS as string[]).includes(value)
    ? (value as AgentBucket)
    : null
})

const passports = shallowRef<AgentReportPassport[] | null>(null)
const passportAgent = ref<AgentSummary | null>(null)
const passportsError = ref<string | null>(null)

watch(
  selectedAgent,
  async (agent) => {
    passports.value = null
    passportAgent.value = null
    passportsError.value = null
    if (agent === null) return
    try {
      const result = await fetchAgentReportPassports(agent)
      if (selectedAgent.value !== agent) return
      passports.value = result.data
      passportAgent.value = result.agent
    } catch (error) {
      if (errorStatus(error) !== 401)
        passportsError.value = errorMessage(error, 'Could not load the passports.')
    }
  },
  { immediate: true },
)

/** The agents page in the address (agents_page), kept while passports open and close. */
const agentsPageQuery = () =>
  agentsMeta.value.current_page > 1 ? { agents_page: String(agentsMeta.value.current_page) } : {}

function show(agent: number | 'none', bucket: AgentBucket | null = null) {
  router.replace({
    query: { ...agentsPageQuery(), agent: String(agent), ...(bucket ? { bucket } : {}) },
  })
}

function hidePassports() {
  router.replace({ query: agentsPageQuery() })
}

/* ---------- Agents, a page at a time (all are loaded; rows per page as on every list) ---------- */

const agentsMeta = computed(() => {
  const total = report.value?.agents.length ?? 0
  const last_page = Math.max(1, Math.ceil(total / perPage.value))
  const asked = Number(route.query.agents_page)
  const current_page = Number.isInteger(asked) && asked > 1 ? Math.min(asked, last_page) : 1
  return { current_page, last_page, per_page: perPage.value, total }
})

/** The Totals row: every agent (all pages) plus No agent, per column. */
const tableTotals = computed(() => {
  const r = report.value
  if (!r) return null
  const rows = [...r.agents, r.no_agent]
  return {
    current: rows.reduce((sum, row) => sum + row.current, 0),
    buckets: Object.fromEntries(
      BUCKETS.map((b) => [b, rows.reduce((sum, row) => sum + (row.buckets[b] ?? 0), 0)]),
    ) as Record<AgentBucket, number>,
  }
})

const pageAgents = computed(() => {
  const start = (agentsMeta.value.current_page - 1) * agentsMeta.value.per_page
  return (report.value?.agents ?? []).slice(start, start + agentsMeta.value.per_page)
})

/** Another agents page closes the open passports (that agent may not be on it). */
const agentsPageLink = (page: number) => ({
  query: page > 1 ? { agents_page: String(page) } : {},
})

/** A click anywhere outside the open passports (and outside the counts) hides them. */
function onDocumentClick(event: MouseEvent) {
  if (selectedAgent.value === null) return
  const target = event.target as Element | null
  if (
    !target?.isConnected ||
    target.closest('[data-agent-passports], [data-report-open], [data-agents-pager]')
  )
    return
  hidePassports()
}
onMounted(() => document.addEventListener('click', onDocumentClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick))

const cellLink =
  'rounded px-1 font-semibold text-primary-700 tabular-nums hover:bg-primary-50 hover:underline'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <div v-if="loadError" role="alert" class="glass-card space-y-4 p-6 text-center">
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!report" class="text-muted">Loading the report…</p>

    <template v-else>
      <div v-if="totals" class="grid gap-4 sm:grid-cols-3" data-totals>
        <div
          v-for="card in TOTAL_CARDS"
          :key="card.key"
          class="flex items-center gap-4 rounded-xl border border-l-4 bg-white px-5 py-4 shadow-md"
          :class="card.tone"
          :data-total="card.key"
        >
          <span
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1"
            :class="card.chip"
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
              <path :d="card.icon" />
            </svg>
          </span>
          <div class="min-w-0">
            <p class="text-sm font-semibold opacity-80">{{ card.label }}</p>
            <p class="mt-0.5 text-2xl font-bold tabular-nums">{{ totals[card.key] }}</p>
          </div>
        </div>
      </div>

      <section class="glass-card mt-6 p-4 sm:p-6" aria-label="Agents">
        <!-- Scrolls inside, so the column headers and the No agent row stay in view -->
        <div class="max-h-[70vh] overflow-auto" data-table-scroll>
          <table class="pin-first-col w-full text-left text-sm" data-agent-table>
            <thead
              class="sticky top-0 z-10 bg-white text-xs tracking-wider text-muted uppercase shadow-[inset_0_-1px_0_var(--color-stroke,#e2e8f0)]"
            >
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Agent</th>
                <th scope="col" class="py-3 pr-4 font-semibold">RL No.</th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">Now</th>
                <th
                  v-for="b in BUCKETS"
                  :key="b"
                  scope="col"
                  class="py-3 pr-4 text-right font-semibold whitespace-nowrap"
                >
                  {{ BUCKET_LABELS[b] }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <template v-for="a in pageAgents" :key="a.id">
                <tr
                  :class="{ 'bg-primary-50/60': selectedAgent === a.id }"
                  :data-report-agent="a.id"
                >
                  <th scope="row" class="min-w-48 py-3 pr-4 text-left align-middle">
                    <button
                      type="button"
                      class="block text-left font-semibold text-primary-900 hover:underline"
                      data-report-open
                      @click="show(a.id)"
                    >
                      {{ a.name }}
                    </button>
                    <span class="block text-xs font-normal text-muted">
                      {{ a.code }}<template v-if="!a.is_active"> · inactive</template>
                    </span>
                    <span v-if="a.waiting_decision" class="block text-xs text-amber-800">
                      {{ a.waiting_decision }} change(s) waiting for the Accounts Head
                    </span>
                  </th>
                  <td class="py-3 pr-4 font-mono">{{ a.rl_number }}</td>
                  <td class="py-3 pr-4 text-right">
                    <button type="button" :class="cellLink" data-report-open @click="show(a.id)">
                      {{ a.current }}
                    </button>
                  </td>
                  <td v-for="b in BUCKETS" :key="b" class="py-3 pr-4 text-right">
                    <button
                      v-if="a.buckets[b]"
                      type="button"
                      :class="cellLink"
                      data-report-open
                      @click="show(a.id, b)"
                    >
                      {{ a.buckets[b] }}
                    </button>
                    <span v-else class="text-muted tabular-nums">0</span>
                  </td>
                </tr>
                <tr v-if="selectedAgent === a.id" data-passports-row>
                  <td :colspan="3 + BUCKETS.length" class="pb-4">
                    <AgentPassportsPanel
                      :agent="a.id"
                      :bucket="selectedBucket"
                      :agent-name="passportAgent?.name ?? null"
                      :passports="passports"
                      :error="passportsError"
                      @close="hidePassports"
                      @show-all-stages="show(a.id)"
                    />
                  </td>
                </tr>
              </template>
              <tr
                class="border-t-2 border-stroke"
                :class="{ 'bg-primary-50/60': selectedAgent === 'none' }"
                data-report-none
              >
                <th scope="row" class="min-w-48 py-3 pr-4 text-left align-middle">
                  <button
                    type="button"
                    class="block text-left font-semibold text-slate-700 hover:underline"
                    data-report-open
                    @click="show('none')"
                  >
                    No agent
                  </button>
                </th>
                <td class="py-3 pr-4">—</td>
                <td class="py-3 pr-4 text-right">
                  <button type="button" :class="cellLink" data-report-open @click="show('none')">
                    {{ report.no_agent.current }}
                  </button>
                </td>
                <td v-for="b in BUCKETS" :key="b" class="py-3 pr-4 text-right">
                  <button
                    v-if="report.no_agent.buckets[b]"
                    type="button"
                    :class="cellLink"
                    data-report-open
                    @click="show('none', b)"
                  >
                    {{ report.no_agent.buckets[b] }}
                  </button>
                  <span v-else class="text-muted tabular-nums">0</span>
                </td>
              </tr>
              <tr v-if="selectedAgent === 'none'" data-passports-row>
                <td :colspan="3 + BUCKETS.length" class="pb-4">
                  <AgentPassportsPanel
                    :agent="'none'"
                    :bucket="selectedBucket"
                    :agent-name="passportAgent?.name ?? null"
                    :passports="passports"
                    :error="passportsError"
                    @close="hidePassports"
                    @show-all-stages="show('none')"
                  />
                </td>
              </tr>
            </tbody>
            <tfoot
              v-if="tableTotals"
              class="sticky bottom-0 z-10 bg-primary-50 shadow-[inset_0_2px_0_var(--color-primary-200,#bfdbfe)]"
            >
              <tr class="font-semibold" data-agent-totals>
                <th scope="row" class="py-3 pr-4 text-left text-ink">
                  Totals
                  <span class="block text-xs font-normal text-muted">
                    All {{ report.agents.length }}
                    {{ report.agents.length === 1 ? 'agent' : 'agents' }} + No agent
                  </span>
                </th>
                <td class="py-3 pr-4" />
                <td class="py-3 pr-4 text-right tabular-nums" data-total="current">
                  {{ tableTotals.current }}
                </td>
                <td
                  v-for="b in BUCKETS"
                  :key="b"
                  class="py-3 pr-4 text-right tabular-nums"
                  :class="{ 'text-muted': !tableTotals.buckets[b] }"
                  :data-total="b"
                >
                  {{ tableTotals.buckets[b] }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p v-if="report.agents.length === 0" class="py-6 text-center text-muted">
          No processing agents yet.
        </p>
        <ListPager
          v-else
          :meta="agentsMeta"
          :page-link="agentsPageLink"
          noun="agents"
          data-agents-pager
        />
      </section>
    </template>
  </div>
</template>
