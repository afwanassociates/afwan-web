<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchReceiptPaymentAccount } from '@/api/accounts'
import SummarySubTabs from '@/components/accounts/SummarySubTabs.vue'
import ReceiptPaymentStatement from '@/components/accounts/ReceiptPaymentStatement.vue'
import { usePageHeading } from '@/composables/usePageHeading'
import { addDays, businessToday, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { ReceiptPaymentAccount } from '@/types/accounts'

/**
 * Payment Report › Summary › Receipts & Payments Account (user, 2026-12-22): the accounts
 * team's Receipt & Payment Account sheet. All / This month / Last month, or any dates picked
 * by hand (user, 2026-12-30: `?from=&to=`, not month-wise); All shows the real dates,
 * first entry to last.
 */
const HEADING = {
  title: 'Payment Report',
  subtitle: 'Cash receipt and payment account, with the notes behind each line.',
}
usePageHeading(() => HEADING)

const route = useRoute()
const router = useRouter()
const fromId = useId()
const toId = useId()

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const thisMonth = () => businessToday().slice(0, 7)
const lastMonth = () => addDays(`${thisMonth()}-01`, -1).slice(0, 7)
const lastDayOf = (month: string) => {
  const [year, number] = month.split('-').map(Number) as [number, number]
  return `${month}-${String(new Date(Date.UTC(year, number, 0)).getUTCDate()).padStart(2, '0')}`
}
const wholeMonth = (month: string) => ({ from: `${month}-01`, to: lastDayOf(month) })
const ymd = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''

/** The dates shown; both empty for all dates. */
const range = computed(() => ({ from: ymd(route.query.from), to: ymd(route.query.to) }))
function setRange(changes: Partial<{ from: string; to: string }>) {
  const next = { ...range.value, ...changes }
  const query: Record<string, string> = {}
  if (next.from) query.from = next.from
  if (next.to) query.to = next.to
  router.replace({ query })
}
const from = computed({ get: () => range.value.from, set: (v: string) => setRange({ from: v }) })
const to = computed({ get: () => range.value.to, set: (v: string) => setRange({ to: v }) })

type Preset = 'all' | 'this_month' | 'last_month'
const PRESETS: { value: Preset; label: string; range: () => { from: string; to: string } }[] = [
  { value: 'all', label: 'All', range: () => ({ from: '', to: '' }) },
  { value: 'this_month', label: 'This month', range: () => wholeMonth(thisMonth()) },
  { value: 'last_month', label: 'Last month', range: () => wholeMonth(lastMonth()) },
]
/** The button in use, when the dates are exactly its period; none for other dates. */
const preset = computed<Preset | null>(() => {
  const { from, to } = range.value
  return PRESETS.find((p) => p.range().from === from && p.range().to === to)?.value ?? null
})

const account = shallowRef<ReceiptPaymentAccount | null>(null)
const loadError = ref<string | null>(null)
const loading = ref(false)
let request = 0

async function load() {
  const current = ++request
  loading.value = true
  loadError.value = null
  try {
    const result = await fetchReceiptPaymentAccount(range.value)
    if (current === request) account.value = result
  } catch (error) {
    if (current !== request || errorStatus(error) === 401) return
    loadError.value =
      errorStatus(error) === 422
        ? 'The “to” date must be on or after the “from” date.'
        : errorMessage(error, 'Could not load the account. Please try again.')
  } finally {
    if (current === request) loading.value = false
  }
}
watch(() => [range.value.from, range.value.to], load, { immediate: true })

/**
 * The "For …" line: "the Month of November 2026 (01-11-2026 – 30-11-2026)" for a whole month,
 * "the period …" for other dates, and, for all dates, first entry to last.
 */
const period = computed(() => {
  const { from, to } = range.value
  if (from && to) {
    const dates = `${toDisplayDate(from)} – ${toDisplayDate(to)}`
    const month = from.slice(0, 7)
    if (from === `${month}-01` && to === lastDayOf(month))
      return `the Month of ${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)} (${dates})`
    return from === to ? toDisplayDate(from) : `the period ${dates}`
  }
  if (from) return `the period from ${toDisplayDate(from)}`
  if (to) return `the period up to ${toDisplayDate(to)}`
  const dates = account.value
    ? [account.value.receipts, ...account.value.payments.heads]
        .flatMap((n) => n.entries.map((e) => e.date))
        .sort()
    : []
  return dates.length
    ? `the period ${toDisplayDate(dates[0]!)} – ${toDisplayDate(dates[dates.length - 1]!)}`
    : 'all dates'
})

const inputClass =
  'block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary-600'

function print() {
  window.print()
}
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <h1 class="sr-only">Receipts & Payments Account</h1>
    <SummarySubTabs />

    <div
      class="glass-card flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3 print:hidden"
      data-filters
    >
      <div
        role="group"
        aria-label="Period"
        class="grid w-full grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:flex sm:w-auto"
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
          @click="setRange(p.range())"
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
      <button type="button" class="btn btn-primary ml-auto text-sm" data-print @click="print">
        Print
      </button>
    </div>

    <div v-if="loadError" role="alert" class="glass-card mt-4 space-y-4 p-6 text-center" data-error>
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>

    <section
      v-else
      class="glass-card mt-4 p-4 sm:p-6 print:p-0 print:shadow-none"
      :class="{ 'opacity-60': loading && account }"
      aria-label="Cash receipt and payment account"
      :aria-busy="loading ? 'true' : 'false'"
      data-account-view
    >
      <ReceiptPaymentStatement v-if="account" :account="account" :period="period" />
      <p v-else class="py-16 text-center text-sm text-muted">Loading…</p>
    </section>
  </div>
</template>
