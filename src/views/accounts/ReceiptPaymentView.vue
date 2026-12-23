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
 * team's monthly Receipt & Payment Account sheet. One month picker (`?month=YYYY-MM`)
 * with All / This month / Last month; All shows the real dates, first entry to last.
 */
const HEADING = {
  title: 'Payment Report',
  subtitle: 'Cash receipt and payment account, with the notes behind each line.',
}
usePageHeading(() => HEADING)

const route = useRoute()
const router = useRouter()
const monthId = useId()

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

/** The month shown ('YYYY-MM'), or empty for all dates. */
const month = computed({
  get: () => {
    const value = route.query.month
    return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : ''
  },
  set: (value: string) => {
    router.replace({ query: /^\d{4}-\d{2}$/.test(value) ? { month: value } : {} })
  },
})

type Preset = 'all' | 'this_month' | 'last_month'
const PRESETS: { value: Preset; label: string; month: () => string }[] = [
  { value: 'all', label: 'All', month: () => '' },
  { value: 'this_month', label: 'This month', month: thisMonth },
  { value: 'last_month', label: 'Last month', month: lastMonth },
]

const range = computed(() =>
  month.value ? { from: `${month.value}-01`, to: lastDayOf(month.value) } : { from: '', to: '' },
)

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
    loadError.value = errorMessage(error, 'Could not load the account. Please try again.')
  } finally {
    if (current === request) loading.value = false
  }
}
watch(() => month.value, load, { immediate: true })

/** The "For …" line: "the Month of November 2026", or, for all dates, first entry to last. */
const period = computed(() => {
  if (month.value)
    // With its first and last day (user, 2026-12-23).
    return `the Month of ${MONTHS[Number(month.value.slice(5)) - 1]} ${month.value.slice(0, 4)} (${toDisplayDate(range.value.from)} – ${toDisplayDate(range.value.to)})`
  const dates = account.value
    ? [account.value.receipts, ...account.value.payments.heads]
        .flatMap((n) => n.entries.map((e) => e.date))
        .sort()
    : []
  return dates.length
    ? `the period ${toDisplayDate(dates[0]!)} – ${toDisplayDate(dates[dates.length - 1]!)}`
    : 'all dates'
})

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
            month === p.month()
              ? 'bg-primary-900 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          "
          :aria-pressed="month === p.month() ? 'true' : 'false'"
          :data-preset="p.value"
          @click="month = p.month()"
        >
          {{ p.label }}
        </button>
      </div>
      <div class="flex w-full items-center gap-2 sm:w-auto">
        <label :for="monthId" class="text-sm font-semibold whitespace-nowrap text-slate-700"
          >Month</label
        >
        <input
          :id="monthId"
          v-model.lazy="month"
          type="month"
          class="block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary-600"
          :class="month ? 'border-primary-700' : 'border-slate-300'"
          data-month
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
