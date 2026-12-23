<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'

/**
 * Payment Report › Summary's two pages (user, 2026-12-22): the Financial Summary boxes and the
 * Receipts & Payments Account (the accounts team's monthly sheet).
 */
const SUB_TABS = [
  { name: 'payment-report', label: 'Financial Summary' },
  { name: 'payment-report-receipt-payment', label: 'Receipts & Payments Account' },
]
const route = useRoute()
</script>

<template>
  <nav
    aria-label="Summary"
    class="mb-4 grid w-full grid-cols-2 gap-1 rounded-xl bg-primary-50 p-1 sm:flex sm:w-fit print:hidden"
    data-summary-tabs
  >
    <RouterLink
      v-for="tab in SUB_TABS"
      :key="tab.name"
      :to="{ name: tab.name }"
      class="rounded-lg px-2 py-2 text-center text-sm leading-tight font-semibold transition-colors sm:px-4 sm:whitespace-nowrap"
      :class="
        route.name === tab.name
          ? 'bg-primary-900 text-white shadow-sm'
          : 'text-primary-900 hover:bg-white'
      "
      :aria-current="route.name === tab.name ? 'page' : undefined"
      :data-summary-tab="tab.name"
    >
      {{ tab.label }}
    </RouterLink>
  </nav>
</template>
