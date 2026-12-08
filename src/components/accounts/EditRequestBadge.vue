<script setup lang="ts">
import type { EditRequestStatus, EntryEditRequestSummary } from '@/types/accounts'

/**
 * An approved entry's open edit request: asked, allowed (edit it now) or waiting for the
 * super admin's approval; with the super admin's note when an edit was sent back.
 */
defineProps<{ request: EntryEditRequestSummary }>()

const tone: Partial<Record<EditRequestStatus, string>> = {
  requested: 'bg-slate-50 text-slate-800 ring-slate-300',
  granted: 'bg-sky-50 text-sky-800 ring-sky-300',
  submitted: 'bg-violet-50 text-violet-800 ring-violet-300',
}
</script>

<template>
  <span class="mt-1 block" :data-edit-request="request.status">
    <span
      class="rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1"
      :class="tone[request.status]"
    >
      {{ request.status_label }}
    </span>
    <span
      v-if="request.status === 'granted' && request.return_reason"
      class="mt-1 block text-xs text-red-800"
      data-edit-return-reason
    >
      Sent back: “{{ request.return_reason }}”
    </span>
  </span>
</template>
