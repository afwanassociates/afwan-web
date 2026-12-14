<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import { decideEditRequest, fetchEditRequests } from '@/api/accounts'
import { useApprovalBadge } from '@/composables/useApprovalBadge'
import { useToast } from '@/composables/useToast'
import { formatMoney, useCashRefresh } from '@/lib/accounts'
import { businessToday, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { EditableType, EditRequestItem, EditRequestStage } from '@/types/accounts'

/**
 * Approvals › Edit requests / Edit approval: correcting an approved cash entry. The accounts
 * team asks (on the cash pages); the super admin allows or declines here; the team edits the
 * entry; its changes wait here (Edit approval) until the super admin approves them, sends them
 * back to be fixed, or declines. Until approved, the entry counts as it was.
 *
 * Approved edits stay on Edit approval under the waiting ones (user, 2026-12-13), with what they
 * changed and who approved them, for the accounts team, the accounts head and the super admin.
 *
 * A cancel request (kind "cancel") sits in Edit requests too: the super admin approves the
 * cancel (the entry leaves the books, kept on record as Cancelled) or declines it.
 */
const props = defineProps<{
  stage: EditRequestStage
  /** Links to the cash pages (the accounts team; admins have none). */
  canOpenEntries: boolean
}>()

const toast = useToast()
const badge = useApprovalBadge()
const refreshCash = useCashRefresh()

/** Where each entry is edited (searched by its number). */
const PAGES: Record<EditableType, string> = {
  'cash-receipts': 'accounts-cash-receipts',
  'cash-payments': 'accounts-cash-payments',
  'cash-transfers': 'accounts-cash-transfers',
}

const items = shallowRef<EditRequestItem[] | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

async function load() {
  const id = ++requestId
  isLoading.value = true
  loadError.value = null
  try {
    const result = await fetchEditRequests(props.stage)
    if (id === requestId) items.value = result
  } catch (error) {
    if (id === requestId && errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the edit requests. Please try again.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(() => props.stage, load, { immediate: true })

const label = (item: EditRequestItem) => item.entry.reference ?? item.entry.kind
/** "Edit" or "Cancel", for messages. */
const what = (item: EditRequestItem) => (item.kind === 'cancel' ? 'Cancel' : 'Edit')
/** A time from the API, as its date in Dhaka. */
const day = (iso: string) => toDisplayDate(businessToday(new Date(iso)))
/** "— Rina, 06-12-2026" */
const askedBy = (item: EditRequestItem) =>
  `— ${item.requested_by ?? 'someone'}${item.requested_at ? `, ${day(item.requested_at)}` : ''}`

/* ---------- Allow / approve (one click) ---------- */

const busyId = ref<number | null>(null)

async function decide(item: EditRequestItem, action: 'grant' | 'approve') {
  busyId.value = item.id
  try {
    await decideEditRequest(item.id, action)
    toast.success(
      action === 'grant'
        ? `Edit of ${label(item)} allowed. ${item.requested_by ?? 'The accounts team'} can edit it now.`
        : item.kind === 'cancel'
          ? `${label(item)} cancelled: it no longer counts, and stays on record as Cancelled.`
          : `Edit of ${label(item)} approved: the entry is updated.`,
    )
    if (action === 'approve') refreshCash()
  } catch (error) {
    if (errorStatus(error) !== 401)
      toast.error(
        errorMessage(error, `Could not update the ${what(item).toLowerCase()} of ${label(item)}.`),
      )
  } finally {
    busyId.value = null
    load()
    badge.refresh()
  }
}

/* ---------- Decline / send back (with a reason) ---------- */

const reasonFor = ref<{ item: EditRequestItem; action: 'decline' | 'return' } | null>(null)
const reasonOpen = ref(false)
const reasonBusy = ref(false)
const reasonError = ref<string | null>(null)

function ask(item: EditRequestItem, action: 'decline' | 'return') {
  reasonFor.value = { item, action }
  reasonError.value = null
  reasonOpen.value = true
}

async function confirmReason(reason: string) {
  const target = reasonFor.value
  if (!target) return
  reasonBusy.value = true
  reasonError.value = null
  try {
    await decideEditRequest(target.item.id, target.action, reason)
    reasonOpen.value = false
    toast.success(
      target.action === 'decline'
        ? `${what(target.item)} of ${label(target.item)} declined. The entry stays as it is.`
        : `Edit of ${label(target.item)} sent back to be fixed.`,
    )
    load()
    badge.refresh()
  } catch (error) {
    if (errorStatus(error) !== 401)
      reasonError.value = errorMessage(error, 'Could not save. Please try again.')
  } finally {
    reasonBusy.value = false
  }
}

const actionClass =
  'rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap disabled:opacity-50'
</script>

<template>
  <section
    class="glass-card mt-4 p-4 sm:p-6"
    :aria-label="stage === 'requests' ? 'Edit requests' : 'Edit approval'"
    :aria-busy="isLoading"
  >
    <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center" data-error>
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>

    <div v-else-if="!items" class="animate-pulse space-y-3 py-4" data-skeleton>
      <div v-for="n in 3" :key="n" class="h-4 rounded bg-slate-200" />
      <span class="sr-only">Loading edit requests…</span>
    </div>

    <p v-else-if="items.length === 0" class="py-12 text-center font-semibold text-ink" data-empty>
      {{ stage === 'requests' ? 'No edit requests.' : 'No edited entries yet.' }}
    </p>

    <ul v-else class="space-y-4" :class="{ 'opacity-60 transition-opacity': isLoading }">
      <li
        v-for="item in items"
        :key="item.id"
        class="rounded-xl border border-stroke bg-white p-4"
        :data-edit-request="item.id"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-semibold text-ink">
              {{ item.entry.kind }}
              <RouterLink
                v-if="canOpenEntries"
                :to="{ name: PAGES[item.entry.type], query: { q: item.entry.reference } }"
                class="font-mono text-sm text-primary-800 underline-offset-4 hover:underline"
                >{{ item.entry.reference }}</RouterLink
              >
              <span v-else class="font-mono text-sm text-muted">{{ item.entry.reference }}</span>
            </p>
            <p class="text-sm">{{ item.entry.title }}</p>
            <p class="text-xs text-muted">
              {{ toDisplayDate(item.entry.date) }} · {{ item.entry.detail }}
            </p>
          </div>
          <div class="text-right">
            <p class="font-semibold tabular-nums">৳ {{ formatMoney(item.entry.amount) }}</p>
            <span
              class="mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ring-1"
              :class="{
                'bg-red-50 text-red-800 ring-red-300': item.kind === 'cancel',
                'bg-slate-50 text-slate-800 ring-slate-300':
                  item.kind !== 'cancel' && item.status === 'requested',
                'bg-sky-50 text-sky-800 ring-sky-300': item.status === 'granted',
                'bg-violet-50 text-violet-800 ring-violet-300': item.status === 'submitted',
                'bg-green-50 text-green-800 ring-green-300': item.status === 'approved',
              }"
              data-status
              >{{ item.status_label }}</span
            >
          </div>
        </div>

        <p
          v-if="item.kind === 'cancel'"
          class="mt-3 text-sm font-semibold text-red-800"
          data-cancel-request
        >
          Asks to cancel this approved entry. If approved, it no longer counts anywhere and stays on
          record as Cancelled. It counts as it is until then.
        </p>
        <p class="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm" data-reason>
          <span class="font-semibold">Why:</span> “{{ item.reason }}”
          <span class="text-muted">{{ askedBy(item) }}</span>
        </p>
        <p v-if="item.status === 'granted'" class="mt-2 text-sm text-muted" data-granted>
          Allowed by {{ item.granted_by ?? 'the super admin' }}: waiting for the accounts team to
          edit it.
        </p>
        <p
          v-if="item.status === 'granted' && item.return_reason"
          class="mt-1 text-sm text-red-800"
          data-return-reason
        >
          Sent back: “{{ item.return_reason }}”
        </p>

        <div
          v-if="item.status === 'submitted' || item.status === 'approved'"
          class="mt-3"
          data-changes
        >
          <p v-if="item.status === 'approved'" class="text-sm text-muted" data-approved>
            Edited by {{ item.submitted_by ?? 'the accounts team' }}. Approved by
            {{ item.decided_by ?? 'the super admin'
            }}<template v-if="item.decided_at">, {{ day(item.decided_at) }}</template
            >: the entry counts with these changes.
          </p>
          <p v-else class="text-sm text-muted">
            Edited by {{ item.submitted_by ?? 'the accounts team' }}. The entry counts as it was
            until this edit is approved.
          </p>
          <div class="mt-2 overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead class="text-xs text-muted uppercase">
                <tr>
                  <th scope="col" class="py-1.5 pr-4">Field</th>
                  <th scope="col" class="py-1.5 pr-4">
                    {{ item.status === 'approved' ? 'Before' : 'Now' }}
                  </th>
                  <th scope="col" class="py-1.5">
                    {{ item.status === 'approved' ? 'After' : 'After the edit' }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke">
                <tr v-for="change in item.changes" :key="change.field" :data-change="change.field">
                  <th scope="row" class="py-1.5 pr-4 font-semibold">{{ change.field }}</th>
                  <td class="py-1.5 pr-4 text-red-800 line-through decoration-red-300">
                    {{ change.from }}
                  </td>
                  <td class="py-1.5 font-semibold text-green-800">{{ change.to }}</td>
                </tr>
                <tr v-if="item.changes.length === 0">
                  <td colspan="3" class="py-1.5 text-muted">Nothing changed.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div
          v-if="
            item.can.grant ||
            item.can.approve ||
            item.can.send_back ||
            item.can.decline ||
            (item.can.edit && canOpenEntries)
          "
          class="mt-4 flex flex-wrap justify-end gap-2"
        >
          <RouterLink
            v-if="item.can.edit && canOpenEntries"
            :to="{ name: PAGES[item.entry.type], query: { q: item.entry.reference } }"
            :class="[actionClass, 'bg-primary-900 text-white hover:bg-primary-800']"
            data-open-edit
          >
            Open to edit
          </RouterLink>
          <button
            v-if="item.can.decline"
            type="button"
            :class="[actionClass, 'text-red-700 ring-1 ring-red-200 hover:bg-red-50']"
            :disabled="busyId === item.id"
            data-decline
            @click="ask(item, 'decline')"
          >
            Decline
          </button>
          <button
            v-if="item.can.send_back"
            type="button"
            :class="[actionClass, 'text-amber-800 ring-1 ring-amber-200 hover:bg-amber-50']"
            :disabled="busyId === item.id"
            data-send-back
            @click="ask(item, 'return')"
          >
            Send back
          </button>
          <button
            v-if="item.can.grant"
            type="button"
            :class="[actionClass, 'bg-green-700 text-white hover:bg-green-800']"
            :disabled="busyId === item.id"
            data-grant
            @click="decide(item, 'grant')"
          >
            Allow edit
          </button>
          <button
            v-if="item.can.approve"
            type="button"
            :class="[actionClass, 'bg-green-700 text-white hover:bg-green-800']"
            :disabled="busyId === item.id"
            :data-approve-edit="item.kind === 'cancel' ? undefined : ''"
            :data-approve-cancel="item.kind === 'cancel' ? '' : undefined"
            @click="decide(item, 'approve')"
          >
            {{ item.kind === 'cancel' ? 'Approve cancel' : 'Approve edit' }}
          </button>
        </div>
      </li>
    </ul>

    <ReturnReasonDialog
      v-model:open="reasonOpen"
      :title="
        reasonFor?.action === 'decline'
          ? `Decline ${reasonFor ? what(reasonFor.item).toLowerCase() : 'edit'} of ${reasonFor ? label(reasonFor.item) : ''}`
          : `Send back edit of ${reasonFor ? label(reasonFor.item) : ''}`
      "
      :busy="reasonBusy"
      :error="reasonError"
      :placeholder="
        reasonFor?.action === 'decline'
          ? reasonFor?.item.kind === 'cancel'
            ? 'e.g. The money was received; keep the entry'
            : 'e.g. The receipt is correct as it is'
          : 'e.g. The date should be 02-12-2026'
      "
      :missing-text="
        reasonFor?.action === 'decline' ? 'Write why it is declined.' : 'Write what to fix.'
      "
      :confirm-label="
        reasonFor?.action === 'decline'
          ? `Decline ${reasonFor ? what(reasonFor.item).toLowerCase() : 'edit'}`
          : 'Send back'
      "
      :busy-label="reasonFor?.action === 'decline' ? 'Declining…' : 'Sending…'"
      @confirm="confirmReason"
    />
  </section>
</template>
