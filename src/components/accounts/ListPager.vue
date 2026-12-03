<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import PerPageSelect from '@/components/PerPageSelect.vue'

/**
 * The pagination bar of an accounts list, the same as the operations panel's lists:
 * "Showing x–y of z", the "Rows per page" dropdown, and Previous / Page n of m / Next.
 */
const props = defineProps<{
  meta: {
    current_page: number
    last_page: number
    per_page: number
    total: number
    from?: number | null
    to?: number | null
  }
  pageLink: (page: number) => RouteLocationRaw
  /** Optional word after the total, e.g. "references". */
  noun?: string
}>()

const from = computed(
  () =>
    props.meta.from ??
    (props.meta.total > 0 ? (props.meta.current_page - 1) * props.meta.per_page + 1 : 0),
)
const to = computed(
  () => props.meta.to ?? Math.min(props.meta.current_page * props.meta.per_page, props.meta.total),
)

const linkClass =
  'rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50'
</script>

<template>
  <nav
    aria-label="Pagination"
    class="mt-4 flex flex-col items-center justify-between gap-3 border-t border-stroke pt-4 sm:flex-row"
  >
    <div class="flex flex-wrap items-center justify-center gap-4">
      <p class="text-sm text-muted">
        Showing {{ from }}–{{ to }} of {{ meta.total }}{{ noun ? ` ${noun}` : '' }}
      </p>
      <PerPageSelect />
    </div>
    <div class="flex items-center gap-2">
      <RouterLink
        v-if="meta.current_page > 1"
        :to="pageLink(meta.current_page - 1)"
        :class="linkClass"
      >
        Previous
      </RouterLink>
      <span class="px-2 text-sm text-muted" aria-current="page">
        Page {{ meta.current_page }} of {{ meta.last_page }}
      </span>
      <RouterLink
        v-if="meta.current_page < meta.last_page"
        :to="pageLink(meta.current_page + 1)"
        :class="linkClass"
      >
        Next
      </RouterLink>
    </div>
  </nav>
</template>
