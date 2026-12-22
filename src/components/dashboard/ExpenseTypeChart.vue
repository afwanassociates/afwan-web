<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fetchExpensesByType } from '@/api/accounts'
import ChartCard from '@/components/dashboard/ChartCard.vue'
import { formatMoney } from '@/lib/accounts'
import { barPercent } from '@/lib/dashboardCharts'
import { addDays, businessToday, datePresetRange } from '@/lib/dates'
import { errorMessage } from '@/lib/errors'
import type { ExpensesByType } from '@/types/accounts'

/** Chart 3 (user, 2026-12-21): what was spent per expense type, biggest first. */
type Period = 'this_month' | 'last_month' | 'all'
const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
]

function rangeOf(period: Period): { from?: string; to?: string } {
  const today = businessToday()
  const monthStart = datePresetRange('month', today).from
  if (period === 'this_month') return { from: monthStart, to: today }
  if (period === 'last_month') {
    const to = addDays(monthStart, -1)
    return { from: `${to.slice(0, 8)}01`, to }
  }
  return {}
}

const period = ref<Period>('all')
const result = ref<ExpensesByType | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)
let latest = 0

async function load() {
  const asked = ++latest
  loading.value = true
  error.value = null
  try {
    const data = await fetchExpensesByType(rangeOf(period.value))
    if (asked === latest) result.value = data
  } catch (e) {
    if (asked === latest) error.value = errorMessage(e, 'Could not load the expenses.')
  } finally {
    if (asked === latest) loading.value = false
  }
}
watch(period, load, { immediate: true })

const max = computed(() => Math.max(0, ...(result.value?.by_category ?? []).map((c) => c.amount)))
const share = (amount: number) =>
  result.value && result.value.amount > 0 ? Math.round((amount / result.value.amount) * 100) : 0
</script>

<template>
  <ChartCard
    heading-id="chart-expenses-heading"
    title="Expenses by type"
    subtitle="Approved expenses, the same as the Expenses page."
    data-chart="expenses"
  >
    <template #control>
      <div class="flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Expenses period">
        <button
          v-for="p in PERIODS"
          :key="p.value"
          type="button"
          class="rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm"
          :class="
            period === p.value
              ? 'bg-primary-900 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          "
          :aria-pressed="period === p.value ? 'true' : 'false'"
          :data-period="p.value"
          @click="period = p.value"
        >
          {{ p.label }}
        </button>
      </div>
    </template>

    <div v-if="error" role="alert" class="space-y-3">
      <p class="text-sm text-red-700">{{ error }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!result" class="py-16 text-center text-sm text-muted">Loading…</p>
    <div v-else :class="{ 'opacity-60': loading }" :aria-busy="loading">
      <p class="text-sm text-slate-700">
        Total spent
        <span class="text-lg font-bold text-primary-900 tabular-nums" data-expense-total
          >৳ {{ formatMoney(result.amount) }}</span
        >
      </p>
      <p
        v-if="result.by_category.length === 0"
        class="py-12 text-center text-sm text-muted"
        data-empty
      >
        No expenses in this period.
      </p>
      <ul v-else class="mt-3 space-y-2.5">
        <li v-for="c in result.by_category" :key="c.category" data-expense-type>
          <div class="flex items-baseline justify-between gap-3 text-xs sm:text-sm">
            <span class="min-w-0 truncate font-medium text-slate-800" :title="c.label">{{
              c.label
            }}</span>
            <span class="shrink-0 tabular-nums text-slate-700">
              <span class="font-semibold text-slate-900">৳ {{ formatMoney(c.amount) }}</span>
              <span class="ml-1 text-muted">{{ share(c.amount) }}%</span>
            </span>
          </div>
          <div class="mt-1 h-2.5 rounded-full bg-slate-100" aria-hidden="true">
            <div
              class="h-full rounded-full bg-orange-400"
              :style="{ width: `${barPercent(c.amount, max)}%` }"
            />
          </div>
        </li>
      </ul>
    </div>
  </ChartCard>
</template>
