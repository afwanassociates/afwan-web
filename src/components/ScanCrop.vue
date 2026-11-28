<script setup lang="ts">
/**
 * The part of the passport scan a field was read from, shown under the field so the
 * typed value can be checked against the passport at a glance.
 */
defineProps<{
  /** JPEG data URL of the cut-out. */
  src: string
  /** The field's name, for the image's alt text. */
  label: string
  /** Two lines of text (the address): shown taller. */
  tall?: boolean
  /** The value alone (a name): cropped to the name and shown 32 px high. */
  big?: boolean
}>()
</script>

<template>
  <figure class="mt-1.5" data-scan-crop>
    <figcaption class="text-xs text-muted">On the scan:</figcaption>
    <img
      :src="src"
      :alt="`${label} on the passport scan`"
      class="mt-0.5 w-auto max-w-full rounded-md border border-stroke bg-white object-contain object-left"
      :class="big ? 'h-8' : tall ? 'h-16' : 'h-12'"
    />
  </figure>
</template>
