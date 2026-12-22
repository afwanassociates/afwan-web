<script setup lang="ts">
import { computed } from 'vue'
import ChartCard from '@/components/dashboard/ChartCard.vue'
import { activePassportCount } from '@/lib/companyReport'
import { barPercent } from '@/lib/dashboardCharts'
import type { SummaryCounts } from '@/types/report'

/**
 * Chart 5 (user, 2026-12-21): the passport summary as bars, step by step, so the drop between
 * two steps shows where passports wait. Since the Passport summary cards were removed (user,
 * 2026-12-21) it is the dashboard's only place for these counts.
 */
const props = defineProps<{ summary: SummaryCounts | null }>()

type Kind = 'total' | 'step' | 'returned'
interface Row {
  key: string
  label: string
  bar: string
  kind: Kind
  /** null: the API did not send it (an older version), so the row is left out. */
  count: (s: SummaryCounts) => number | null
}
/**
 * Total first, then Left over, the steps, Returned, and Total process with returned (user,
 * 2026-12-21).
 */
const ROWS: Row[] = [
  {
    key: 'total',
    label: 'Total',
    bar: 'bg-primary-700',
    kind: 'total',
    count: activePassportCount,
  },
  {
    key: 'left_over',
    label: 'Left over',
    bar: 'bg-slate-400',
    kind: 'step',
    count: (s) => s.left_over ?? null,
  },
  {
    key: 'ready_for_medical',
    label: 'Ready for medical',
    bar: 'bg-teal-500',
    kind: 'step',
    count: (s) => s.ready_for_medical,
  },
  {
    key: 'medical_pending',
    label: 'Medical slip',
    bar: 'bg-amber-400',
    kind: 'step',
    count: (s) => s.medical_pending,
  },
  {
    key: 'medical_fit',
    label: 'Medical fit',
    bar: 'bg-green-500',
    kind: 'step',
    count: (s) => s.medical_fit,
  },
  {
    key: 'calling_done',
    label: 'Calling',
    bar: 'bg-sky-500',
    kind: 'step',
    count: (s) => s.calling_done,
  },
  {
    key: 'visa_done',
    label: 'Visa',
    bar: 'bg-indigo-500',
    kind: 'step',
    count: (s) => s.visa_done,
  },
  {
    key: 'bmet_done',
    label: 'BMET',
    bar: 'bg-violet-500',
    kind: 'step',
    count: (s) => s.bmet_done,
  },
  {
    key: 'flight_done',
    label: 'Flight done',
    bar: 'bg-emerald-600',
    kind: 'step',
    count: (s) => s.flight_done,
  },
  {
    key: 'returned',
    label: 'Returned',
    bar: 'bg-red-500',
    kind: 'returned',
    count: (s) => s.returned,
  },
  {
    key: 'with_returned',
    label: 'Total process with returned',
    bar: 'bg-primary-900',
    kind: 'total',
    count: (s) => s.total,
  },
]

const rows = computed(() => {
  const s = props.summary
  if (!s) return []
  return ROWS.flatMap((row) => {
    const count = row.count(s)
    return count === null ? [] : [{ ...row, value: count }]
  })
})
const max = computed(() => Math.max(0, ...rows.value.map((r) => r.value)))
const formatCount = (value: number) => value.toLocaleString('en-IN')
</script>

<template>
  <ChartCard
    heading-id="chart-pipeline-heading"
    title="Passport pipeline"
    subtitle="Total: returned passports left out. Left over: waiting for an agent. Ready for medical and Medical slip: there now. Medical fit onward: reached the step (returned passports too)."
    data-chart="pipeline"
  >
    <p v-if="!summary" class="py-12 text-center text-sm text-muted">Loading…</p>
    <ul v-else class="space-y-2">
      <li
        v-for="row in rows"
        :key="row.key"
        class="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-2 text-xs sm:grid-cols-[11rem_1fr_4.5rem] sm:gap-3 sm:text-sm"
        :class="{
          'border-b border-slate-200 pb-2': row.key === 'total',
          'border-t border-slate-200 pt-2': row.key === 'with_returned',
        }"
        :data-step="row.key"
      >
        <span
          class="leading-tight"
          :class="
            row.kind === 'total'
              ? 'font-bold text-primary-900'
              : row.kind === 'returned'
                ? 'font-medium text-red-800'
                : 'font-medium text-slate-800'
          "
          >{{ row.label }}</span
        >
        <div class="h-4 rounded bg-slate-100 sm:h-5" aria-hidden="true">
          <div
            class="h-full rounded"
            :class="row.bar"
            :style="{ width: `${barPercent(row.value, max)}%` }"
          />
        </div>
        <span
          class="text-right font-bold tabular-nums"
          :class="row.kind === 'total' ? 'text-primary-900' : 'text-slate-900'"
          data-count
          >{{ formatCount(row.value) }}</span
        >
      </li>
    </ul>
  </ChartCard>
</template>
