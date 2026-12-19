<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { createPaymentMove } from '@/api/accounts'
import { formatMoney, parseAmount } from '@/lib/accounts'
import { businessToday } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { fillInOrder } from '@/lib/settlement'
import type { PaymentMove, SettlementPassport } from '@/types/accounts'

/**
 * Move paid money between a party's passports (user, 2026-12-10): tick the passports to pay
 * (each filled with what it owes, editable) and the passports to take from, then "Take" fills
 * them in order up to that total (none more than it may give). What moves in must equal
 * what is taken out. Pending until approved.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ partyId: number; passports: SettlementPassport[] }>()
const emit = defineEmits<{ saved: [move: PaymentMove] }>()

const id = useId()
const date = ref(businessToday())
const note = ref('')
/** passport id → typed amount, for the ticked ones. */
const into = ref<Record<number, string>>({})
const from = ref<Record<number, string>>({})
const busy = ref(false)
const error = ref<string | null>(null)

const takers = computed(() => props.passports.filter((p) => p.can_take > 0.004))
const givers = computed(() => props.passports.filter((p) => p.can_give > 0.004))

watch(open, (isOpen) => {
  if (!isOpen) return
  date.value = businessToday()
  note.value = ''
  into.value = {}
  from.value = {}
  error.value = null
})

const toText = (value: number) => (value > 0 ? value.toFixed(2) : '')

function toggle(side: 'into' | 'from', p: SettlementPassport, checked: boolean) {
  const map = { ...(side === 'into' ? into.value : from.value) }
  if (checked) map[p.id] = side === 'into' ? toText(p.can_take) : ''
  else delete map[p.id]
  if (side === 'into') into.value = map
  else from.value = map
}

const sum = (map: Record<number, string>) =>
  Object.values(map).reduce((total, v) => total + (parseAmount(v).amount ?? 0), 0)
const totalIn = computed(() => Math.round(sum(into.value) * 100) / 100)
const totalOut = computed(() => Math.round(sum(from.value) * 100) / 100)

/** Take the total moving in from the ticked passports in order, none over what it may give. */
function takeInOrder() {
  const ids = Object.keys(from.value).map(Number)
  const caps = ids.map((pid) => givers.value.find((p) => p.id === pid)?.can_give ?? 0)
  const { shares } = fillInOrder(totalIn.value, caps)
  from.value = Object.fromEntries(ids.map((pid, i) => [pid, toText(shares[i]!)]))
}

function validate(): string | null {
  for (const [map, list, cap, verb] of [
    [into.value, takers.value, 'can_take', 'owes'],
    [from.value, givers.value, 'can_give', 'can give'],
  ] as const) {
    for (const [pid, value] of Object.entries(map)) {
      const p = list.find((x) => x.id === Number(pid))
      const parsed = parseAmount(value)
      if (!p) continue
      if (parsed.error) return `#${p.entry_no}: ${parsed.error}`
      if ((parsed.amount ?? 0) - p[cap] > 0.004)
        return `#${p.entry_no} ${verb} only ৳ ${formatMoney(p[cap])}.`
    }
  }
  if (totalIn.value <= 0 || totalOut.value <= 0)
    return 'Tick where the money goes and where it comes from.'
  if (Math.abs(totalIn.value - totalOut.value) > 0.004)
    return `Moving in (৳ ${formatMoney(totalIn.value)}) must equal taking out (৳ ${formatMoney(totalOut.value)}).`
  if (Object.keys(into.value).some((pid) => pid in from.value))
    return 'A passport cannot give and take in the same move.'
  return null
}

async function submit() {
  error.value = validate()
  if (error.value) return
  busy.value = true
  try {
    const move = await createPaymentMove(props.partyId, {
      date: date.value,
      note: note.value.trim() || null,
      lines: [
        ...Object.entries(into.value).map(([pid, v]) => ({
          passport_entry_id: Number(pid),
          amount: parseAmount(v).amount ?? 0,
        })),
        ...Object.entries(from.value).map(([pid, v]) => ({
          passport_entry_id: Number(pid),
          amount: -(parseAmount(v).amount ?? 0),
        })),
      ],
    })
    open.value = false
    emit('saved', move)
  } catch (e) {
    if (errorStatus(e) !== 401) error.value = errorMessage(e, 'Could not save. Please try again.')
  } finally {
    busy.value = false
  }
}

const inputClass =
  'block w-28 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm tabular-nums focus:border-primary-600 disabled:bg-slate-100'
</script>

<template>
  <BaseDialog v-model:open="open" title="Move payment between passports" :busy="busy" wide>
    <p class="text-sm text-muted">
      Money already received from this party is moved from some passports to others. No cash comes
      in or goes out. It counts once approved.
    </p>
    <p
      v-if="error"
      role="alert"
      class="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
      data-error
    >
      {{ error }}
    </p>

    <form class="mt-4 space-y-5" novalidate @submit.prevent="submit">
      <div class="grid gap-5 lg:grid-cols-2">
        <fieldset
          v-for="side in ['into', 'from'] as const"
          :key="side"
          class="rounded-lg border border-stroke p-3"
          :data-side="side"
        >
          <legend class="px-1 text-sm font-semibold text-primary-900">
            {{ side === 'into' ? 'Pay these passports' : 'Take the money from' }}
          </legend>
          <p
            v-if="(side === 'into' ? takers : givers).length === 0"
            class="py-3 text-sm text-muted"
          >
            {{
              side === 'into'
                ? 'No passport owes money.'
                : 'No passport has approved money it can give.'
            }}
          </p>
          <ul v-else class="max-h-72 divide-y divide-stroke overflow-y-auto">
            <li
              v-for="p in side === 'into' ? takers : givers"
              :key="p.id"
              class="flex items-center gap-2 py-2 text-sm"
              :data-passport="p.id"
            >
              <input
                :id="`${id}-${side}-${p.id}`"
                type="checkbox"
                class="h-4 w-4"
                :checked="p.id in (side === 'into' ? into : from)"
                @change="toggle(side, p, ($event.target as HTMLInputElement).checked)"
              />
              <label :for="`${id}-${side}-${p.id}`" class="min-w-0 flex-1">
                <span class="font-mono text-xs text-muted">#{{ p.entry_no }}</span>
                {{ p.passport_name }}
                <span class="block text-xs text-muted">
                  {{ p.stage_label }} ·
                  {{
                    side === 'into'
                      ? `owes ৳ ${formatMoney(p.can_take)}`
                      : `can give ৳ ${formatMoney(p.can_give)}`
                  }}
                </span>
              </label>
              <input
                v-if="side === 'into' && p.id in into"
                v-model="into[p.id]"
                inputmode="decimal"
                :class="inputClass"
                :aria-label="`Amount for #${p.entry_no}`"
              />
              <input
                v-else-if="side === 'from' && p.id in from"
                v-model="from[p.id]"
                inputmode="decimal"
                :class="inputClass"
                :aria-label="`Amount from #${p.entry_no}`"
              />
            </li>
          </ul>
          <div class="mt-2 flex items-center justify-between gap-2 text-sm">
            <button
              v-if="side === 'from' && Object.keys(from).length && totalIn > 0"
              type="button"
              class="font-semibold text-primary-700 underline-offset-4 hover:underline"
              data-share
              @click="takeInOrder"
            >
              Take ৳ {{ formatMoney(totalIn) }} from these
            </button>
            <span v-else />
            <span class="font-semibold tabular-nums" :data-total="side">
              ৳ {{ formatMoney(side === 'into' ? totalIn : totalOut) }}
            </span>
          </div>
        </fieldset>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label :for="`${id}-date`" class="block text-sm font-medium text-slate-700">Date</label>
          <input
            :id="`${id}-date`"
            v-model="date"
            type="date"
            required
            class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
          />
        </div>
        <div>
          <label :for="`${id}-note`" class="block text-sm font-medium text-slate-700"
            >Note (optional)</label
          >
          <input
            :id="`${id}-note`"
            v-model="note"
            maxlength="500"
            class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
          />
        </div>
      </div>

      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="rounded-full px-4 py-2 text-sm font-semibold text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50"
          :disabled="busy"
          @click="open = false"
        >
          Cancel
        </button>
        <button type="submit" class="btn btn-primary text-sm" :disabled="busy" data-submit>
          {{ busy ? 'Saving…' : 'Save for approval' }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
