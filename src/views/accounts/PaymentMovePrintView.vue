<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PrintDocument from '@/components/accounts/PrintDocument.vue'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import { cancelSettlementEntry, fetchPaymentMove } from '@/api/accounts'
import { useToast } from '@/composables/useToast'
import { formatMoney } from '@/lib/accounts'
import { errorMessage, errorStatus } from '@/lib/errors'
import { useAuthStore } from '@/stores/auth'
import type { PaymentMove } from '@/types/accounts'

/**
 * A payment move (user, 2026-12-10): money already received moved between one party's
 * passports, with where it came from and where it went. No cash moves. The approver reads it
 * here (marked as a draft until approved); the super admin cancels an approved one here.
 */
const route = useRoute()
const auth = useAuthStore()
const toast = useToast()
const move = ref<PaymentMove | null>(null)
const loadError = ref<string | null>(null)

async function load(id: number) {
  loadError.value = null
  try {
    move.value = await fetchPaymentMove(id)
    document.title = `Payment move ${move.value.move_no}`
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the payment move. Please try again.')
  }
}

watch(
  () => Number(route.params.id),
  (id) => {
    move.value = null
    load(id)
  },
  { immediate: true },
)

const doc = computed(() => {
  const m = move.value
  if (!m) return null
  return {
    title: 'Payment Adjustment',
    number: m.move_no,
    date: m.date,
    status: m.status,
    amountLabel: 'Amount moved',
    amount: m.amount,
    preparedBy: m.prepared_by,
    approvedBy: m.approved_by,
    approvedAt: null,
    signatures: ['Prepared by (Accounts)', 'Approved by (Accounts & Finance Head)'],
  }
})

const outs = computed(() => (move.value?.lines ?? []).filter((l) => l.amount < 0))
const ins = computed(() => (move.value?.lines ?? []).filter((l) => l.amount > 0))

const canCancel = computed(
  () =>
    auth.user?.role === 'super_admin' && move.value?.status === 'approved' && !move.value.clearance,
)
const cancelOpen = ref(false)
const cancelBusy = ref(false)
const cancelError = ref<string | null>(null)

function askCancel() {
  cancelError.value = null
  cancelOpen.value = true
}

async function confirmCancel(reason: string) {
  const m = move.value
  if (!m) return
  cancelBusy.value = true
  cancelError.value = null
  try {
    await cancelSettlementEntry('payment-moves', m.id, reason)
    cancelOpen.value = false
    toast.success(`${m.move_no} cancelled. The money is back where it was.`)
    await load(m.id)
  } catch (error) {
    if (errorStatus(error) !== 401)
      cancelError.value = errorMessage(error, 'Could not cancel. Please try again.')
  } finally {
    cancelBusy.value = false
  }
}
</script>

<template>
  <PrintDocument noun="the payment move" :error="loadError" :doc="doc" preview>
    <template #actions>
      <button
        v-if="canCancel"
        type="button"
        class="rounded-full px-4 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-300 hover:bg-red-50"
        data-cancel
        @click="askCancel"
      >
        Cancel move
      </button>
    </template>

    <template v-if="move" #who>
      <p class="text-xs text-slate-500 uppercase">Party</p>
      <p class="text-base font-bold" data-party>
        {{ move.party?.name }}
        <span class="font-mono text-sm font-normal text-slate-600">({{ move.party?.code }})</span>
      </p>
      <p v-if="move.clearance" class="text-slate-600">
        Part of clearance {{ move.clearance.clearance_no }}
      </p>
    </template>

    <template v-if="move">
      <p class="mt-5">
        Money already received from this party is moved between its passports. No cash comes in or
        goes out: the party's balance stays the same.
      </p>
      <div class="mt-4 grid gap-6 sm:grid-cols-2">
        <section v-for="side in [outs, ins]" :key="side === outs ? 'out' : 'in'">
          <h2 class="text-xs font-semibold text-slate-500 uppercase">
            {{ side === outs ? 'Taken from' : 'Moved to' }}
          </h2>
          <table
            class="mt-1 w-full border-collapse text-xs"
            :data-side="side === outs ? 'out' : 'in'"
          >
            <tbody>
              <tr v-for="l in side" :key="l.passport_entry_id" class="border-b border-slate-200">
                <td class="w-10 py-1 pr-2 font-mono">{{ l.entry_no }}</td>
                <td class="py-1 pr-2">{{ l.passport_name }}</td>
                <td class="py-1 text-right tabular-nums">
                  ৳ {{ formatMoney(Math.abs(l.amount)) }}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
      <p v-if="move.note" class="mt-3 text-xs text-slate-600">Note: {{ move.note }}</p>
    </template>
  </PrintDocument>

  <ReturnReasonDialog
    v-model:open="cancelOpen"
    :title="`Cancel ${move?.move_no ?? ''}`"
    :busy="cancelBusy"
    :error="cancelError"
    placeholder="e.g. Moved to the wrong passport"
    missing-text="Write why it is cancelled."
    confirm-label="Cancel move"
    busy-label="Cancelling…"
    @confirm="confirmCancel"
  />
</template>
