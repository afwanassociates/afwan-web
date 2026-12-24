<script setup lang="ts">
import { provide, ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { fetchCashSettings } from '@/api/accounts'
import { usePageHeading } from '@/composables/usePageHeading'
import { CASH_CONTEXT } from '@/lib/accounts'
import type { CashSettings } from '@/types/accounts'

/**
 * Accounts › Cash: the Summary (counts and the money today; it was a bar on top until
 * 2026-12-24), Cash Book, Receive, Payment, Deposit / Withdrawal and Expenses pages as tabs. The
 * cash settings are shared with the pages (cash in hand for the forms), reloaded after each save.
 */
const HEADING = {
  title: 'Cash Management',
  subtitle: 'Cash, bank and mobile banking: receipts, payments, deposits and withdrawals.',
}
usePageHeading(() => HEADING)

const route = useRoute()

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
  { name: 'accounts-cash-summary', label: 'Summary' },
  { name: 'accounts-cash-book', label: 'Cash Book' },
  { name: 'accounts-cash-receipts', label: 'Cash Receive' },
  { name: 'accounts-cash-payments', label: 'Cash Payment' },
  { name: 'accounts-cash-transfers', label: 'Deposit / Withdrawal' },
  { name: 'accounts-expenses', label: 'Expenses' },
] as const
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <nav aria-label="Cash" class="flex flex-wrap gap-2 border-b border-slate-200 pb-3 print:hidden">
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
