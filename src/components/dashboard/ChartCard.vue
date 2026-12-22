<script setup lang="ts">
/** The frame of one dashboard chart: title, a line under it, an optional control on the right. */
defineProps<{ title: string; subtitle?: string; headingId: string }>()
</script>

<template>
  <section
    :aria-labelledby="headingId"
    class="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-md sm:p-5"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 :id="headingId" class="text-base font-bold text-primary-900 sm:text-lg">
          {{ title }}
        </h3>
        <p v-if="subtitle" class="mt-0.5 text-xs text-muted sm:text-sm">{{ subtitle }}</p>
      </div>
      <slot name="control" />
    </div>
    <div class="mt-4 min-w-0 flex-1">
      <slot />
    </div>
  </section>
</template>
