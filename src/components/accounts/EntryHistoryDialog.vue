<script setup lang="ts">
import { ref, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import ApprovalBadge from '@/components/accounts/ApprovalBadge.vue'
import { fetchEntryHistory } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { businessToday, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { EditableType, EntryHistory } from '@/types/accounts'

/**
 * An approved (or cancelled) cash entry's history, kept for checking later: who prepared and
 * approved it, every edit and cancel request with who asked and decided, what each approved
 * edit changed (old → new), and the entry as it was when it was cancelled.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ type: EditableType | null; id: number | null; label: string }>()

const history = ref<EntryHistory | null>(null)
const loadError = ref<string | null>(null)

watch(
  () => [open.value, props.type, props.id] as const,
  async ([isOpen, type, id]) => {
    if (!isOpen || !type || !id) return
    history.value = null
    loadError.value = null
    try {
      history.value = await fetchEntryHistory(type, id)
    } catch (error) {
      if (errorStatus(error) !== 401)
        loadError.value = errorMessage(error, 'Could not load the history. Please try again.')
    }
  },
  { immediate: true },
)

/** A time from the API, as its date in Dhaka. */
const day = (iso: string | null) => (iso ? toDisplayDate(businessToday(new Date(iso))) : '')
const by = (name: string | null, iso: string | null) =>
  [name ?? '—', day(iso)].filter(Boolean).join(', ')
</script>

<template>
  <BaseDialog v-model:open="open" :title="`History of ${label}`" wide>
    <p v-if="loadError" role="alert" class="py-6 text-center text-red-700" data-error>
      {{ loadError }}
    </p>
    <p v-else-if="!history" class="py-6 text-center text-muted">Loading the history…</p>

    <div v-else class="space-y-4 text-sm" data-history>
      <!-- The entry now -->
      <div class="rounded-lg border border-stroke bg-slate-50 px-3 py-2.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p class="font-semibold">
              {{ history.entry.kind }}
              <span class="font-mono">{{ history.entry.reference }}</span>
            </p>
            <p>{{ history.entry.title }}</p>
            <p class="text-xs text-muted">
              {{ toDisplayDate(history.entry.date) }} · {{ history.entry.detail }}
            </p>
          </div>
          <div class="text-right">
            <p
              class="font-semibold tabular-nums"
              :class="{ 'text-red-700 line-through': history.entry.status === 'cancelled' }"
            >
              ৳ {{ formatMoney(history.entry.amount) }}
            </p>
            <ApprovalBadge :status="history.entry.status" :label="history.entry.status_label" />
          </div>
        </div>
        <p class="mt-2 text-xs text-muted">
          Prepared by {{ history.entry.prepared_by ?? '—' }}
          <template v-if="history.entry.approved_by">
            · Approved by {{ by(history.entry.approved_by, history.entry.approved_at) }}
          </template>
        </p>
        <p
          v-if="history.entry.status === 'cancelled'"
          class="mt-1 text-xs font-semibold text-red-800"
          data-history-cancelled
        >
          Cancelled by {{ by(history.entry.cancelled_by, history.entry.cancelled_at)
          }}<template v-if="history.entry.cancel_reason">
            — “{{ history.entry.cancel_reason }}”</template
          >
        </p>
      </div>

      <p v-if="history.requests.length === 0" class="py-4 text-center text-muted" data-empty>
        No edit or cancel requests.
      </p>

      <!-- Every request, oldest first -->
      <ol v-else class="space-y-3">
        <li
          v-for="req in history.requests"
          :key="req.id"
          class="rounded-lg border border-stroke p-3"
          :data-history-request="req.id"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span
              class="rounded-full px-2 py-0.5 text-xs font-semibold ring-1"
              :class="
                req.kind === 'cancel'
                  ? 'bg-red-50 text-red-800 ring-red-300'
                  : 'bg-violet-50 text-violet-800 ring-violet-300'
              "
              >{{ req.status_label }}</span
            >
            <span class="text-xs text-muted">
              Asked by {{ by(req.requested_by, req.requested_at) }}
            </span>
          </div>
          <p class="mt-2"><span class="font-semibold">Why:</span> “{{ req.reason }}”</p>
          <ul class="mt-1 space-y-0.5 text-xs text-muted">
            <li v-if="req.granted_by">Edit allowed by {{ by(req.granted_by, req.granted_at) }}</li>
            <li v-if="req.submitted_by">Edited by {{ by(req.submitted_by, req.submitted_at) }}</li>
            <li v-if="req.decided_by">
              {{ req.status === 'declined' ? 'Declined' : 'Approved' }} by
              {{ by(req.decided_by, req.decided_at) }}
            </li>
            <li v-if="req.decline_reason" class="text-red-800">
              Declined: “{{ req.decline_reason }}”
            </li>
          </ul>

          <!-- An approved edit: what it changed -->
          <table v-if="req.changes.length" class="mt-2 w-full text-left text-xs" data-changes>
            <thead class="text-muted uppercase">
              <tr>
                <th scope="col" class="py-1 pr-3">Field</th>
                <th scope="col" class="py-1 pr-3">Before</th>
                <th scope="col" class="py-1">After</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr v-for="change in req.changes" :key="change.field">
                <th scope="row" class="py-1 pr-3 font-semibold">{{ change.field }}</th>
                <td class="py-1 pr-3 text-red-800 line-through decoration-red-300">
                  {{ change.from }}
                </td>
                <td class="py-1 font-semibold text-green-800">{{ change.to }}</td>
              </tr>
            </tbody>
          </table>

          <!-- A cancel: the entry as it was -->
          <details v-if="req.kind === 'cancel' && req.snapshot" class="mt-2 text-xs" data-snapshot>
            <summary class="cursor-pointer font-semibold text-primary-800">
              The entry as it was when cancelled
            </summary>
            <dl class="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
              <template v-for="f in req.snapshot.fields" :key="f.field">
                <dt class="text-muted">{{ f.field }}</dt>
                <dd>{{ f.value }}</dd>
              </template>
              <template v-for="(c, i) in req.snapshot.companies" :key="i">
                <dt class="text-muted">Paid for</dt>
                <dd>
                  {{ c.company_name }} · ৳ {{ formatMoney(c.amount) }}
                  <template v-if="c.passports.length">
                    · passports {{ c.passports.map((p) => `#${p.entry_no}`).join(', ') }}
                  </template>
                </dd>
              </template>
            </dl>
          </details>
        </li>
      </ol>
    </div>
  </BaseDialog>
</template>
