<script setup lang="ts">
import { computed, provide, ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import FinanceSummaryCards from '@/components/accounts/FinanceSummaryCards.vue'
import { fetchCashSettings } from '@/api/accounts'
import { usePageHeading } from '@/composables/usePageHeading'
import { ACCOUNTS_MANAGER_ROLES, CASH_CONTEXT, formatMoney } from '@/lib/accounts'
import { useAuthStore } from '@/stores/auth'
import type { CashSettings, FinanceSummary } from '@/types/accounts'

/**
 * Accounts › Cash: for the accounts head, the money summary on top (FinanceSummaryCards, with
 * today's opening cash worked out automatically); accounts users don't see it. Then the Cash Book,
 * Receive, Payment, Deposit / Withdrawal and Expenses pages as tabs. Pages reload the header after
 * each save.
 */
const HEADING = {
  title: 'Cash Management',
  subtitle: 'Cash, bank and mobile banking: receipts, payments, deposits and withdrawals.',
}
usePageHeading(() => HEADING)

const route = useRoute()
const auth = useAuthStore()

/** The accounts head sees the money summary; accounts users don't. */
const isHead = computed(() => !!auth.user && ACCOUNTS_MANAGER_ROLES.includes(auth.user.role))

const settings = ref<CashSettings | null>(null)
const settingsFailed = ref(false)

async function refresh() {
  try {
    settings.value = await fetchCashSettings()
    settingsFailed.value = false
  } catch {
    settingsFailed.value = true
  }
}
refresh()
provide(CASH_CONTEXT, { settings, refresh })

const tabs = [
  { name: 'accounts-cash-book', label: 'Cash Book' },
  { name: 'accounts-cash-receipts', label: 'Cash Receive' },
  { name: 'accounts-cash-payments', label: 'Cash Payment' },
  { name: 'accounts-cash-transfers', label: 'Deposit / Withdrawal' },
  { name: 'accounts-expenses', label: 'Expenses' },
] as const

/** The money summary: the accounts head only (the API sends it to no one else on this page). */
const summary = computed(() =>
  isHead.value && settings.value?.cash_in_hand !== undefined
    ? (settings.value as FinanceSummary)
    : null,
)

/** The money cards are folded into one summary bar; a click opens all of them. */
const cardsOpen = ref(false)

/** The summary bar: the grand total closing balance, then cash, bank and mobile banking. */
const bar = computed(() => {
  const s = summary.value
  const money = (value: number) =>
    s
      ? `${value < 0 ? '−' : ''}৳ ${formatMoney(Math.abs(value))}`
      : settingsFailed.value
        ? '—'
        : '…'
  // Worked in paisa so the sum never drifts (as on the cards).
  const total = s
    ? Math.round(s.cash_in_hand * 100 + s.bank_balance * 100 + s.mobile_banking_balance * 100) / 100
    : 0
  return [
    { key: 'total', label: 'Grand Total Closing Balance', value: money(total), main: true },
    { key: 'cash', label: 'Cash on Hand', value: money(s?.cash_in_hand ?? 0), main: false },
    { key: 'bank', label: 'Bank', value: money(s?.bank_balance ?? 0), main: false },
    {
      key: 'mobile',
      label: 'Mobile Banking',
      value: money(s?.mobile_banking_balance ?? 0),
      main: false,
    },
  ]
})
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <!-- The money summary (accounts head): one slim bar; a click opens every card. -->
    <template v-if="isHead">
      <button
        type="button"
        class="flex w-full flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-l-4 border-teal-200 border-l-teal-600 bg-white px-4 py-3 text-left shadow-sm hover:bg-teal-50/40"
        :aria-expanded="cardsOpen"
        aria-controls="cash-summary-cards"
        data-cash-summary-bar
        @click="cardsOpen = !cardsOpen"
      >
        <span
          v-for="item in bar"
          :key="item.key"
          class="flex min-w-0 items-baseline gap-2"
          :class="item.main ? 'sm:border-r sm:border-slate-200 sm:pr-6' : ''"
          :data-bar="item.key"
        >
          <span class="text-xs font-semibold text-slate-600">{{ item.label }}</span>
          <span
            class="font-bold tabular-nums"
            :class="item.main ? 'text-lg text-teal-900' : 'text-sm text-ink'"
            >{{ item.value }}</span
          >
        </span>
        <span class="ml-auto flex items-center gap-1 text-sm font-semibold text-primary-700">
          {{ cardsOpen ? 'Hide details' : 'Show all' }}
          <svg
            class="h-4 w-4 transition-transform"
            :class="{ 'rotate-180': cardsOpen }"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fill-rule="evenodd"
              d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
              clip-rule="evenodd"
            />
          </svg>
        </span>
      </button>
      <FinanceSummaryCards
        v-show="cardsOpen"
        id="cash-summary-cards"
        class="mt-3"
        :summary="summary"
        :failed="settingsFailed"
        data-cash-header
      />
    </template>

    <nav
      aria-label="Cash"
      :class="{ 'mt-6': isHead }"
      class="flex flex-wrap gap-2 border-b border-slate-200 pb-3 print:hidden"
    >
      <RouterLink
        v-for="tab in tabs"
        :key="tab.name"
        :to="{ name: tab.name }"
        class="rounded-full px-4 py-2 text-sm font-semibold"
        :class="
          route.name === tab.name
            ? 'bg-primary-900 text-white'
            : 'bg-white text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50'
        "
        :aria-current="route.name === tab.name ? 'page' : undefined"
        :data-cash-tab="tab.name"
      >
        {{ tab.label }}
      </RouterLink>
    </nav>

    <div class="mt-5">
      <RouterView />
    </div>
  </div>
</template>
