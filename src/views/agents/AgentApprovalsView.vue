<script setup lang="ts">
import { can } from '@/lib/permissions'
import { computed, ref, shallowRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import PerPageSelect from '@/components/PerPageSelect.vue'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import {
  approveAgentAssignment,
  approveReference,
  bulkApproveAgentAssignments,
  bulkApproveAgentUndo,
  downloadAgentApprovalsCsv,
  listAgentApprovals,
  listAgentUndoRequests,
  listApprovalAgentCounts,
  type ApprovalAgentCount,
  listPendingReferences,
  type PendingReference,
  rejectAgentUndo,
  returnAgentAssignment,
} from '@/api/agents'
import { useAgentBadges } from '@/composables/useAgentBadges'
import { usePerPage } from '@/composables/usePerPage'
import { useToast } from '@/composables/useToast'
import { BUCKET_LABELS } from '@/lib/agents'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { Paginated } from '@/types/auth'
import type { AgentAssignment, AssignmentStatus } from '@/types/agents'

/**
 * Agent Approvals (the Operations Head): recruitment agent assignments and changes sent by data
 * entry. Approve one, several, or return one for correction with a reason. Nobody approves
 * an assignment they made. The Approved and Returned tabs show what was decided.
 *
 * Undo agent request: data entry asked to undo an approved agent (with the reason). Tick them and
 * Approve ticked (the passports go back to Waiting for Agent), or reject one with a reason (the
 * agent stays). Nobody approves an undo they asked for.
 */
const toast = useToast()
const badges = useAgentBadges()

/** The assignment tabs, and the undo requests. */
type Tab = Exclude<AssignmentStatus, 'removed'> | 'undo'

const TABS: { key: Tab; label: string }[] = [
  { key: 'pending', label: 'Waiting agent for approval' },
  { key: 'undo', label: 'Undo agent request' },
  { key: 'approved', label: 'Approved agent' },
  { key: 'returned', label: 'Returned' },
]
const route = useRoute()
const router = useRouter()

/** The open tab and page live in the address (?tab=approved&page=2). */
const tab = computed<Tab>(() => {
  const value = route.query.tab
  return TABS.some((t) => t.key === value) ? (value as Tab) : 'pending'
})
const page = computed(() => {
  const n = Number(route.query.page)
  return Number.isInteger(n) && n > 1 ? n : 1
})

function setTab(key: Tab) {
  router.replace({ query: key === 'pending' ? {} : { tab: key } })
}

/* ---------- Reference-wise (Waiting for approval) ---------- */

/** ?reference=<id>: only that reference's passports (Waiting for approval tab). */
const referenceId = computed(() => {
  const n = Number(route.query.reference)
  return tab.value === 'pending' && Number.isInteger(n) && n > 0 ? n : null
})
const references = shallowRef<PendingReference[]>([])

/* ---------- Agent-wise (Approved agent) ---------- */

/** ?agent=<id>: only that agent's approved passports (Approved agent tab). */
const agentId = computed(() => {
  const n = Number(route.query.agent)
  return tab.value === 'approved' && Number.isInteger(n) && n > 0 ? n : null
})
const agentCounts = shallowRef<ApprovalAgentCount[]>([])
const agentTotal = computed(() => agentCounts.value.reduce((sum, a) => sum + a.count, 0))

async function loadAgentCounts() {
  try {
    agentCounts.value = await listApprovalAgentCounts('approved')
  } catch {
    agentCounts.value = []
  }
}

function setAgent(id: number | null) {
  router.replace({ query: id ? { tab: 'approved', agent: String(id) } : { tab: 'approved' } })
}

async function loadReferences() {
  try {
    references.value = await listPendingReferences()
  } catch {
    references.value = []
  }
}

const currentReference = computed(
  () => references.value.find((r) => r.id === referenceId.value) ?? null,
)

function setReference(value: string) {
  const n = Number(value)
  router.replace({ query: Number.isInteger(n) && n > 0 ? { reference: String(n) } : {} })
}

const approveReferenceBusy = ref(false)

async function approveAllOfReference() {
  const ref_ = currentReference.value
  if (!ref_?.id || approveReferenceBusy.value) return
  approveReferenceBusy.value = true
  try {
    const result = await approveReference(ref_.id)
    toast.success(
      `${ref_.name}: ${result.updated.length} approved${result.skipped.length ? `, ${result.skipped.length} skipped` : ''}.`,
    )
    if (result.skipped.length)
      toast.error(result.skipped.map((s) => `${s.passport_number}: ${s.reason}`).join(' · '))
    router.replace({ query: {} })
    load()
  } catch (error) {
    toast.error(errorMessage(error, 'Could not approve. Please try again.'))
  } finally {
    approveReferenceBusy.value = false
  }
}

const pageLink = (n: number) => ({
  query: { ...route.query, page: n > 1 ? String(n) : undefined },
})

const list = shallowRef<Paginated<AgentAssignment> | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
const selected = ref<Set<number>>(new Set())

async function load() {
  isLoading.value = true
  loadError.value = null
  try {
    const current = tab.value
    list.value =
      current === 'undo'
        ? await listAgentUndoRequests({ page: page.value, per_page: perPage.value })
        : await listAgentApprovals({
            status: current,
            reference_id: referenceId.value ?? undefined,
            agent_id: agentId.value ?? undefined,
            page: page.value,
            per_page: perPage.value,
          })
    if (tab.value === 'pending') loadReferences()
    if (tab.value === 'approved') loadAgentCounts()
    selected.value = new Set()
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the agent approvals.')
  } finally {
    isLoading.value = false
  }
  badges.refresh()
}
const perPage = usePerPage(() => load())
watch([tab, page, referenceId, agentId], load, { immediate: true })

/** The rows that can be ticked: approvable assignments, or undo requests one may decide. */
const approvable = computed(
  () =>
    list.value?.data.filter((row) =>
      tab.value === 'undo' ? row.can.decide_undo === true : row.can.approve,
    ) ?? [],
)
/** Tick boxes and Approve ticked: Waiting for approval and Undo requests. */
const tickable = computed(() => tab.value === 'pending' || tab.value === 'undo')
const allSelected = computed(
  () => approvable.value.length > 0 && approvable.value.every((row) => selected.value.has(row.id)),
)

function toggle(id: number) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(approvable.value.map((r) => r.id))
}

const busyId = ref<number | null>(null)
const bulkBusy = ref(false)

async function approve(row: AgentAssignment) {
  busyId.value = row.id
  try {
    await approveAgentAssignment(row.id)
    toast.success(`${row.passport?.passport_number}: ${row.agent?.name} approved.`)
    load()
  } catch (error) {
    toast.error(errorMessage(error, 'Could not approve. Please try again.'))
  } finally {
    busyId.value = null
  }
}

async function approveSelected() {
  if (!selected.value.size) return
  bulkBusy.value = true
  try {
    const ids = [...selected.value]
    const result =
      tab.value === 'undo'
        ? await bulkApproveAgentUndo(ids)
        : await bulkApproveAgentAssignments(ids)
    toast.success(
      tab.value === 'undo'
        ? `${result.updated.length} undo(s) approved: back to Waiting for Agent${result.skipped.length ? `, ${result.skipped.length} skipped` : ''}.`
        : `${result.updated.length} approved${result.skipped.length ? `, ${result.skipped.length} skipped` : ''}.`,
    )
    if (result.skipped.length)
      toast.error(result.skipped.map((s) => `${s.passport_number}: ${s.reason}`).join(' · '))
    load()
  } catch (error) {
    toast.error(errorMessage(error, 'Could not approve. Please try again.'))
  } finally {
    bulkBusy.value = false
  }
}

/* ---------- Undo requests ---------- */

/** The reason dialog: return an assignment for correction, or reject an undo request. */
const returnMode = ref<'return' | 'reject-undo'>('return')

function askRejectUndo(row: AgentAssignment) {
  returnMode.value = 'reject-undo'
  returnTarget.value = row
  returnError.value = null
  returnOpen.value = true
}

const returnTarget = ref<AgentAssignment | null>(null)
const returnOpen = ref(false)
const returnBusy = ref(false)
const returnError = ref<string | null>(null)

function askReturn(row: AgentAssignment) {
  returnMode.value = 'return'
  returnTarget.value = row
  returnError.value = null
  returnOpen.value = true
}

async function confirmReturn(reason: string) {
  const row = returnTarget.value
  if (!row) return
  returnBusy.value = true
  returnError.value = null
  try {
    if (returnMode.value === 'reject-undo') {
      await rejectAgentUndo(row.id, reason)
      toast.success(`${row.passport?.passport_number}: undo rejected. The agent stays.`)
    } else {
      await returnAgentAssignment(row.id, reason)
      toast.success(`${row.passport?.passport_number}: returned to data entry for correction.`)
    }
    returnOpen.value = false
    load()
  } catch (error) {
    if (errorStatus(error) !== 401)
      returnError.value = errorMessage(error, 'Could not save. Please try again.')
  } finally {
    returnBusy.value = false
  }
}

/* ---------- Export the tab as CSV ---------- */

const isExporting = ref(false)

async function exportCsv() {
  if (isExporting.value || tab.value === 'undo') return
  isExporting.value = true
  try {
    const fileName = await downloadAgentApprovalsCsv(
      tab.value,
      referenceId.value ?? undefined,
      agentId.value ?? undefined,
    )
    toast.success(`Downloaded ${fileName}.`)
  } catch (error) {
    toast.error(errorMessage(error, 'Could not export. Please try again.'))
  } finally {
    isExporting.value = false
  }
}

const tabClass = (active: boolean) =>
  active
    ? 'bg-primary-900 text-white'
    : 'bg-white text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50'
const agentChip = (active: boolean) =>
  active
    ? 'bg-primary-900 text-white'
    : 'bg-white text-primary-900 ring-1 ring-slate-300 hover:bg-primary-50'
const actionClass =
  'rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap hover:bg-primary-50 disabled:opacity-50'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <h1 class="text-2xl font-bold text-primary-900 sm:text-3xl">Recruitment Agent Approvals</h1>
    <p class="mt-1 text-sm text-muted">
      Recruitment agents assigned by data entry. A passport needs its agent approved before the
      medical slip.
    </p>

    <section class="glass-card mt-6 p-4 sm:p-6" aria-label="Agent approvals">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-2" role="tablist">
          <button
            v-for="t in TABS"
            :key="t.key"
            type="button"
            role="tab"
            class="rounded-full px-4 py-2 text-sm font-semibold"
            :class="tabClass(tab === t.key)"
            :aria-selected="tab === t.key"
            :data-tab="t.key"
            @click="setTab(t.key)"
          >
            {{ t.label }}
            <span v-if="t.key === 'pending' && badges.approvals.value" class="ml-1 tabular-nums"
              >({{ badges.approvals.value }})</span
            >
            <span v-if="t.key === 'undo' && badges.undoRequests.value" class="ml-1 tabular-nums"
              >({{ badges.undoRequests.value }})</span
            >
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="tab !== 'undo' && can('reports.export')"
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
          <button
            v-if="tickable && approvable.length"
            type="button"
            class="btn btn-primary text-sm"
            :disabled="!selected.size || bulkBusy"
            data-bulk-approve
            @click="approveSelected"
          >
            {{ bulkBusy ? 'Approving…' : `Approve ticked (${selected.size})` }}
          </button>
        </div>
      </div>

      <!-- Approved agent: agent-wise, one agent at a time -->
      <div
        v-if="tab === 'approved' && agentCounts.length"
        class="mt-4 flex flex-wrap gap-2 rounded-xl bg-surface p-3"
        role="group"
        aria-label="Recruitment agent"
        data-approved-agents
      >
        <button
          type="button"
          class="rounded-lg px-3 py-2 text-left text-sm"
          :class="agentChip(agentId === null)"
          :aria-pressed="agentId === null"
          data-agent="all"
          @click="setAgent(null)"
        >
          <span class="font-semibold">All agents</span>
          <span class="ml-1 tabular-nums">({{ agentTotal }})</span>
        </button>
        <button
          v-for="a in agentCounts"
          :key="a.id"
          type="button"
          class="rounded-lg px-3 py-2 text-left text-sm"
          :class="agentChip(agentId === a.id)"
          :aria-pressed="agentId === a.id"
          :data-agent="a.id"
          @click="setAgent(a.id)"
        >
          <span class="font-semibold">{{ a.name }}</span>
          <span v-if="a.is_own" class="ml-1 text-xs font-semibold">(Own)</span>
          <span class="ml-1 tabular-nums">({{ a.count }})</span>
          <span class="block text-xs" :class="agentId === a.id ? 'text-white/80' : 'text-muted'"
            >{{ a.code }} · RL {{ a.rl_number }}</span
          >
        </button>
      </div>

      <!-- Waiting for approval: one reference at a time, and approve all of it -->
      <div
        v-if="tab === 'pending' && references.length"
        class="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-surface p-3"
        data-reference-filter
      >
        <div class="w-full sm:w-80">
          <label for="approvals-reference" class="block text-sm font-medium text-slate-700"
            >Reference</label
          >
          <select
            id="approvals-reference"
            class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
            :value="referenceId ?? ''"
            @change="setReference(($event.target as HTMLSelectElement).value)"
          >
            <option value="">All references ({{ badges.approvals.value }})</option>
            <option
              v-for="r in references"
              :key="r.id ?? 'none'"
              :value="r.id ?? ''"
              :disabled="r.id === null"
            >
              {{ r.name }} ({{ r.pending }})
            </option>
          </select>
        </div>
        <button
          v-if="currentReference"
          type="button"
          class="btn btn-primary text-sm"
          :disabled="approveReferenceBusy"
          data-approve-reference
          @click="approveAllOfReference"
        >
          {{
            approveReferenceBusy
              ? 'Approving…'
              : `Approve all of ${currentReference.name} (${currentReference.pending})`
          }}
        </button>
      </div>

      <div class="mt-6 border-t border-stroke pt-2" :aria-busy="isLoading">
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center">
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>
        <p v-else-if="!list" class="py-8 text-center text-muted">Loading…</p>
        <p
          v-else-if="list.data.length === 0"
          class="py-12 text-center font-semibold text-ink"
          data-empty
        >
          {{
            tab === 'pending'
              ? 'No agent is waiting for approval.'
              : tab === 'undo'
                ? 'No undo agent request is waiting.'
                : 'Nothing here yet.'
          }}
        </p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th v-if="tickable" scope="col" class="w-10 py-3 pr-2">
                  <input
                    type="checkbox"
                    :checked="allSelected"
                    aria-label="Tick all"
                    @change="toggleAll"
                  />
                </th>
                <th scope="col" class="py-3 pr-4 font-semibold">Passport</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Agent</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Date</th>
                <th scope="col" class="py-3 pr-4 font-semibold">
                  {{ tab === 'undo' ? 'Undo reason' : 'Remark / reason' }}
                </th>
                <th scope="col" class="py-3 pr-4 font-semibold">
                  {{ tab === 'undo' ? 'Asked by' : 'Assigned by' }}
                </th>
                <th scope="col" class="py-3 pr-4 font-semibold">Stage</th>
                <th scope="col" class="py-3 font-semibold">
                  {{
                    tab === 'pending' || tab === 'undo'
                      ? ''
                      : tab === 'approved'
                        ? 'Approved by'
                        : 'Returned'
                  }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr
                v-for="row in list.data"
                :key="row.id"
                class="align-top"
                :data-assignment="row.id"
              >
                <td v-if="tickable" class="py-3 pr-2">
                  <input
                    v-if="tab === 'undo' ? row.can.decide_undo : row.can.approve"
                    type="checkbox"
                    :checked="selected.has(row.id)"
                    :aria-label="`Tick ${row.passport?.passport_number}`"
                    @change="toggle(row.id)"
                  />
                </td>
                <td class="py-3 pr-4">
                  <RouterLink
                    v-if="row.passport"
                    :to="{ name: 'passport-detail', params: { id: row.passport.id } }"
                    class="font-semibold text-primary-900 hover:underline"
                    >{{ row.passport.passport_name }}</RouterLink
                  >
                  <span class="block font-mono text-xs text-slate-600">{{
                    row.passport?.passport_number
                  }}</span>
                </td>
                <td class="py-3 pr-4">
                  <span class="font-medium text-ink">{{ row.agent?.name }}</span>
                  <span class="block text-xs text-muted"
                    >{{ row.agent?.code }} · RL {{ row.agent?.rl_number }}</span
                  >
                  <span v-if="row.current_agent" class="mt-1 block text-xs text-amber-800">
                    Change from {{ row.current_agent.name }}
                  </span>
                </td>
                <td class="py-3 pr-4 whitespace-nowrap">{{ toDisplayDate(row.assigned_date) }}</td>
                <td class="py-3 pr-4 break-words">
                  {{ (tab === 'undo' ? row.undo_reason : row.remark) || '—' }}
                </td>
                <td class="py-3 pr-4">
                  {{
                    (tab === 'undo' ? row.undo_requested_by?.name : row.assigned_by?.name) ?? '—'
                  }}
                </td>
                <td class="py-3 pr-4 whitespace-nowrap">
                  {{ row.passport ? BUCKET_LABELS[row.passport.bucket] : '—' }}
                </td>
                <td class="py-3">
                  <div v-if="tab === 'pending'" class="flex flex-wrap justify-end gap-1">
                    <template v-if="row.can.approve">
                      <button
                        type="button"
                        :class="[actionClass, 'text-green-800']"
                        :disabled="busyId === row.id"
                        data-approve
                        @click="approve(row)"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        :class="[actionClass, 'text-red-700 hover:bg-red-50']"
                        data-return
                        @click="askReturn(row)"
                      >
                        Return for correction
                      </button>
                    </template>
                    <span v-else class="text-xs text-muted">You made this one</span>
                  </div>
                  <div v-else-if="tab === 'undo'" class="flex flex-wrap justify-end gap-1">
                    <template v-if="row.can.decide_undo">
                      <button
                        type="button"
                        :class="[actionClass, 'text-red-700 hover:bg-red-50']"
                        data-reject-undo
                        @click="askRejectUndo(row)"
                      >
                        Reject
                      </button>
                    </template>
                    <span v-else class="text-xs text-muted">You asked for this one</span>
                  </div>
                  <template v-else-if="tab === 'approved'">{{
                    row.approved_by?.name ?? '—'
                  }}</template>
                  <template v-else>
                    {{ row.returned_by?.name ?? '—' }}
                    <span class="block text-xs text-red-700">{{ row.return_reason }}</span>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <nav
          v-if="list && list.data.length"
          aria-label="Pagination"
          class="mt-4 flex flex-col items-center justify-between gap-3 border-t border-stroke pt-4 sm:flex-row"
          data-pager
        >
          <div class="flex flex-wrap items-center justify-center gap-4">
            <p class="text-sm text-muted">
              Showing {{ list.meta.from ?? 0 }}–{{ list.meta.to ?? 0 }} of {{ list.meta.total }}
            </p>
            <PerPageSelect />
          </div>
          <div v-if="list.meta.last_page > 1" class="flex items-center gap-2">
            <RouterLink
              v-if="list.meta.current_page > 1"
              :to="pageLink(list.meta.current_page - 1)"
              class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
            >
              Previous
            </RouterLink>
            <span class="px-2 text-sm text-muted">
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
    </section>

    <ReturnReasonDialog
      v-model:open="returnOpen"
      :title="returnMode === 'reject-undo' ? 'Reject undo request' : 'Return for correction'"
      v-bind="
        returnMode === 'reject-undo'
          ? {
              placeholder: 'e.g. The agent is right for this passport',
              missingText: 'Write why the undo is rejected.',
              confirmLabel: 'Reject undo',
              busyLabel: 'Rejecting…',
            }
          : {}
      "
      :busy="returnBusy"
      :error="returnError"
      @confirm="confirmReturn"
    >
      <p v-if="returnTarget && returnMode === 'reject-undo'" class="text-sm">
        {{ returnTarget.passport?.passport_number }} →
        <strong>{{ returnTarget.agent?.name }}</strong
        >. The agent stays approved; data entry sees the reason in the passport history.
      </p>
      <p v-else-if="returnTarget" class="text-sm">
        {{ returnTarget.passport?.passport_number }} →
        <strong>{{ returnTarget.agent?.name }}</strong
        >. Data entry sees the reason and sends a corrected one.
      </p>
    </ReturnReasonDialog>
  </div>
</template>
