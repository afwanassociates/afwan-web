<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'
import { fetchCashSummary } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { addDays, businessToday, datePresetRange, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { CashSummary } from '@/types/accounts'

/**
 * Cash Management › Summary (user, 2026-12-24), for the whole accounts team: how many money
 * receipts, payment receipts and deposit / withdrawal receipts there are in a period (approved
 * with their amount, pending, returned), then the money as of today (what was the bar on top of
 * Cash Management). The period is in the URL: All by default, Today, This month, Last month or
 * picked dates.
 */
const route = useRoute()
const router = useRouter()
const fromId = useId()
const toId = useId()

const ymd = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''

type Preset = 'all' | 'today' | 'this_month' | 'last_month'
const PRESETS: { value: Preset; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'today', label: 'Today' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
]
function presetRange(value: Preset): { from: string; to: string } {
  const today = businessToday()
  if (value === 'today') return { from: today, to: today }
  const monthStart = datePresetRange('month', today).from
  if (value === 'this_month') return { from: monthStart, to: today }
  if (value === 'last_month') {
    const to = addDays(monthStart, -1)
    return { from: `${to.slice(0, 8)}01`, to }
  }
  return { from: '', to: '' }
}

/** The button in use: none while dates are picked by hand; All when nothing is chosen. */
const preset = computed<Preset | null>(() => {
  if (ymd(route.query.from) || ymd(route.query.to)) return null
  return PRESETS.find((p) => p.value === route.query.period)?.value ?? 'all'
})
const range = computed(() =>
  preset.value
    ? presetRange(preset.value)
    : { from: ymd(route.query.from), to: ymd(route.query.to) },
)
function choose(value: Preset) {
  router.replace({ query: value === 'all' ? {} : { period: value } })
}
function setRange(changes: Partial<{ from: string; to: string }>) {
  const next = { ...range.value, ...changes }
  const query: LocationQuery = {}
  if (next.from) query.from = next.from
  if (next.to) query.to = next.to
  router.replace({ query })
}
const from = computed({ get: () => range.value.from, set: (v: string) => setRange({ from: v }) })
const to = computed({ get: () => range.value.to, set: (v: string) => setRange({ to: v }) })

const period = computed(() => {
  const { from: f, to: t } = range.value
  if (!f && !t) return 'All dates'
  if (f === t) return toDisplayDate(f)
  if (!f) return `Up to ${toDisplayDate(t)}`
  if (!t) return `From ${toDisplayDate(f)}`
  return `${toDisplayDate(f)} – ${toDisplayDate(t)}`
})

const summary = shallowRef<CashSummary | null>(null)
const loadError = ref<string | null>(null)
const loading = ref(false)
let request = 0

async function load() {
  const current = ++request
  loading.value = true
  loadError.value = null
  try {
    const result = await fetchCashSummary(range.value)
    if (current === request) summary.value = result
  } catch (error) {
    if (current !== request || errorStatus(error) === 401) return
    loadError.value =
      errorStatus(error) === 422
        ? 'The “to” date must be on or after the “from” date.'
        : errorMessage(error, 'Could not load the summary. Please try again.')
  } finally {
    if (current === request) loading.value = false
  }
}
watch(() => [range.value.from, range.value.to], load, { immediate: true })

/** The three kinds, in the order of the tabs, each with its colour mark. */
const KINDS = [
  { key: 'receipts', label: 'Money Receipts', note: 'Cash Receive', mark: 'bg-green-600' },
  { key: 'payments', label: 'Payment Receipts', note: 'Cash Payment', mark: 'bg-orange-500' },
  {
    key: 'transfers',
    label: 'Deposit / Withdrawal Receipts',
    note: 'Deposit / Withdrawal',
    mark: 'bg-blue-600',
  },
] as const

const money = (value: number) => `৳ ${formatMoney(value)}`
/** Each part's share of the payments, for its bar (0–100). */
function share(value: number): number {
  const total = paymentParts.value.reduce((sum, [, v]) => sum + v, 0)
  return total > 0 ? Math.round((value / total) * 1000) / 10 : 0
}

const inputClass =
  'block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary-600'

/**
 * What the period's approved payments were for, shown on the Payment Receipts card (user,
 * 2026-12-24: moved there from a Total paid card).
 */
const paymentParts = computed<[string, number][]>(() => {
  const b = summary.value?.payments_breakdown
  if (!b) return []
  return [
    ['Expenses', b.expenses],
    ['Refunds', b.refunds],
    ['Owner loans', b.owner_loans],
    ['Recruitment Agent payments', b.agent_payments ?? 0],
    ['Malaysia Agent payments', b.malaysia_agent_payments ?? 0],
  ]
})

/** Taka with a minus sign in front of a negative amount. */
function taka(amount: number): string {
  return `${amount < 0 ? '−' : ''}৳ ${formatMoney(Math.abs(amount))}`
}
</script>

<template>
  <div>
    <h2 class="text-lg font-bold text-primary-900">Summary</h2>

    <!-- Today's opening cash on top: today's figure, whatever period is picked below. -->
    <section
      class="mt-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-3 rounded-2xl bg-gradient-to-br from-primary-700 to-primary-900 px-5 py-5 text-white shadow-md sm:px-6"
      aria-labelledby="cash-summary-opening"
      data-opening-cash
    >
      <div class="min-w-0">
        <h3
          id="cash-summary-opening"
          class="text-xs font-semibold tracking-wider text-primary-100 uppercase"
        >
          Today's opening cash
        </h3>
        <p
          v-if="summary"
          class="mt-1 text-3xl font-bold tabular-nums sm:text-4xl"
          data-opening-today
        >
          {{ taka(summary.money.opening_today) }}
        </p>
        <p v-else class="mt-1 text-3xl font-bold text-primary-300">…</p>
      </div>
      <div class="text-sm text-primary-100 sm:text-right">
        <p>Cash in hand + bank + mobile banking</p>
        <p v-if="summary?.money.opening_date" class="text-xs text-primary-200" data-opening>
          Starting {{ taka(summary.money.opening_balance) }} on
          {{ toDisplayDate(summary.money.opening_date) }}
        </p>
      </div>
    </section>

    <div class="glass-card mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3" data-filters>
      <div
        role="group"
        aria-label="Period"
        class="grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:flex sm:w-auto"
      >
        <button
          v-for="p in PRESETS"
          :key="p.value"
          type="button"
          class="rounded-lg px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
          :class="
            preset === p.value
              ? 'bg-primary-900 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          "
          :aria-pressed="preset === p.value ? 'true' : 'false'"
          :data-preset="p.value"
          @click="choose(p.value)"
        >
          {{ p.label }}
        </button>
      </div>
      <div class="flex w-full items-center gap-2 sm:w-auto">
        <label :for="fromId" class="sr-only">From</label>
        <input
          :id="fromId"
          v-model.lazy="from"
          type="date"
          :class="[inputClass, preset ? 'border-slate-300' : 'border-primary-700']"
          data-from
        />
        <span class="text-sm text-muted" aria-hidden="true">to</span>
        <label :for="toId" class="sr-only">To</label>
        <input
          :id="toId"
          v-model.lazy="to"
          type="date"
          :class="[inputClass, preset ? 'border-slate-300' : 'border-primary-700']"
          data-to
        />
      </div>
    </div>

    <div v-if="loadError" role="alert" class="glass-card mt-4 space-y-4 p-6 text-center" data-error>
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>

    <template v-else>
      <!-- The three kinds in one table: a row each (a small card each on a phone). -->
      <section
        class="glass-card mt-4 overflow-hidden"
        :class="{ 'opacity-60': loading && summary }"
        :aria-busy="loading ? 'true' : 'false'"
        aria-labelledby="cash-summary-counts"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-3">
          <h3 id="cash-summary-counts" class="text-base font-bold text-primary-900">Receipts</h3>
          <span
            class="rounded-full bg-primary-50 px-3 py-1 text-xs font-semibold text-primary-800"
            data-period
            >{{ period }}</span
          >
        </div>
        <div
          class="hidden grid-cols-[minmax(0,2.2fr)_repeat(4,minmax(0,1fr))] gap-4 border-y border-slate-200 bg-slate-50 px-5 py-2 text-xs font-semibold tracking-wide text-slate-500 uppercase md:grid"
          aria-hidden="true"
        >
          <span>Receipt</span>
          <span class="text-right">Approved</span>
          <span class="text-right">Approved amount</span>
          <span class="text-right">Pending approval</span>
          <span class="text-right">Returned</span>
        </div>
        <div
          v-for="kind in KINDS"
          :key="kind.key"
          class="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 px-5 py-4 first-of-type:border-t-0 md:grid-cols-[minmax(0,2.2fr)_repeat(4,minmax(0,1fr))] md:items-center"
          :data-kind="kind.key"
        >
          <div class="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
            <span class="h-9 w-1.5 shrink-0 rounded-full" :class="kind.mark" aria-hidden="true" />
            <div class="min-w-0">
              <h4 class="font-semibold text-ink">{{ kind.label }}</h4>
              <p class="text-xs text-muted">{{ kind.note }}</p>
            </div>
          </div>
          <template v-if="summary">
            <div class="md:text-right">
              <span class="block text-xs text-muted md:hidden">Approved</span>
              <span class="text-2xl font-bold text-ink tabular-nums" data-approved-count>{{
                summary[kind.key].approved.count
              }}</span>
            </div>
            <div class="md:text-right">
              <span class="block text-xs text-muted md:hidden">Approved amount</span>
              <span
                class="font-semibold whitespace-nowrap text-ink tabular-nums"
                data-approved-amount
                >{{ money(summary[kind.key].approved.amount) }}</span
              >
            </div>
            <div class="md:text-right" data-pending>
              <span class="block text-xs text-muted md:hidden">Pending approval</span>
              <span
                class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums"
                :class="
                  summary[kind.key].pending.count
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-slate-100 text-slate-500'
                "
                data-value
                >{{ summary[kind.key].pending.count }} ·
                {{ money(summary[kind.key].pending.amount) }}</span
              >
            </div>
            <div class="md:text-right" data-returned>
              <span class="block text-xs text-muted md:hidden">Returned</span>
              <span
                class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums"
                :class="
                  summary[kind.key].returned.count
                    ? 'bg-red-100 text-red-800'
                    : 'bg-slate-100 text-slate-500'
                "
                data-value
                >{{ summary[kind.key].returned.count }} ·
                {{ money(summary[kind.key].returned.amount) }}</span
              >
            </div>
          </template>
          <p v-else class="col-span-2 text-2xl font-bold text-slate-300 md:col-span-4">…</p>
        </div>
      </section>

      <!-- What the period's approved payments were for: a tile each, with its share. -->
      <section
        v-if="paymentParts.length"
        class="glass-card mt-4 px-5 py-4"
        :class="{ 'opacity-60': loading }"
        aria-labelledby="cash-summary-parts"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 id="cash-summary-parts" class="text-base font-bold text-primary-900">
            What the payments were for
          </h3>
          <span class="text-xs text-muted">Approved payment receipts · {{ period }}</span>
        </div>
        <dl class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-payment-parts>
          <div
            v-for="[name, value] in paymentParts"
            :key="name"
            class="min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-3"
            data-part
          >
            <dt class="text-xs font-semibold text-slate-600">{{ name }}</dt>
            <dd class="mt-1 text-lg font-bold whitespace-nowrap text-ink tabular-nums">
              {{ money(value) }}
            </dd>
            <dd class="mt-2" aria-hidden="true">
              <span class="block h-1.5 overflow-hidden rounded-full bg-slate-100">
                <span
                  class="block h-full rounded-full bg-orange-500"
                  :style="{ width: `${share(value)}%` }"
                />
              </span>
              <span class="mt-1 block text-[11px] text-muted tabular-nums"
                >{{ share(value) }}% of payments</span
              >
            </dd>
          </div>
        </dl>
      </section>
    </template>
  </div>
</template>
