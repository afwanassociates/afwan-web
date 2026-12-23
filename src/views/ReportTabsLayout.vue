<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import type { ReportTab } from '@/lib/reportTabs'
import { can } from '@/lib/permissions'

/**
 * A report group (Payment Report, Passport Report): its pages as tabs, only those the user may
 * open. On a narrow screen the tabs stay on one line and slide sideways, so the page starts
 * right under them.
 */
const props = defineProps<{
  /** What the tabs are, for screen readers. */
  label: string
  tabs: ReportTab[]
  /** Pages wider than the usual 7xl (their tabs line up with them). */
  wide?: string[]
}>()

const route = useRoute()
const shown = computed(() => props.tabs.filter((tab) => can(tab.permission)))
/** The tab of the page shown: its own, or the one it belongs under. */
const current = computed(
  () =>
    props.tabs.find((tab) => tab.name === route.name || tab.pages?.includes(String(route.name)))
      ?.name,
)
const isWide = computed(() => props.wide?.includes(String(route.name)) ?? false)
</script>

<template>
  <div>
    <nav
      :aria-label="label"
      class="mx-auto mb-4 border-b border-slate-200 print:hidden sm:mb-5"
      :class="isWide ? 'max-w-[100rem]' : 'max-w-7xl'"
    >
      <div
        class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
      >
        <RouterLink
          v-for="tab in shown"
          :key="tab.name"
          :to="{ name: tab.name }"
          class="shrink-0 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap"
          :class="
            current === tab.name
              ? 'bg-primary-900 text-white'
              : 'bg-white text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50'
          "
          :aria-current="current === tab.name ? 'page' : undefined"
          :data-report-tab="tab.name"
        >
          {{ tab.label }}
        </RouterLink>
      </div>
    </nav>
    <RouterView />
  </div>
</template>
