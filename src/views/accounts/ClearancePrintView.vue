<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PrintDocument from '@/components/accounts/PrintDocument.vue'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import { cancelSettlementEntry, fetchClearance } from '@/api/accounts'
import { useToast } from '@/composables/useToast'
import { company } from '@/data/company'
import { formatMoney } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { useAuthStore } from '@/stores/auth'
import type { ClearanceDetail } from '@/types/accounts'

/**
 * A party clearance letter (user, 2026-12-10): the party's passports declared fully settled,
 * each with what it cost (price, or return charge), what was paid, what was refunded and the
 * receipts, refunds and moves behind it. The approver reads it here before approving (marked
 * as a draft); it prints once approved. The super admin cancels an approved one here.
 */
const route = useRoute()
const auth = useAuthStore()
const toast = useToast()
const clearance = ref<ClearanceDetail | null>(null)
const loadError = ref<string | null>(null)

async function load(id: number) {
  loadError.value = null
  try {
    clearance.value = await fetchClearance(id)
    document.title = `Clearance ${clearance.value.clearance_no}`
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the clearance. Please try again.')
  }
}

watch(
  () => Number(route.params.id),
  (id) => {
    clearance.value = null
    load(id)
  },
  { immediate: true },
)

const doc = computed(() => {
  const c = clearance.value
  if (!c) return null
  return {
    title: 'Clearance Letter',
    number: c.clearance_no,
    date: c.date,
    status: c.status,
    amountLabel: 'Total settled',
    amount: c.amount,
    preparedBy: c.prepared_by,
    approvedBy: c.approved_by,
    approvedAt: c.approved_at,
    cancelledBy: c.cancelled_by,
    cancelledAt: c.cancelled_at,
    cancelReason: c.cancel_reason,
    signatures: [
      'Prepared by (Accounts)',
      'Approved by (Accounts & Finance Head)',
      `Received by (${c.party.name})`,
    ],
  }
})

const totals = computed(() => {
  const list = clearance.value?.passports ?? []
  return {
    price: list.reduce((sum, p) => sum + p.price, 0),
    paid: list.reduce((sum, p) => sum + p.paid, 0),
    refunded: list.reduce((sum, p) => sum + p.refunded, 0),
  }
})

/** "#3 ৳ 10,000.00, #4 ৳ 10,000.00": where the clearance's move took money from. */
const moveFrom = computed(() =>
  (clearance.value?.move?.lines ?? [])
    .filter((l) => l.amount < 0)
    .map((l) => `#${l.entry_no} ৳ ${formatMoney(-l.amount)}`)
    .join(', '),
)

const numbers = (list: { no: string }[]) => list.map((m) => m.no).join(', ')

/* ---------- Cancel (the super admin, an approved clearance) ---------- */

const canCancel = computed(
  () => auth.user?.role === 'super_admin' && clearance.value?.status === 'approved',
)
const cancelOpen = ref(false)
const cancelBusy = ref(false)
const cancelError = ref<string | null>(null)

function askCancel() {
  cancelError.value = null
  cancelOpen.value = true
}

async function confirmCancel(reason: string) {
  const c = clearance.value
  if (!c) return
  cancelBusy.value = true
  cancelError.value = null
  try {
    await cancelSettlementEntry('clearances', c.id, reason)
    cancelOpen.value = false
    toast.success(`${c.clearance_no} cancelled. Its passports are no longer cleared.`)
    await load(c.id)
  } catch (error) {
    if (errorStatus(error) !== 401)
      cancelError.value = errorMessage(error, 'Could not cancel. Please try again.')
  } finally {
    cancelBusy.value = false
  }
}
</script>

<template>
  <PrintDocument noun="the clearance" :error="loadError" :doc="doc" preview>
    <template #actions>
      <button
        v-if="canCancel"
        type="button"
        class="rounded-full px-4 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-300 hover:bg-red-50"
        data-cancel
        @click="askCancel"
      >
        Cancel clearance
      </button>
    </template>

    <template v-if="clearance" #who>
      <p class="text-xs text-slate-500 uppercase">Party</p>
      <p class="text-base font-bold" data-party>
        {{ clearance.party.name }}
        <span class="font-mono text-sm font-normal text-slate-600"
          >({{ clearance.party.code }})</span
        >
      </p>
      <p class="text-slate-600">
        <template v-if="clearance.party.kind_label">{{ clearance.party.kind_label }}</template>
        <template v-if="clearance.party.rl_number"> · RL {{ clearance.party.rl_number }}</template>
        <template v-if="clearance.party.mobile"> · Mobile: {{ clearance.party.mobile }}</template>
      </p>
      <p v-if="clearance.party.address" class="text-slate-600">{{ clearance.party.address }}</p>
    </template>

    <template v-if="clearance">
      <p class="mt-5 leading-relaxed" data-statement>
        This is to certify that the {{ clearance.passports.length }}
        {{ clearance.passports.length === 1 ? 'passport' : 'passports' }} below, given by
        <strong>{{ clearance.party.name }}</strong
        >, are <strong>fully settled</strong> with {{ company.name }}: the full price of each has
        been received (for a returned passport, its return charge), and any extra money has been
        refunded or adjusted. Nothing is due from either side for these passports.
      </p>

      <table class="mt-4 w-full border-collapse text-xs" data-passports>
        <thead>
          <tr class="border-b border-slate-300 text-left text-slate-500">
            <th scope="col" class="w-10 py-1 pr-2 font-medium">SL</th>
            <th scope="col" class="py-1 pr-2 font-medium">Name / passport no.</th>
            <th scope="col" class="py-1 pr-2 font-medium">Company</th>
            <th scope="col" class="py-1 pr-2 font-medium">Status</th>
            <th scope="col" class="py-1 pr-2 text-right font-medium">Price</th>
            <th scope="col" class="py-1 pr-2 text-right font-medium">Paid</th>
            <th scope="col" class="py-1 pr-2 text-right font-medium">Refunded</th>
            <th scope="col" class="py-1 text-right font-medium">Balance</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="p in clearance.passports"
            :key="p.id"
            class="border-b border-slate-200 align-top"
            :data-passport="p.id"
          >
            <td class="py-1 pr-2 font-mono">{{ p.entry_no }}</td>
            <td class="py-1 pr-2">
              {{ p.passport_name }}
              <span class="block font-mono text-slate-600">{{ p.passport_number }}</span>
              <span v-if="p.receipts.length" class="block text-[10px] text-slate-500"
                >Receipts: {{ numbers(p.receipts) }}</span
              >
              <span v-if="p.moves.length" class="block text-[10px] text-slate-500"
                >Adjusted: {{ numbers(p.moves) }}</span
              >
              <span v-if="p.refunds.length" class="block text-[10px] text-slate-500"
                >Refunds: {{ numbers(p.refunds) }}</span
              >
            </td>
            <td class="py-1 pr-2">{{ p.company ?? '—' }}</td>
            <td class="py-1 pr-2">{{ p.stage_label }}</td>
            <td class="py-1 pr-2 text-right tabular-nums">{{ formatMoney(p.price) }}</td>
            <td class="py-1 pr-2 text-right tabular-nums">{{ formatMoney(p.paid) }}</td>
            <td class="py-1 pr-2 text-right tabular-nums">
              {{ p.refunded ? formatMoney(p.refunded) : '—' }}
            </td>
            <td class="py-1 text-right font-semibold tabular-nums">0.00</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="border-t-2 border-slate-400 font-semibold">
            <td class="py-1 pr-2" colspan="4">Total</td>
            <td class="py-1 pr-2 text-right tabular-nums" data-total-price>
              {{ formatMoney(totals.price) }}
            </td>
            <td class="py-1 pr-2 text-right tabular-nums" data-total-paid>
              {{ formatMoney(totals.paid) }}
            </td>
            <td class="py-1 pr-2 text-right tabular-nums">
              {{ totals.refunded ? formatMoney(totals.refunded) : '—' }}
            </td>
            <td class="py-1 text-right tabular-nums">0.00</td>
          </tr>
        </tfoot>
      </table>

      <p v-if="clearance.move" class="mt-3 text-xs text-slate-600" data-move>
        Adjustment {{ clearance.move.move_no }}: ৳ {{ formatMoney(clearance.move.amount) }} already
        received for this party's other passports ({{ moveFrom }}) was applied to these passports.
        No new cash was received.
      </p>
      <p v-if="clearance.note" class="mt-2 text-xs text-slate-600">Note: {{ clearance.note }}</p>
      <p v-if="clearance.status === 'rejected' && clearance.return_reason" class="mt-2 text-xs">
        Returned by {{ clearance.returned_by ?? '—' }}: “{{ clearance.return_reason }}”
      </p>
      <p class="mt-2 text-xs text-slate-500">
        Date of clearance: {{ toDisplayDate(clearance.date) }}
      </p>
    </template>
  </PrintDocument>

  <ReturnReasonDialog
    v-model:open="cancelOpen"
    :title="`Cancel ${clearance?.clearance_no ?? ''}`"
    :busy="cancelBusy"
    :error="cancelError"
    placeholder="e.g. Wrong passports cleared"
    missing-text="Write why it is cancelled."
    confirm-label="Cancel clearance"
    busy-label="Cancelling…"
    @confirm="confirmCancel"
  />
</template>
