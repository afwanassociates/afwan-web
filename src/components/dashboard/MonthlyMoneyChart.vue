<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { fetchMonthlyMoney } from '@/api/accounts'
import ChartCard from '@/components/dashboard/ChartCard.vue'
import { formatMoney } from '@/lib/accounts'
import { barPercent, monthLabel, shortTaka } from '@/lib/dashboardCharts'
import { errorMessage } from '@/lib/errors'
import type { MonthlyMoney } from '@/types/accounts'

/**
 * Chart 1 (user, 2026-12-21): money in and out for each of the last 12 months, with the money
 * left (cash, bank and mobile banking) at each month's end as a line.
 */
const months = ref<MonthlyMoney[] | null>(null)
const error = ref<string | null>(null)
const scroller = ref<HTMLElement | null>(null)

async function load() {
  error.value = null
  try {
    months.value = await fetchMonthlyMoney()
    // On a phone the chart scrolls sideways: open it on the newest months.
    await nextTick()
    if (scroller.value) scroller.value.scrollLeft = scroller.value.scrollWidth
  } catch (e) {
    error.value = errorMessage(e, 'Could not load money in and out.')
  }
}
load()

const max = computed(() =>
  Math.max(1, ...(months.value ?? []).flatMap((m) => [m.in, m.out, Math.max(0, m.balance)])),
)
const totals = computed(() => ({
  in: (months.value ?? []).reduce((sum, m) => sum + m.in, 0),
  out: (months.value ?? []).reduce((sum, m) => sum + m.out, 0),
  left: (months.value ?? []).slice(-1)[0]?.balance ?? 0,
}))
/** The axis: four lines at a quarter, half, three quarters and the top. */
const ticks = computed(() => [1, 0.75, 0.5, 0.25].map((share) => share * max.value))

/** The money-left line, in a 0–100 box per side (the bars use the same scale). */
const linePoints = computed(() =>
  (months.value ?? [])
    .map((m, i, all) => {
      const x = ((i + 0.5) / all.length) * 100
      const y = 100 - barPercent(Math.max(0, m.balance), max.value)
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' '),
)
</script>

<template>
  <ChartCard
    heading-id="chart-monthly-heading"
    title="Money in vs money out"
    subtitle="Last 12 months, approved entries. Deposits and withdrawals only move money, so they are left out."
    data-chart="monthly"
  >
    <div v-if="error" role="alert" class="space-y-3">
      <p class="text-sm text-red-700">{{ error }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!months" class="py-16 text-center text-sm text-muted">Loading…</p>
    <template v-else>
      <dl class="grid grid-cols-3 gap-2 text-center text-xs sm:text-sm">
        <div class="rounded-lg bg-emerald-50 px-2 py-2 text-emerald-900">
          <dt class="font-semibold opacity-80">In (12 months)</dt>
          <dd class="mt-0.5 font-bold break-words tabular-nums" data-total="in">
            ৳ {{ formatMoney(totals.in) }}
          </dd>
        </div>
        <div class="rounded-lg bg-rose-50 px-2 py-2 text-rose-900">
          <dt class="font-semibold opacity-80">Out (12 months)</dt>
          <dd class="mt-0.5 font-bold break-words tabular-nums" data-total="out">
            ৳ {{ formatMoney(totals.out) }}
          </dd>
        </div>
        <div class="rounded-lg bg-primary-50 px-2 py-2 text-primary-900">
          <dt class="font-semibold opacity-80">Money left now</dt>
          <dd class="mt-0.5 font-bold break-words tabular-nums" data-total="left">
            ৳ {{ formatMoney(totals.left) }}
          </dd>
        </div>
      </dl>

      <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700" aria-hidden="true">
        <li class="flex items-center gap-1.5">
          <span class="size-3 rounded-sm bg-emerald-500" />In
        </li>
        <li class="flex items-center gap-1.5"><span class="size-3 rounded-sm bg-rose-400" />Out</li>
        <li class="flex items-center gap-1.5">
          <span class="h-0.5 w-4 rounded bg-primary-700" />Money left at month end
        </li>
      </ul>

      <!-- On a phone the 12 months scroll sideways. -->
      <div
        ref="scroller"
        class="-mx-4 mt-2 overflow-x-auto px-4 pt-3 sm:mx-0 sm:px-0"
        aria-hidden="true"
      >
        <div class="flex min-w-[30rem]">
          <div class="relative h-48 w-11 shrink-0 text-right text-[0.65rem] text-muted sm:h-56">
            <span
              v-for="tick in ticks"
              :key="tick"
              class="absolute right-1.5 translate-y-1/2 tabular-nums"
              :style="{ bottom: `${(tick / ticks[0]!) * 100}%` }"
              >{{ shortTaka(tick) }}</span
            >
          </div>
          <div class="min-w-0 flex-1">
            <div class="relative h-48 border-b border-l border-slate-300 sm:h-56">
              <div
                v-for="tick in ticks"
                :key="tick"
                class="absolute inset-x-0 border-t border-dashed border-slate-200"
                :style="{ bottom: `${(tick / ticks[0]!) * 100}%` }"
              />
              <div class="absolute inset-0 grid grid-cols-12">
                <div
                  v-for="m in months"
                  :key="m.month"
                  class="flex items-end justify-center gap-0.5 px-0.5"
                  :data-month="m.month"
                >
                  <div
                    class="w-[38%] max-w-4 rounded-t bg-emerald-500"
                    :style="{ height: `${barPercent(m.in, max)}%` }"
                    :title="`${monthLabel(m.month)} in: ৳ ${formatMoney(m.in)}`"
                  />
                  <div
                    class="w-[38%] max-w-4 rounded-t bg-rose-400"
                    :style="{ height: `${barPercent(m.out, max)}%` }"
                    :title="`${monthLabel(m.month)} out: ৳ ${formatMoney(m.out)}`"
                  />
                </div>
              </div>
              <svg
                class="pointer-events-none absolute inset-0 size-full overflow-visible"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                <polyline
                  :points="linePoints"
                  fill="none"
                  class="stroke-primary-700"
                  stroke-width="2"
                  stroke-linejoin="round"
                  vector-effect="non-scaling-stroke"
                />
              </svg>
              <span
                v-for="(m, i) in months"
                :key="`dot-${m.month}`"
                class="absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-white bg-primary-700"
                :style="{
                  left: `${((i + 0.5) / months.length) * 100}%`,
                  bottom: `${barPercent(Math.max(0, m.balance), max)}%`,
                }"
                :title="`${monthLabel(m.month)} money left: ৳ ${formatMoney(m.balance)}`"
              />
            </div>
            <div
              class="grid grid-cols-12 pt-1 text-center text-[0.65rem] leading-tight text-slate-600 sm:text-xs"
            >
              <span v-for="(m, i) in months" :key="`label-${m.month}`">
                {{ monthLabel(m.month).split(' ')[0] }}
                <!-- The year under the first month and every January. -->
                <span
                  v-if="i === 0 || m.month.endsWith('-01')"
                  class="block text-[0.6rem] text-muted"
                  >20{{ m.month.slice(2, 4) }}</span
                >
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- The same numbers for screen readers. -->
      <table class="sr-only">
        <caption>
          Money in, out and left per month
        </caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">In</th>
            <th scope="col">Out</th>
            <th scope="col">Money left</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in months" :key="`row-${m.month}`" data-month-row>
            <th scope="row">{{ monthLabel(m.month) }}</th>
            <td>{{ formatMoney(m.in) }}</td>
            <td>{{ formatMoney(m.out) }}</td>
            <td>{{ formatMoney(m.balance) }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </ChartCard>
</template>
