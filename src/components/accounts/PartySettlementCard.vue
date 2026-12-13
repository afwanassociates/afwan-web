<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import ApprovalBadge from '@/components/accounts/ApprovalBadge.vue'
import ClearanceDialog from '@/components/accounts/ClearanceDialog.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import PaymentMoveDialog from '@/components/accounts/PaymentMoveDialog.vue'
import { deleteClearance, deletePaymentMove, fetchPartySettlement } from '@/api/accounts'
import { useToast } from '@/composables/useToast'
import { formatMoney } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { balanceText } from '@/lib/settlement'
import { TABLE_HEAD, TABLE_TD, TABLE_TH } from '@/lib/tableClasses'
import type {
  ClearanceSummary,
  PartySettlement,
  PaymentMove,
  SettlementPassport,
} from '@/types/accounts'

/**
 * On a party's ledger: settling its passports (user, 2026-12-10). Each passport with what it
 * costs (price, or the return charge once returned), what was paid toward it and what is left
 * (and, with step payments, what of it is due now);
 * the party's payment moves (money moved between its passports) and clearances (passports
 * declared fully settled, printed as a clearance letter). `version` changes when receipts may
 * have changed (reloads); `changed` tells the ledger to reload after a save.
 */
const props = defineProps<{ partyId: number; version?: number }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const data = ref<PartySettlement | null>(null)
const loadError = ref<string | null>(null)
let request = 0

async function load() {
  const current = ++request
  loadError.value = null
  try {
    const result = await fetchPartySettlement(props.partyId)
    if (current === request) data.value = result
  } catch (error) {
    if (current === request && errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the passports to settle.')
  }
}

watch(() => [props.partyId, props.version], load, { immediate: true })

const passports = computed(() => data.value?.passports ?? [])
const counts = computed(() => ({
  ready: passports.value.filter((p) => p.clear_state === 'ready').length,
  short: passports.value.filter((p) => p.clear_state === 'short').length,
  cleared: passports.value.filter((p) => p.cleared).length,
  extra: passports.value.filter((p) => (p.balance ?? 0) < -0.004).length,
}))

function stateLabel(p: SettlementPassport): { text: string; tone: string } {
  if (p.cleared) return { text: `Cleared · ${p.cleared.clearance_no}`, tone: 'green' }
  if (p.open_clearance) return { text: `On ${p.open_clearance}`, tone: 'amber' }
  if (p.clear_state === 'ready') return { text: 'Ready to clear', tone: 'green' }
  if (p.clear_state === 'short') return { text: 'Owes: move or receive', tone: 'amber' }
  if ((p.balance ?? 0) < -0.004) return { text: 'Refund or move the extra', tone: 'violet' }
  return { text: p.is_done || p.is_returned ? 'Waiting' : 'In process', tone: 'slate' }
}
const TONES: Record<string, string> = {
  green: 'bg-green-50 text-green-900 ring-green-300',
  amber: 'bg-amber-50 text-amber-900 ring-amber-300',
  violet: 'bg-violet-50 text-violet-900 ring-violet-300',
  slate: 'bg-slate-50 text-slate-700 ring-slate-300',
}

/* ---------- Dialogs ---------- */

const moveOpen = ref(false)
const clearOpen = ref(false)

function onMoveSaved(move: PaymentMove) {
  toast.success(`${move.move_no} saved. It counts once approved.`)
  load()
  emit('changed')
}

function onClearanceSaved(clearance: ClearanceSummary) {
  toast.success(`${clearance.clearance_no} saved. It counts once approved.`)
  load()
  emit('changed')
}

const deleteTarget = ref<{ kind: 'move' | 'clearance'; id: number; no: string } | null>(null)
const deleteOpen = ref(false)
const deleteBusy = ref(false)
const deleteError = ref<string | null>(null)

function askDelete(kind: 'move' | 'clearance', id: number, no: string) {
  deleteTarget.value = { kind, id, no }
  deleteError.value = null
  deleteOpen.value = true
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target) return
  deleteBusy.value = true
  deleteError.value = null
  try {
    if (target.kind === 'move') await deletePaymentMove(target.id)
    else await deleteClearance(target.id)
    deleteOpen.value = false
    toast.success(`${target.no} deleted.`)
    load()
  } catch (error) {
    if (errorStatus(error) !== 401)
      deleteError.value = errorMessage(error, 'Could not delete. Please try again.')
  } finally {
    deleteBusy.value = false
  }
}

/** Standalone moves (a clearance's move shows with the clearance). */
const moves = computed(() => (data.value?.moves ?? []).filter((m) => !m.clearance))

const moveText = (m: PaymentMove) => {
  const list = (sign: number) =>
    m.lines
      .filter((l) => Math.sign(l.amount) === sign)
      .map((l) => `#${l.entry_no}`)
      .join(', ')
  return `${list(-1)} → ${list(1)}`
}
</script>

<template>
  <section
    v-if="loadError || (data && passports.length)"
    class="glass-card mt-6 p-4 sm:p-6"
    aria-labelledby="settlement-title"
    data-settlement
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="settlement-title" class="text-lg font-bold text-primary-900">Settle passports</h2>
        <p v-if="data" class="mt-1 text-sm text-muted" data-counts>
          {{ counts.ready }} ready to clear · {{ counts.short }} owe money ·
          {{ counts.cleared }} cleared<template v-if="counts.extra">
            · {{ counts.extra }} paid more than they cost</template
          >
        </p>
      </div>
      <div v-if="data?.can.prepare" class="flex flex-wrap gap-2 print:hidden">
        <button
          type="button"
          class="rounded-full px-4 py-2 text-sm font-semibold text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50"
          data-open-move
          @click="moveOpen = true"
        >
          Move payment
        </button>
        <button
          type="button"
          class="btn btn-accent text-sm"
          data-open-clear
          @click="clearOpen = true"
        >
          Clear passports
        </button>
      </div>
    </div>
    <p v-if="loadError" class="mt-3 text-sm text-red-700" role="alert">{{ loadError }}</p>

    <template v-else-if="data">
      <div class="mt-4 max-h-[28rem] overflow-auto rounded-lg border border-stroke">
        <table class="w-full text-left text-sm" data-settlement-table>
          <thead :class="[TABLE_HEAD, 'sticky top-0 z-10 bg-white']">
            <tr>
              <th scope="col" :class="TABLE_TH">SL</th>
              <th scope="col" :class="TABLE_TH">Passport</th>
              <th scope="col" :class="TABLE_TH">Step</th>
              <th scope="col" :class="[TABLE_TH, 'text-right']">Price</th>
              <th scope="col" :class="[TABLE_TH, 'text-right']">Paid</th>
              <th scope="col" :class="[TABLE_TH, 'text-right']">Left</th>
              <th scope="col" :class="TABLE_TH">Settlement</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr v-for="p in passports" :key="p.id" :data-passport="p.id">
              <td :class="[TABLE_TD, 'font-mono text-xs']">#{{ p.entry_no }}</td>
              <td :class="TABLE_TD">
                <span class="font-medium">{{ p.passport_name }}</span>
                <span class="block text-xs text-muted"
                  >{{ p.passport_number }} · {{ p.company.name }}</span
                >
              </td>
              <td :class="[TABLE_TD, 'text-xs']">{{ p.stage_label }}</td>
              <td :class="[TABLE_TD, 'text-right tabular-nums']">
                {{ p.cost === null ? '—' : formatMoney(p.cost) }}
                <span v-if="p.is_returned" class="block text-[10px] text-muted">return charge</span>
              </td>
              <td :class="[TABLE_TD, 'text-right tabular-nums']">
                {{ formatMoney(p.paid) }}
                <span v-if="p.moved" class="block text-[10px] text-muted"
                  >{{ p.moved > 0 ? 'moved in' : 'moved out' }}
                  {{ formatMoney(Math.abs(p.moved)) }}</span
                >
                <span v-if="p.refunded" class="block text-[10px] text-muted"
                  >refunded {{ formatMoney(p.refunded) }}</span
                >
              </td>
              <td :class="[TABLE_TD, 'text-right text-xs font-semibold whitespace-nowrap']">
                {{ balanceText(p, formatMoney) }}
                <span
                  v-if="
                    !p.is_returned &&
                    p.due_now !== null &&
                    p.balance !== null &&
                    p.balance - Math.max(0, p.due_now) > 0.004
                  "
                  class="block text-[10px] font-normal text-muted"
                  data-due-now
                  >{{
                    p.due_now > 0.004 ? `due now ৳ ${formatMoney(p.due_now)}` : 'nothing due now'
                  }}</span
                >
              </td>
              <td :class="TABLE_TD">
                <RouterLink
                  v-if="p.cleared"
                  :to="{ name: 'settlement-clearance', params: { id: p.cleared.id } }"
                  target="_blank"
                  class="rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 underline-offset-4 hover:underline"
                  :class="TONES.green"
                  data-state
                  >{{ stateLabel(p).text }}</RouterLink
                >
                <span
                  v-else
                  class="rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1"
                  :class="TONES[stateLabel(p).tone]"
                  :title="p.clear_blocked ?? undefined"
                  data-state
                  >{{ stateLabel(p).text }}</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="data.clearances.length || moves.length" class="mt-6 grid gap-6 lg:grid-cols-2">
        <div v-if="data.clearances.length" data-clearances>
          <h3 class="text-sm font-semibold text-primary-900">Clearances</h3>
          <ul class="mt-2 divide-y divide-stroke rounded-lg border border-stroke">
            <li
              v-for="c in data.clearances"
              :key="c.id"
              class="flex flex-wrap items-center gap-2 px-3 py-2 text-sm"
              :data-clearance="c.id"
            >
              <RouterLink
                :to="{ name: 'settlement-clearance', params: { id: c.id } }"
                target="_blank"
                class="font-mono font-semibold text-primary-800 underline-offset-4 hover:underline"
                >{{ c.clearance_no }}</RouterLink
              >
              <span class="text-muted">{{ toDisplayDate(c.date) }}</span>
              <span class="min-w-0 flex-1 truncate text-xs text-muted">
                #{{ c.passports.map((p) => p.entry_no).join(', #') }} · ৳
                {{ formatMoney(c.amount) }}
              </span>
              <ApprovalBadge :status="c.status" :label="c.status_label" :reason="c.return_reason" />
              <button
                v-if="c.can?.delete"
                type="button"
                class="rounded-md px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                data-delete-clearance
                @click="askDelete('clearance', c.id, c.clearance_no)"
              >
                Delete
              </button>
            </li>
          </ul>
        </div>
        <div v-if="moves.length" data-moves>
          <h3 class="text-sm font-semibold text-primary-900">Payment moves</h3>
          <ul class="mt-2 divide-y divide-stroke rounded-lg border border-stroke">
            <li
              v-for="m in moves"
              :key="m.id"
              class="flex flex-wrap items-center gap-2 px-3 py-2 text-sm"
              :data-move="m.id"
            >
              <RouterLink
                :to="{ name: 'settlement-move', params: { id: m.id } }"
                target="_blank"
                class="font-mono font-semibold text-primary-800 underline-offset-4 hover:underline"
                >{{ m.move_no }}</RouterLink
              >
              <span class="text-muted">{{ toDisplayDate(m.date) }}</span>
              <span class="min-w-0 flex-1 truncate text-xs text-muted">
                {{ moveText(m) }} · ৳ {{ formatMoney(m.amount) }}
              </span>
              <ApprovalBadge :status="m.status" :label="m.status_label" :reason="m.return_reason" />
              <button
                v-if="m.can?.delete"
                type="button"
                class="rounded-md px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                data-delete-move
                @click="askDelete('move', m.id, m.move_no)"
              >
                Delete
              </button>
            </li>
          </ul>
        </div>
      </div>
    </template>

    <PaymentMoveDialog
      v-model:open="moveOpen"
      :party-id="partyId"
      :passports="passports"
      @saved="onMoveSaved"
    />
    <ClearanceDialog
      v-model:open="clearOpen"
      :party-id="partyId"
      :passports="passports"
      @saved="onClearanceSaved"
    />
    <ConfirmDialog
      v-model:open="deleteOpen"
      :title="`Delete ${deleteTarget?.no ?? ''}`"
      confirm-label="Delete"
      danger
      :busy="deleteBusy"
      :error="deleteError"
      @confirm="confirmDelete"
    >
      <p>
        Delete {{ deleteTarget?.no }}? It was never approved, so nothing changes in the accounts.
      </p>
    </ConfirmDialog>
  </section>
</template>
