<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'

/**
 * A small "Print" button with a printer icon, opening an entry's print view in a new tab. A
 * returned entry does not print (pending ones do since 2026-12-23): a muted "Print after approval".
 */
withDefaults(
  defineProps<{
    to: RouteLocationRaw
    /** For screen readers: what is printed ("CR-2026-0049"). */
    label: string
    approved?: boolean
  }>(),
  { approved: true },
)
</script>

<template>
  <RouterLink
    v-if="approved"
    :to="to"
    target="_blank"
    class="mt-1 flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-primary-700 ring-1 ring-primary-200 hover:bg-primary-50 print:hidden"
    data-print
  >
    <svg
      class="h-3.5 w-3.5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"
      />
    </svg>
    Print<span class="sr-only"> {{ label }}</span>
  </RouterLink>
  <span
    v-else
    class="mt-1 block w-fit text-xs text-slate-400 print:hidden"
    title="Only approved entries can be printed"
    data-print-locked
    >Print after approval</span
  >
</template>
