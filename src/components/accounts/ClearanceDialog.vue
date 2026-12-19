<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { createClearance } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { businessToday } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { balanceText, payOffLines } from '@/lib/settlement'
import type { ClearanceSummary, SettlementPassport } from '@/types/accounts'

/**
 * Clear a party's passports (user, 2026-12-10): flown (Flight done) or returned, nothing
 * waiting for approval, nothing left to pay or refund. A ticked passport that still owes is
 * paid off with money moved from the party's other passports (the ticked "take from" ones,
 * in order, none more than it may give), approved with the clearance.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ partyId: number; passports: SettlementPassport[] }>()
const emit = defineEmits<{ saved: [clearance: ClearanceSummary] }>()

const id = useId()
const date = ref(businessToday())
const note = ref('')
const picked = ref(new Set<number>())
/**
 * Passports not to take money from: every giver is used unless unticked; flown ones start
 * unticked, their money is theirs to keep.
 */
const skipped = ref(new Set<number>())
const busy = ref(false)
const error = ref<string | null>(null)
const showBlocked = ref(false)

const clearable = computed(() => props.passports.filter((p) => p.clear_state !== 'blocked'))
/** Not clearable, with why (cleared ones are left out: they are done). */
const blocked = computed(() =>
  props.passports.filter((p) => p.clear_state === 'blocked' && !p.cleared),
)

watch(open, (isOpen) => {
  if (!isOpen) return
  date.value = businessToday()
  note.value = ''
  picked.value = new Set()
  skipped.value = new Set(props.passports.filter((p) => p.is_done).map((p) => p.id))
  error.value = null
  showBlocked.value = false
})

function toggle(set: 'picked' | 'skipped', pid: number, on: boolean) {
  const next = new Set(set === 'picked' ? picked.value : skipped.value)
  if (on) next.add(pid)
  else next.delete(pid)
  if (set === 'picked') picked.value = next
  else skipped.value = next
}

const targets = computed(() => clearable.value.filter((p) => picked.value.has(p.id)))
/** Who may give: not being cleared, with approved money to spare. */
const givers = computed(() =>
  props.passports.filter((p) => p.can_give > 0.004 && !picked.value.has(p.id)),
)
const sources = computed(() => givers.value.filter((p) => !skipped.value.has(p.id)))
const plan = computed(() => payOffLines(targets.value, sources.value))
/** "− ৳ 5,000.00": what the plan takes from a passport. */
function takeOf(pid: number): string {
  const line = plan.value.lines.find((l) => l.passport_entry_id === pid)
  return line ? `− ৳ ${formatMoney(-line.amount)}` : ''
}
const total = computed(() => targets.value.reduce((sum, p) => sum + (p.cost ?? 0), 0))

async function submit() {
  error.value = null
  if (targets.value.length === 0) {
    error.value = 'Tick the passports to clear.'
    return
  }
  if (plan.value.missing > 0.004) {
    error.value = `The other passports can give only ৳ ${formatMoney(plan.value.needed - plan.value.missing)} of the ৳ ${formatMoney(plan.value.needed)} still owed. Receive the rest first.`
    return
  }
  busy.value = true
  try {
    const clearance = await createClearance(props.partyId, {
      date: date.value,
      note: note.value.trim() || null,
      passport_ids: targets.value.map((p) => p.id),
      moves: plan.value.lines,
    })
    open.value = false
    emit('saved', clearance)
  } catch (e) {
    if (errorStatus(e) !== 401) error.value = errorMessage(e, 'Could not save. Please try again.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <BaseDialog v-model:open="open" title="Clear passports" :busy="busy" wide>
    <p class="text-sm text-muted">
      Tick the passports whose account is settled: Flight done, or returned. One that still owes is
      paid off from the party's other passports. It counts once approved, then prints as a clearance
      letter.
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
      <fieldset class="rounded-lg border border-stroke p-3" data-clearable>
        <legend class="px-1 text-sm font-semibold text-primary-900">Passports to clear</legend>
        <p v-if="clearable.length === 0" class="py-3 text-sm text-muted">
          No passport can be cleared now.
        </p>
        <ul v-else class="max-h-72 divide-y divide-stroke overflow-y-auto">
          <li
            v-for="p in clearable"
            :key="p.id"
            class="flex items-center gap-2 py-2 text-sm"
            :data-passport="p.id"
          >
            <input
              :id="`${id}-p-${p.id}`"
              type="checkbox"
              class="h-4 w-4"
              :checked="picked.has(p.id)"
              @change="toggle('picked', p.id, ($event.target as HTMLInputElement).checked)"
            />
            <label :for="`${id}-p-${p.id}`" class="min-w-0 flex-1">
              <span class="font-mono text-xs text-muted">#{{ p.entry_no }}</span>
              {{ p.passport_name }}
              <span class="block text-xs text-muted"
                >{{ p.company.name }} · {{ p.stage_label }}</span
              >
            </label>
            <span class="text-right text-xs tabular-nums">
              ৳ {{ formatMoney(p.cost ?? 0) }}
              <span
                class="block font-semibold"
                :class="p.clear_state === 'short' ? 'text-amber-800' : 'text-green-800'"
                >{{ balanceText(p, formatMoney) }}</span
              >
            </span>
          </li>
        </ul>
        <button
          v-if="blocked.length"
          type="button"
          class="mt-2 text-xs font-semibold text-primary-700 underline-offset-4 hover:underline"
          :aria-expanded="showBlocked ? 'true' : 'false'"
          @click="showBlocked = !showBlocked"
        >
          {{ showBlocked ? 'Hide' : 'Show' }} {{ blocked.length }} not ready
        </button>
        <ul v-if="showBlocked" class="mt-1 space-y-1 text-xs text-muted" data-blocked-list>
          <li v-for="p in blocked" :key="p.id">
            <span class="font-mono">#{{ p.entry_no }}</span> {{ p.passport_name }} —
            {{ p.clear_blocked }}
          </li>
        </ul>
      </fieldset>

      <fieldset
        v-if="plan.needed > 0"
        class="rounded-lg border border-amber-300 bg-amber-50/40 p-3"
        data-pay-off
      >
        <legend class="px-1 text-sm font-semibold text-amber-900">
          ৳ {{ formatMoney(plan.needed) }} still owed: take it from
        </legend>
        <p v-if="givers.length === 0" class="py-2 text-sm text-amber-900">
          No other passport has approved money to give. Receive the money first.
        </p>
        <ul v-else class="max-h-56 divide-y divide-stroke overflow-y-auto">
          <li
            v-for="p in givers"
            :key="p.id"
            class="flex items-center gap-2 py-2 text-sm"
            :data-giver="p.id"
          >
            <input
              :id="`${id}-g-${p.id}`"
              type="checkbox"
              class="h-4 w-4"
              :checked="!skipped.has(p.id)"
              @change="toggle('skipped', p.id, !($event.target as HTMLInputElement).checked)"
            />
            <label :for="`${id}-g-${p.id}`" class="min-w-0 flex-1">
              <span class="font-mono text-xs text-muted">#{{ p.entry_no }}</span>
              {{ p.passport_name }}
              <span class="block text-xs text-muted"
                >{{ p.stage_label }} · can give ৳ {{ formatMoney(p.can_give) }}</span
              >
            </label>
            <span class="text-xs font-semibold tabular-nums" data-take>
              {{ takeOf(p.id) }}
            </span>
          </li>
        </ul>
        <p v-if="plan.missing > 0.004" class="mt-2 text-sm font-semibold text-red-700">
          ৳ {{ formatMoney(plan.missing) }} more is needed: receive it first.
        </p>
      </fieldset>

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

      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-muted" data-summary>
          {{ targets.length }} {{ targets.length === 1 ? 'passport' : 'passports' }} · ৳
          {{ formatMoney(total) }}
        </p>
        <div class="flex gap-2">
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
      </div>
    </form>
  </BaseDialog>
</template>
