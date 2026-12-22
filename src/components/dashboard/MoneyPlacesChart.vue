<script setup lang="ts">
import { computed } from 'vue'
import ChartCard from '@/components/dashboard/ChartCard.vue'
import { formatMoney } from '@/lib/accounts'
import type { FinanceSummary } from '@/types/accounts'

/**
 * Chart B (user, 2026-12-21): where the money is now. One bar for the total, split into cash in
 * hand, bank and mobile banking. The total is the same as the money left in chart A.
 */
const props = defineProps<{ summary: FinanceSummary | null; failed?: boolean }>()
const emit = defineEmits<{ retry: [] }>()

const places = computed(() => {
  const s = props.summary
  if (!s) return []
  return [
    {
      key: 'cash',
      label: 'Cash in hand',
      amount: s.cash_in_hand,
      bar: 'bg-amber-500',
      dot: 'bg-amber-500',
    },
    { key: 'bank', label: 'Bank', amount: s.bank_balance, bar: 'bg-sky-500', dot: 'bg-sky-500' },
    {
      key: 'mobile_banking',
      label: 'Mobile banking',
      amount: s.mobile_banking_balance,
      bar: 'bg-violet-500',
      dot: 'bg-violet-500',
    },
  ]
})
const total = computed(() => places.value.reduce((sum, p) => sum + p.amount, 0))
/** Share of the bar: only money there counts (a place below zero gets no width). */
const positive = computed(() => places.value.reduce((sum, p) => sum + Math.max(0, p.amount), 0))
const share = (amount: number) =>
  positive.value > 0 ? (Math.max(0, amount) / positive.value) * 100 : 0
const signed = (amount: number) => `${amount < 0 ? '−' : ''}৳ ${formatMoney(Math.abs(amount))}`
</script>

<template>
  <ChartCard
    heading-id="chart-places-heading"
    title="Where the money is now"
    subtitle="Cash in hand, bank and mobile banking: approved entries up to today."
    data-chart="places"
  >
    <div v-if="failed" role="alert" class="space-y-3">
      <p class="text-sm text-red-700">Could not load the money summary.</p>
      <button type="button" class="btn btn-primary text-sm" @click="emit('retry')">
        Try again
      </button>
    </div>
    <p v-else-if="!summary" class="py-16 text-center text-sm text-muted">Loading…</p>
    <template v-else>
      <p class="text-sm text-slate-700">
        Total
        <span
          class="text-2xl font-bold tabular-nums"
          :class="total < 0 ? 'text-red-700' : 'text-primary-900'"
          data-places-total
          >{{ signed(total) }}</span
        >
      </p>

      <div class="mt-3 flex h-8 overflow-hidden rounded-lg bg-slate-100 sm:h-10" aria-hidden="true">
        <div
          v-for="p in places.filter((place) => share(place.amount) > 0)"
          :key="p.key"
          class="h-full border-r-2 border-white last:border-r-0"
          :class="p.bar"
          :style="{ width: `${share(p.amount)}%` }"
          :title="`${p.label}: ${signed(p.amount)}`"
        />
      </div>

      <ul class="mt-4 space-y-2.5">
        <li
          v-for="p in places"
          :key="p.key"
          class="flex items-center justify-between gap-3 text-sm"
          :data-place="p.key"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span class="size-3 shrink-0 rounded-sm" :class="p.dot" aria-hidden="true" />
            <span class="truncate font-medium text-slate-800">{{ p.label }}</span>
            <span class="text-xs text-muted tabular-nums">{{ Math.round(share(p.amount)) }}%</span>
          </span>
          <span
            class="shrink-0 font-bold tabular-nums"
            :class="
              p.amount < 0 ? 'text-red-700' : p.amount === 0 ? 'text-muted' : 'text-slate-900'
            "
            data-amount
            >{{ signed(p.amount) }}</span
          >
        </li>
      </ul>
      <p class="mt-4 text-xs text-muted">
        A deposit moves money from cash to bank and a withdrawal from bank to cash: the total stays
        the same.
      </p>
    </template>
  </ChartCard>
</template>
