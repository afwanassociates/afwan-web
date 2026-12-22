<script setup lang="ts">
import { computed } from 'vue'
import ChartCard from '@/components/dashboard/ChartCard.vue'
import { formatMoney } from '@/lib/accounts'
import { barPercent } from '@/lib/dashboardCharts'
import type { FinanceSummary } from '@/types/accounts'

/**
 * Chart A (user, 2026-12-21): where the money went. The money received as one bar, each kind of
 * payment taken away like stairs going down, and the money left at the bottom. Approved entries
 * up to today; deposits and withdrawals only move money, so they are not here.
 */
const props = defineProps<{ summary: FinanceSummary | null; failed?: boolean }>()
const emit = defineEmits<{ retry: [] }>()

type Kind = 'in' | 'out' | 'left'
interface Step {
  key: string
  label: string
  kind: Kind
  amount: number
  /** Where the bar starts and how long it is, in percent of the biggest amount. */
  start: number
  width: number
}

const steps = computed<Step[]>(() => {
  const s = props.summary
  if (!s) return []
  const parts = s.paid_breakdown
  const named = [
    {
      key: 'malaysia_agent_payments',
      label: 'Malaysia agents',
      amount: parts.malaysia_agent_payments ?? 0,
    },
    { key: 'expenses', label: 'Expenses', amount: parts.expenses },
    { key: 'agent_payments', label: 'Recruitment agents', amount: parts.agent_payments ?? 0 },
    { key: 'refunds', label: 'Refunds', amount: parts.refunds },
    { key: 'owner_loans', label: 'Owner loans', amount: parts.owner_loans },
  ]
  // Anything paid that is none of these (so the stairs always add up to the total paid).
  const other = s.total_paid - named.reduce((sum, p) => sum + p.amount, 0)
  if (other > 0.005) named.push({ key: 'other', label: 'Other payments', amount: other })
  // Biggest first; the zero ones still show, so nothing looks missing.
  named.sort((a, b) => b.amount - a.amount)

  const top = s.opening_balance + s.total_received
  const max = Math.max(top, s.total_paid, 1)
  const at = (value: number) => (Math.max(0, value) / max) * 100

  const rows: Step[] = []
  if (s.opening_balance > 0.005)
    rows.push({
      key: 'opening',
      label: 'Opening balance',
      kind: 'in',
      amount: s.opening_balance,
      start: 0,
      width: barPercent(s.opening_balance, max),
    })
  rows.push({
    key: 'received',
    label: 'Received',
    kind: 'in',
    amount: s.total_received,
    start: at(s.opening_balance),
    width: barPercent(s.total_received, max),
  })
  let running = top
  for (const part of named) {
    running -= part.amount
    rows.push({
      key: part.key,
      label: part.label,
      kind: 'out',
      amount: part.amount,
      start: at(running),
      width: barPercent(part.amount, max),
    })
  }
  rows.push({
    key: 'left',
    label: 'Money left',
    kind: 'left',
    amount: running,
    start: 0,
    width: barPercent(running, max),
  })
  return rows
})

const BAR: Record<Kind, string> = {
  in: 'bg-emerald-500',
  out: 'bg-rose-400',
  left: 'bg-primary-700',
}
const share = (amount: number) =>
  props.summary && props.summary.total_paid > 0
    ? Math.round((amount / props.summary.total_paid) * 100)
    : 0
</script>

<template>
  <ChartCard
    heading-id="chart-flow-heading"
    title="Where the money went"
    subtitle="Approved entries up to today. Received includes owner money, so this is money, not profit."
    data-chart="flow"
  >
    <div v-if="failed" role="alert" class="space-y-3">
      <p class="text-sm text-red-700">Could not load the money summary.</p>
      <button type="button" class="btn btn-primary text-sm" @click="emit('retry')">
        Try again
      </button>
    </div>
    <p v-else-if="!summary" class="py-16 text-center text-sm text-muted">Loading…</p>
    <template v-else>
      <ul class="space-y-1.5">
        <li
          v-for="step in steps"
          :key="step.key"
          class="grid grid-cols-[8.75rem_1fr] items-center gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[9.5rem_1fr_10.5rem] sm:text-sm"
          :class="{ 'mt-2 border-t border-slate-200 pt-2': step.kind === 'left' }"
          :data-flow="step.key"
        >
          <span
            class="truncate"
            :class="step.kind === 'out' ? 'text-slate-700' : 'font-bold text-primary-900'"
            :title="step.label"
            >{{ step.kind === 'out' ? '− ' : step.kind === 'left' ? '= ' : ''
            }}{{ step.label }}</span
          >
          <div class="relative h-4 rounded bg-slate-100 sm:h-5" aria-hidden="true">
            <div
              class="absolute inset-y-0 rounded"
              :class="BAR[step.kind]"
              :style="{ left: `${step.start}%`, width: `${step.width}%` }"
            />
          </div>
          <span
            class="col-start-2 text-right whitespace-nowrap tabular-nums sm:col-start-auto"
            :class="
              step.kind === 'out'
                ? 'text-rose-800'
                : step.kind === 'left'
                  ? 'font-bold text-primary-900'
                  : 'font-bold text-emerald-800'
            "
            data-amount
          >
            {{ step.kind === 'out' ? '−' : '' }}৳ {{ formatMoney(step.amount) }}
            <span v-if="step.kind === 'out'" class="ml-1 text-muted"
              >{{ share(step.amount) }}%</span
            >
          </span>
        </li>
      </ul>
      <p class="mt-3 text-xs text-muted">
        Paid in all:
        <span class="font-semibold text-rose-800 tabular-nums" data-paid-total
          >৳ {{ formatMoney(summary.total_paid) }}</span
        >. Deposits and withdrawals only move money between cash and bank, so they are not here.
      </p>
    </template>
  </ChartCard>
</template>
