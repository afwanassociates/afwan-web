<script setup lang="ts">
import { ref, useId } from 'vue'

/**
 * The search fields of a list, behind a "Search filter" button (as on the Payment Report): the
 * button shows how many filters are in use, Clear filters drops them, and the fields (default
 * slot) show on a click, or from the start while any filter is in use, under the bar across
 * the whole width. The `title` slot goes on the bar's left; the `actions` slot puts other
 * buttons (Print, …) beside Search filter, on the right. The buttons and fields never print.
 */
const props = defineProps<{
  /** How many filters are in use. */
  count: number
}>()
defineEmits<{ clear: [] }>()

const id = useId()
const open = ref(props.count > 0)
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3" data-filter-toolbar>
      <div class="min-w-0">
        <slot name="title" />
      </div>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-3 print:hidden">
        <slot name="actions" />
        <button
          v-if="count"
          type="button"
          class="text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
          data-clear-filters
          @click="$emit('clear')"
        >
          Clear filters
        </button>
        <button
          type="button"
          class="btn btn-primary text-sm"
          :aria-expanded="open ? 'true' : 'false'"
          :aria-controls="id"
          data-filters-toggle
          @click="open = !open"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 5h18M6 12h12M10 19h4" />
          </svg>
          Search filter
          <span
            v-if="count"
            class="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-primary-900"
            data-filters-count
            >{{ count }}</span
          >
        </button>
      </div>
    </div>
    <div
      v-show="open"
      :id="id"
      role="search"
      class="mt-4 border-t border-stroke pt-4 print:hidden"
      data-filters
    >
      <slot />
    </div>
  </div>
</template>
