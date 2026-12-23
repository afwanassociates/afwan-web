<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import {
  RouterLink,
  useRoute,
  useRouter,
  type LocationQuery,
  type RouteLocationRaw,
} from 'vue-router'
import { fetchPaymentSummary } from '@/api/accounts'
import SummarySubTabs from '@/components/accounts/SummarySubTabs.vue'
import { usePageHeading } from '@/composables/usePageHeading'
import { formatMoney } from '@/lib/accounts'
import { addDays, businessToday, datePresetRange, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { can } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import type { PaymentSummary } from '@/types/accounts'

/**
 * Payment Report › Summary (user, 2026-12-19): their paper "Financial summary report": boxes
 * of received / paid / remaining by cash, bank, mobile banking (its own column, not on the
 * sheet) and total, for a period (the only
 * filter, in the URL): all dates by default, Today, Last week, Last month or picked dates.
 * Without the sheet's company heading and signature lines. Approved entries only.
 */
const HEADING = {
  title: 'Payment Report',
  subtitle: 'Money received, paid and remaining, by cash, bank and mobile banking.',
}
usePageHeading(() => HEADING)

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const fromId = useId()
const toId = useId()

const ymd = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''

/** One-click periods (user, 2026-12-19). Last week: Saturday to Friday, as weeks run here. */
type Preset = 'all' | 'today' | 'last_week' | 'last_month'
const PRESETS: { value: Preset; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'today', label: 'Today' },
  { value: 'last_week', label: 'Last week' },
  { value: 'last_month', label: 'Last month' },
]
function presetRange(value: Preset): { from: string; to: string } {
  const today = businessToday()
  if (value === 'today') return { from: today, to: today }
  if (value === 'last_week') {
    const thisWeek = datePresetRange('week', today).from
    return { from: addDays(thisWeek, -7), to: addDays(thisWeek, -1) }
  }
  if (value === 'last_month') {
    const to = addDays(datePresetRange('month', today).from, -1)
    return { from: `${to.slice(0, 8)}01`, to }
  }
  return { from: '', to: '' }
}

/** The button in use: none while the dates are picked by hand; All when nothing is chosen. */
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
  const { from, to } = range.value
  if (!from && !to) return 'All dates'
  if (from === to) return toDisplayDate(from)
  if (!from) return `Up to ${toDisplayDate(to)}`
  if (!to) return `From ${toDisplayDate(from)}`
  return `${toDisplayDate(from)} – ${toDisplayDate(to)}`
})

const summary = shallowRef<PaymentSummary | null>(null)
const loadError = ref<string | null>(null)
const loading = ref(false)
let request = 0

async function load() {
  const current = ++request
  loading.value = true
  loadError.value = null
  try {
    const result = await fetchPaymentSummary(range.value)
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

type Account = 'cash' | 'bank' | 'mobile_banking' | 'total'
const GREEN = 'border-l-green-700 text-green-800'
const BLUE = 'border-l-blue-700 text-blue-800'
const ORANGE = 'border-l-orange-600 text-orange-700'
/** The total of each row, filled so it stands out. */
const TOTAL_FILL = {
  received: 'bg-green-50',
  paid: 'bg-orange-50',
  remaining: 'bg-green-100',
}
const VIOLET = 'border-l-violet-600 text-violet-800'
const NAVY = 'border-l-indigo-900 text-indigo-900'
/** The sheet's boxes, in its order and colours, with mobile banking before each total. */
const BOXES: {
  label: string
  account: Account
  field: 'received' | 'paid' | 'remaining'
  tone: string
}[] = [
  { label: 'Total cash received', account: 'cash', field: 'received', tone: GREEN },
  { label: 'Total bank received', account: 'bank', field: 'received', tone: BLUE },
  {
    label: 'Total mobile banking received',
    account: 'mobile_banking',
    field: 'received',
    tone: VIOLET,
  },
  { label: 'Total received amount', account: 'total', field: 'received', tone: GREEN },
  { label: 'Paid from cash', account: 'cash', field: 'paid', tone: ORANGE },
  { label: 'Paid from bank', account: 'bank', field: 'paid', tone: BLUE },
  { label: 'Paid from mobile banking', account: 'mobile_banking', field: 'paid', tone: VIOLET },
  { label: 'Total paid amount', account: 'total', field: 'paid', tone: ORANGE },
  { label: 'Remaining cash balance', account: 'cash', field: 'remaining', tone: NAVY },
  { label: 'Remaining bank balance', account: 'bank', field: 'remaining', tone: NAVY },
  {
    label: 'Remaining mobile banking balance',
    account: 'mobile_banking',
    field: 'remaining',
    tone: VIOLET,
  },
  { label: 'Remaining total balance', account: 'total', field: 'remaining', tone: GREEN },
]

/**
 * Each box opens the entries behind it, for the same period (user, 2026-12-23): received →
 * approved cash receipts, paid → approved cash payments (by that method; all for the totals),
 * remaining → that place's cash book (the All book for the total). Only for those who may open
 * Cash Management; for anyone else the boxes stay plain.
 */
const canOpenEntries = computed(() => can('accounts.cash'))
function boxLink(box: {
  account: Account
  field: 'received' | 'paid' | 'remaining'
}): RouteLocationRaw {
  const { from, to } = range.value
  const dates: LocationQuery = {}
  if (from) dates.from = from
  if (to) dates.to = to
  if (box.field === 'remaining') {
    const book = box.account === 'total' ? 'all' : box.account === 'cash' ? undefined : box.account
    return {
      name: 'accounts-cash-book',
      query: { ...(book ? { book } : {}), ...(from || to ? dates : { all: '1' }) },
    }
  }
  return {
    name: box.field === 'received' ? 'accounts-cash-receipts' : 'accounts-cash-payments',
    query: {
      status: 'approved',
      ...dates,
      ...(box.account === 'total' ? {} : { payment_method: box.account }),
    },
  }
}

const money = (value: number) => `${value < 0 ? '−' : ''}৳ ${formatMoney(Math.abs(value))}`

function print() {
  window.print()
}
const inputClass =
  'block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary-600'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <h1 class="sr-only">{{ HEADING.title }}</h1>
    <SummarySubTabs />

    <div
      class="glass-card flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3 print:hidden"
      data-filters
    >
      <div
        role="group"
        aria-label="Period"
        class="grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:flex sm:w-auto"
      >
        <button
          v-for="p in PRESETS"
          :key="p.value"
          type="button"
          class="rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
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
      :class="{ 'opacity-60': loading && summary }"
      aria-label="Financial summary"
      :aria-busy="loading ? 'true' : 'false'"
    >
      <dl
        class="grid gap-2 rounded-lg bg-slate-50 px-4 py-3 text-sm sm:grid-cols-3 print:grid-cols-3"
        data-sheet-info
      >
        <div>
          <dt class="inline font-semibold text-slate-600">Report Date:</dt>
          <dd class="ml-1 inline text-ink">{{ toDisplayDate(businessToday()) }}</dd>
        </div>
        <div>
          <dt class="inline font-semibold text-slate-600">Period:</dt>
          <dd class="ml-1 inline text-ink" data-period>{{ period }}</dd>
        </div>
        <div>
          <dt class="inline font-semibold text-slate-600">Prepared By:</dt>
          <dd class="ml-1 inline text-ink">{{ auth.user?.name }}</dd>
        </div>
      </dl>

      <dl
        class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 print:gap-2"
        data-boxes
      >
        <div
          v-for="(box, index) in BOXES"
          :key="box.label"
          class="relative min-w-0 rounded-r-lg border border-l-[6px] border-slate-200 px-4 py-4 shadow-sm print:shadow-none print:px-2 print:py-3 print:break-inside-avoid print:[print-color-adjust:exact]"
          :class="[
            box.tone,
            box.account === 'total' ? TOTAL_FILL[box.field] : 'bg-white',
            canOpenEntries
              ? 'transition-shadow focus-within:ring-2 focus-within:ring-primary-600 hover:shadow-md'
              : '',
          ]"
          :data-box="`${box.account}-${box.field}`"
        >
          <dt class="text-xs font-bold tracking-wide uppercase lg:min-h-8">
            {{ String(index + 1).padStart(2, '0') }} | {{ box.label }}
          </dt>
          <dd
            class="mt-2 text-xl font-bold break-words tabular-nums xl:text-2xl print:text-sm"
            :class="summary && summary[box.account][box.field] < 0 ? 'text-red-700' : 'text-ink'"
            data-value
          >
            {{ summary ? money(summary[box.account][box.field]) : '…' }}
          </dd>
          <template v-if="box.field === 'remaining' && summary">
            <dd class="mt-2 text-xs text-muted tabular-nums" data-opening>
              Opening {{ money(summary[box.account].opening) }}
            </dd>
            <dd
              v-if="summary[box.account].transfers"
              class="text-xs text-muted tabular-nums"
              data-transfers
            >
              Deposits / withdrawals {{ money(summary[box.account].transfers) }}
            </dd>
          </template>
          <dd v-if="canOpenEntries" class="mt-2 text-right print:hidden">
            <RouterLink
              :to="boxLink(box)"
              class="text-xs font-semibold text-primary-800 after:absolute after:inset-0 after:content-[''] hover:underline focus:outline-none"
              data-box-link
              >View<span class="sr-only"> {{ box.label.toLowerCase() }} entries</span>
              <span aria-hidden="true">→</span></RouterLink
            >
          </dd>
        </div>
      </dl>

      <p class="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600" data-formula>
        <strong>Balance Summary:</strong> Remaining = Opening + Received − Paid, for Cash, Bank and
        Mobile Banking each.
        <template v-if="summary?.cash.transfers || summary?.bank.transfers">
          Deposits and withdrawals move money between them.
        </template>
      </p>
    </section>
  </div>
</template>
