<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import LatestStatusText from '@/components/LatestStatusText.vue'
import { useToast } from '@/composables/useToast'
import { bulkRequestAgentUndo, fetchAgentGroupPassports } from '@/api/agents'
import { errorMessage, errorStatus } from '@/lib/errors'
import { can } from '@/lib/permissions'
import { TONE_BADGE, type StatusTone } from '@/lib/workflow'
import type { AgentGroupPassports, AgentGroupStatus } from '@/types/agents'
import type { LatestStatus } from '@/types/passport'

/**
 * One medical group (user, 2026-12-26): every passport sent in it and where it is now (returned
 * to owner, back to office, medical slip issued, still waiting, …). Tick the ones the agent gave
 * back and send them "Back to office": one undo request each, the Operations Head approves, and
 * they go back to Waiting for Agent. Only passports still with the agent, with no medical slip,
 * can be ticked.
 */
const route = useRoute()
const toast = useToast()
const canSendBack = can('agents.request_undo')

const group = shallowRef<AgentGroupPassports | null>(null)
const loadError = ref<string | null>(null)
const isLoading = ref(false)
const ticked = ref<number[]>([])

const groupId = computed(() => Number(route.params.id))

async function load() {
  isLoading.value = true
  loadError.value = null
  try {
    group.value = await fetchAgentGroupPassports(groupId.value)
    // Keep only ticks that can still be sent back.
    const open = new Set(group.value.passports.filter((p) => p.can_send_back).map((p) => p.id))
    ticked.value = ticked.value.filter((id) => open.has(id))
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the group. Please try again.')
  } finally {
    isLoading.value = false
  }
}
watch(
  groupId,
  () => {
    ticked.value = []
    load()
  },
  { immediate: true },
)

const sendable = computed(() => group.value?.passports.filter((p) => p.can_send_back) ?? [])
const allTicked = computed(
  () => sendable.value.length > 0 && ticked.value.length === sendable.value.length,
)

function toggleAll() {
  ticked.value = allTicked.value ? [] : sendable.value.map((p) => p.id)
}

const STATUS_TONE: Record<AgentGroupStatus, StatusTone> = {
  returned: 'danger',
  back_to_office: 'muted',
  moved: 'muted',
  correction: 'warning',
  undo_waiting: 'warning',
  slip_issued: 'success',
  agent_approval: 'info',
  waiting_slip: 'info',
}

/* ---------- Back to office: undo the agent of the ticked passports ---------- */

const backOpen = ref(false)
const backBusy = ref(false)
const backError = ref<string | null>(null)

function askBack() {
  backError.value = null
  backOpen.value = true
}

async function confirmBack(reason: string) {
  if (backBusy.value || !ticked.value.length) return
  backBusy.value = true
  backError.value = null
  try {
    const result = await bulkRequestAgentUndo(ticked.value, reason)
    backOpen.value = false
    if (result.updated.length)
      toast.success(
        `${result.updated.length} undo request(s) sent to the Operations Head. Once approved they go back to Waiting for Agent.`,
      )
    if (result.skipped.length)
      toast.error(
        `${result.skipped.length} not sent: ` +
          result.skipped.map((s) => `${s.passport_number}: ${s.reason}`).join(' · '),
      )
    ticked.value = []
    load()
  } catch (error) {
    if (errorStatus(error) !== 401)
      backError.value = errorMessage(error, 'Could not send the request. Please try again.')
  } finally {
    backBusy.value = false
  }
}

/**
 * Slip entered, no result yet: "Medical slip issued" with the slip date here, not "Medical
 * pending"; "Medical fit - mark Online" in green (user, 2026-12-26).
 */
function latestOf(p: AgentGroupPassports['passports'][number]): LatestStatus {
  const latest = p.latest_status!
  // Fit, waiting to be marked Online: green (user, 2026-12-26).
  if (latest.stage === 'medical' && latest.status === 'fit') return { ...latest, tone: 'green' }
  if (latest.stage !== 'medical' || latest.status !== 'pending') return latest
  return {
    ...latest,
    stage: 'medical_slip',
    status: 'slip_issued',
    text: 'Medical slip issued',
    tone: 'amber',
    date: p.medical_slip_date ?? latest.date,
  }
}

function formatDate(date: string | null): string {
  if (!date) return '—'
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

const linkClass =
  'rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap text-primary-700 hover:bg-primary-50'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <RouterLink
      :to="{ name: 'agent-groups' }"
      class="text-sm font-semibold text-primary-700 underline underline-offset-2"
      >← Medical Groups</RouterLink
    >

    <div v-if="loadError" role="alert" class="glass-card mt-4 space-y-4 p-10 text-center">
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!group" class="mt-8 text-center text-muted">Loading group…</p>

    <template v-else>
      <div class="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="font-mono text-2xl font-bold text-primary-900 sm:text-3xl">
            {{ group.name }}
            <span
              v-if="group.is_final"
              class="ml-2 rounded-full bg-green-50 px-2.5 py-1 align-middle font-sans text-xs font-semibold text-green-800 ring-1 ring-green-300"
              data-final
              >Final group</span
            >
          </h1>
          <p class="mt-1 text-sm text-muted">
            <template v-if="group.agent"
              >{{ group.agent.name }} ({{ group.agent.code }} · RL {{ group.agent.rl_number }}) ·
            </template>
            {{ group.is_final ? 'Medical slip' : 'Sent' }} {{ formatDate(group.assigned_date) }}
            <template v-if="group.created_by"> by {{ group.created_by }}</template>
            · {{ group.passports.length }} passport(s)
          </p>
        </div>
        <RouterLink
          :to="{ name: 'agent-group-print', params: { id: group.id } }"
          target="_blank"
          :class="linkClass"
          data-print-view
          >Print view</RouterLink
        >
      </div>

      <ul class="mt-4 flex flex-wrap gap-2" aria-label="Where the passports are now" data-breakdown>
        <li
          v-for="b in group.breakdown"
          :key="b.status"
          class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1"
          :class="TONE_BADGE[STATUS_TONE[b.status]]"
        >
          {{ b.label }} <span class="tabular-nums">{{ b.count }}</span>
        </li>
      </ul>

      <section
        class="glass-card mt-4 p-4 sm:p-6"
        aria-label="Passports in the group"
        :aria-busy="isLoading"
      >
        <div
          v-if="canSendBack && sendable.length"
          class="mb-3 flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-sm text-muted">
            Tick the passports the agent gave back, then send them back to the office.
          </p>
          <button
            type="button"
            class="btn btn-primary text-sm"
            :disabled="!ticked.length"
            data-back-to-office
            @click="askBack"
          >
            Back to office ({{ ticked.length }})
          </button>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th v-if="canSendBack" scope="col" class="w-8 py-3 pr-3">
                  <input
                    v-if="sendable.length"
                    type="checkbox"
                    class="h-4 w-4"
                    :checked="allTicked"
                    aria-label="Tick all that can be sent back"
                    data-tick-all
                    @change="toggleAll"
                  />
                </th>
                <th scope="col" class="py-3 pr-4 font-semibold">Entry</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Name</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Passport no.</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Reference</th>
                <th scope="col" class="py-3 pr-4 font-semibold">In this group</th>
                <th scope="col" class="py-3 font-semibold">Latest status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr v-for="p in group.passports" :key="p.id" class="align-top" :data-passport="p.id">
                <td v-if="canSendBack" class="py-3 pr-3">
                  <input
                    v-if="p.can_send_back"
                    v-model="ticked"
                    type="checkbox"
                    class="h-4 w-4"
                    :value="p.id"
                    :aria-label="`Tick ${p.passport_number}`"
                    data-tick
                  />
                </td>
                <td class="py-3 pr-4 tabular-nums">{{ p.entry_no }}</td>
                <td class="py-3 pr-4">
                  <RouterLink
                    :to="{ name: 'passport-detail', params: { id: p.id } }"
                    class="font-semibold text-primary-700 hover:underline"
                    >{{ p.passport_name }}</RouterLink
                  >
                </td>
                <td class="py-3 pr-4 font-mono">{{ p.passport_number }}</td>
                <td class="py-3 pr-4">{{ p.reference || '—' }}</td>
                <td class="py-3 pr-4">
                  <span
                    class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1"
                    :class="TONE_BADGE[STATUS_TONE[p.status]]"
                    data-status
                    >{{ p.status_label }}</span
                  >
                  <span
                    v-if="p.status === 'slip_issued' && p.medical_slip_date"
                    class="ml-1 text-xs text-muted"
                  >
                    {{ formatDate(p.medical_slip_date) }}
                  </span>
                  <span
                    v-if="canSendBack && p.send_back_blocker && !p.can_send_back"
                    class="mt-0.5 block text-xs text-muted"
                    data-blocker
                    >{{ p.send_back_blocker }}</span
                  >
                </td>
                <td class="py-3" data-latest>
                  <LatestStatusText v-if="p.latest_status" :latest-status="latestOf(p)" />
                  <template v-else>—</template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <ReturnReasonDialog
      v-model:open="backOpen"
      title="Back to office"
      :busy="backBusy"
      :error="backError"
      :initial-reason="group ? `Back to office from ${group.agent?.name ?? 'the agent'}` : ''"
      placeholder="e.g. Back to office from the agent"
      missing-text="Write why the passports came back."
      confirm-label="Send for approval"
      busy-label="Sending…"
      @confirm="confirmBack"
    >
      <p class="text-sm" data-back-many>
        <strong>{{ ticked.length }}</strong> ticked passport(s), one reason for all. The Operations
        Head approves; the passports then go back to Waiting for Agent.
      </p>
    </ReturnReasonDialog>
  </div>
</template>
