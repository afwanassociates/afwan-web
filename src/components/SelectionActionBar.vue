<script setup lang="ts">
/**
 * The bar above a list once passports are ticked, for one action on all of them (Return to
 * owner, Undo return): "12 ticked", the action's button and Clear.
 */
defineProps<{
  count: number
  /** The button's text, e.g. "Return to owner". */
  label: string
  busy?: boolean
  /** A red button (returning takes passports out of every working list). */
  danger?: boolean
}>()
const emit = defineEmits<{ run: []; clear: [] }>()
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-3 rounded-xl border border-primary-200 bg-primary-50/60 px-4 py-3"
    data-selection-bar
  >
    <p class="text-sm font-semibold text-primary-900" aria-live="polite">{{ count }} ticked</p>
    <button
      type="button"
      class="rounded-full px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
      :class="danger ? 'bg-red-700 hover:bg-red-800' : 'bg-primary-900 hover:bg-primary-700'"
      :disabled="busy"
      data-selection-run
      @click="emit('run')"
    >
      {{ label }}
    </button>
    <!-- More actions for the same ticks (e.g. Add medical slip). -->
    <slot />
    <button
      type="button"
      class="rounded-full px-3 py-1.5 text-sm font-semibold text-primary-800 hover:bg-primary-100"
      :disabled="busy"
      data-selection-clear
      @click="emit('clear')"
    >
      Clear
    </button>
  </div>
</template>
