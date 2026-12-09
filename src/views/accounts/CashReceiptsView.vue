<script setup lang="ts">
import ListPager from '@/components/accounts/ListPager.vue'
import SearchFilterPanel from '@/components/accounts/SearchFilterPanel.vue'
import RowMenu from '@/components/RowMenu.vue'
import PrintLink from '@/components/accounts/PrintLink.vue'
import { usePerPage } from '@/composables/usePerPage'
import { can } from '@/lib/permissions'
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type LocationQuery } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import ApprovalBadge from '@/components/accounts/ApprovalBadge.vue'
import EntryHistoryDialog from '@/components/accounts/EntryHistoryDialog.vue'
import EditRequestBadge from '@/components/accounts/EditRequestBadge.vue'
import { useEditRequest } from '@/composables/useEditRequest'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import CashReceiptFormDialog from '@/components/accounts/CashReceiptFormDialog.vue'
import {
  deleteCashReceipt,
  fetchParty,
  listCashReceipts,
  type CashReceiptPage,
} from '@/api/accounts'
import { useApprovalActions } from '@/composables/useApprovalActions'
import { useDebounce } from '@/composables/useDebounce'
import { useToast } from '@/composables/useToast'
import { formatMoney, useCashRefresh } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { TABLE_HEAD, TABLE_TD, TABLE_TH } from '@/lib/tableClasses'
import type {
  ApprovalStatus,
  CashReceipt,
  EditableType,
  Party,
  PartyType,
  PaymentMethod,
} from '@/types/accounts'

/**
 * Accounts › Cash receive: money received from parties and owners, as cash or a loan, in
 * hand or into a bank. Filters live in the URL; the totals cover every matching receipt.
 * ?new=1&party=<id> opens the form for that party (the ledger's "Receive cash" button).
 */

const route = useRoute()
const router = useRouter()
const toast = useToast()
const refreshCash = useCashRefresh()

const ids = {
  status: useId(),
  search: useId(),
  from: useId(),
  to: useId(),
  who: useId(),
  via: useId(),
}

interface Filters {
  q: string
  status: '' | ApprovalStatus
  from: string
  to: string
  party_type: '' | PartyType
  payment_method: '' | PaymentMethod
  page: number
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const oneOf = <T extends string>(value: string, options: readonly T[]): '' | T =>
  (options as readonly string[]).includes(value) ? (value as T) : ''
const ymd = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '')

const filters = computed<Filters>(() => {
  const page = Number(text(route.query.page))
  return {
    q: text(route.query.q).trim(),
    status: oneOf(text(route.query.status), [
      'pending',
      'approved',
      'rejected',
      'cancelled',
    ] as const),
    from: ymd(text(route.query.from)),
    to: ymd(text(route.query.to)),
    party_type: oneOf(text(route.query.party_type), ['client', 'owner'] as const),
    payment_method: oneOf(text(route.query.payment_method), [
      'cash',
      'bank',
      'mobile_banking',
    ] as const),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  }
})
/** How many filters are in use (the Search filter button shows it). */
const filterCount = computed(
  () =>
    Object.entries(filters.value).filter(([key, value]) => key !== 'page' && Boolean(value)).length,
)
const hasFilters = computed(() => filterCount.value > 0)

function queryWith(changes: Partial<Filters>): LocationQuery {
  const next = { ...filters.value, page: 1, ...changes }
  const result: LocationQuery = {}
  for (const [key, value] of Object.entries(next)) {
    if (key === 'page') {
      if (Number(value) > 1) result.page = String(value)
    } else if (value) result[key] = String(value)
  }
  return result
}

/** A select/date bound to one URL filter. */
function filterModel<K extends Exclude<keyof Filters, 'page' | 'q'>>(key: K) {
  return computed({
    get: () => filters.value[key],
    set: (value: Filters[K]) =>
      router.replace({ query: queryWith({ [key]: value } as Partial<Filters>) }),
  })
}
const from = filterModel('from')
const status = filterModel('status')
const to = filterModel('to')
const partyType = filterModel('party_type')
const paymentMethod = filterModel('payment_method')

const search = ref(filters.value.q)
const debounced = useDebounce(
  () => router.replace({ query: queryWith({ q: search.value.trim() }) }),
  300,
)

function clearFilters() {
  search.value = ''
  debounced.cancel()
  router.replace({ query: {} })
}

/* ---------- Passports a receipt pays for (opened per company) ---------- */

const passportsId = useId()
const openPassports = ref(new Set<string>())
const isOpen = (receiptId: number, companyId: number) =>
  openPassports.value.has(`${receiptId}-${companyId}`)
function togglePassports(receiptId: number, companyId: number) {
  const key = `${receiptId}-${companyId}`
  const next = new Set(openPassports.value)
  if (!next.delete(key)) next.add(key)
  openPassports.value = next
}

/* ---------- Loading ---------- */

const list = shallowRef<CashReceiptPage | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

/** Rows per page (the dropdown by the pagination): reload from page 1 when it changes. */
const perPage = usePerPage(() => load())

async function load() {
  const id = ++requestId
  const f = filters.value
  isLoading.value = true
  loadError.value = null
  try {
    const result = await listCashReceipts({
      q: f.q || undefined,
      status: f.status || undefined,
      from: f.from || undefined,
      to: f.to || undefined,
      party_type: f.party_type || undefined,
      payment_method: f.payment_method || undefined,
      page: f.page,
      per_page: perPage.value,
    })
    if (id === requestId) list.value = result
  } catch (error) {
    if (id !== requestId || errorStatus(error) === 401) return
    loadError.value =
      errorStatus(error) === 422
        ? 'The “to” date must be on or after the “from” date.'
        : errorMessage(error, 'Could not load the receipts. Please try again.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}

watch(
  () => JSON.stringify(filters.value),
  () => {
    if (search.value.trim() !== filters.value.q) search.value = filters.value.q
    load()
  },
  { immediate: true },
)

const pageLink = (page: number) => ({ query: queryWith({ ...filters.value, page }) })

/* ---------- Approve / return (approvers) ---------- */

const actions = useApprovalActions(load)
/** Correcting an approved entry: request, then the edit the super admin allowed. */
const editRequest = useEditRequest(load)

/* ---------- History (approved and cancelled entries) ---------- */

const historyOpen = ref(false)
const historyFor = ref<{ type: EditableType; id: number; label: string } | null>(null)
const hasHistory = (entry: { status: ApprovalStatus }) =>
  entry.status === 'approved' || entry.status === 'cancelled'
function openHistory(entry: Parameters<typeof approvalTarget>[0]) {
  historyFor.value = approvalTarget(entry)
  historyOpen.value = true
}
const approvalTarget = (entry: { id: number; receipt_no: string }) => ({
  type: 'cash-receipts' as const,
  id: entry.id,
  label: `Receipt ${entry.receipt_no}`,
})

/* ---------- Create / edit ---------- */

const formOpen = ref(false)
const editing = ref<CashReceipt | null>(null)
/** Editing an approved entry the super admin allowed (saved as a draft for approval). */
const correcting = ref(false)
const presetParty = ref<Party | null>(null)

function openCreate() {
  editing.value = null
  presetParty.value = null
  formOpen.value = true
}

function openEdit(receipt: CashReceipt) {
  correcting.value = false
  editing.value = receipt
  formOpen.value = true
}

function openCorrection(receipt: CashReceipt) {
  editing.value = receipt
  correcting.value = true
  formOpen.value = true
}

function onCorrected(receipt: CashReceipt) {
  editRequest.submitted(approvalTarget(receipt).label)
}

// From the ledger: ?new=1&party=<id> opens the form for that party, then drops the params.
watch(
  () => route.query.new,
  async (value) => {
    if (value !== '1') return
    const partyId = Number(text(route.query.party))
    const rest = { ...route.query }
    delete rest.new
    delete rest.party
    router.replace({ query: rest })
    editing.value = null
    presetParty.value = null
    if (Number.isInteger(partyId) && partyId > 0) {
      try {
        presetParty.value = await fetchParty(partyId)
      } catch {
        // The form opens without a party.
      }
    }
    formOpen.value = true
  },
  { immediate: true },
)

function onSaved(receipt: CashReceipt, created: boolean) {
  toast.success(
    created
      ? `Receipt ${receipt.receipt_no} saved for approval: ৳ ${formatMoney(receipt.amount)} from ${receipt.party.name}.`
      : `Receipt ${receipt.receipt_no} updated.`,
  )
  load()
  refreshCash()
}

/* ---------- Delete (admins) ---------- */

const deleteTarget = ref<CashReceipt | null>(null)
const deleteOpen = ref(false)
const deleteBusy = ref(false)
const deleteError = ref<string | null>(null)

function askDelete(receipt: CashReceipt) {
  deleteTarget.value = receipt
  deleteError.value = null
  deleteOpen.value = true
}

async function confirmDelete() {
  const receipt = deleteTarget.value
  if (!receipt) return
  deleteBusy.value = true
  deleteError.value = null
  try {
    await deleteCashReceipt(receipt.id)
    deleteOpen.value = false
    toast.success(`Receipt ${receipt.receipt_no} deleted.`)
    load()
    refreshCash()
  } catch (error) {
    if (errorStatus(error) !== 401)
      deleteError.value = errorMessage(error, 'Could not delete the receipt. Please try again.')
  } finally {
    deleteBusy.value = false
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
/** An action in a row's "⋯" menu. */
const menuItemClass =
  'block w-full px-4 py-2 text-left text-sm font-semibold hover:bg-slate-50 disabled:opacity-50'
</script>

<template>
  <div>
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 class="text-lg font-bold text-primary-900">Cash Receive</h2>
        <p class="text-sm text-muted">Money received from parties and owners, as cash or a loan.</p>
      </div>
      <button
        v-if="can('accounts.prepare')"
        type="button"
        class="btn btn-accent"
        data-create
        @click="openCreate"
      >
        New receipt
      </button>
    </div>

    <dl v-if="list" class="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7" data-totals>
      <div class="glass-card p-4">
        <dt class="text-xs font-semibold tracking-wider text-muted uppercase">Receipts</dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums">{{ list.meta.totals.count }}</dd>
      </div>
      <div class="glass-card p-4 ring-1 ring-amber-300" data-pending-count>
        <dt class="text-xs font-semibold tracking-wider text-amber-800 uppercase">
          Pending approval
        </dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums">{{ list.meta.pending.count }}</dd>
      </div>
      <div class="glass-card p-4 ring-2 ring-accent-400">
        <dt class="text-xs font-semibold tracking-wider text-muted uppercase">Total received</dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums" data-total-amount>
          ৳ {{ formatMoney(list.meta.totals.amount) }}
        </dd>
      </div>
      <div class="glass-card p-4">
        <dt class="text-xs font-semibold tracking-wider text-muted uppercase">Cash in hand</dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums">
          ৳ {{ formatMoney(list.meta.totals.cash) }}
        </dd>
      </div>
      <div class="glass-card p-4">
        <dt class="text-xs font-semibold tracking-wider text-muted uppercase">Bank</dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums">
          ৳ {{ formatMoney(list.meta.totals.bank) }}
        </dd>
      </div>
      <div class="glass-card p-4">
        <dt class="text-xs font-semibold tracking-wider text-muted uppercase">Mobile banking</dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums" data-total-mobile>
          ৳ {{ formatMoney(list.meta.totals.mobile_banking) }}
        </dd>
      </div>
      <div class="glass-card p-4 ring-1 ring-amber-300" data-pending-total>
        <dt class="text-xs font-semibold tracking-wider text-amber-800 uppercase">
          Waiting approval
        </dt>
        <dd class="mt-1 text-lg font-bold text-ink tabular-nums">
          {{ list.meta.pending.count }} · ৳ {{ formatMoney(list.meta.pending.amount) }}
        </dd>
      </div>
    </dl>
    <p v-if="list" class="mt-2 text-xs text-muted">Totals count approved entries only.</p>

    <section class="glass-card mt-4 p-4 sm:p-6" aria-label="Cash receipts">
      <SearchFilterPanel :count="filterCount" @clear="clearFilters">
        <div class="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div class="sm:col-span-3 lg:col-span-2">
            <label :for="ids.search" class="block text-sm font-medium text-slate-700">Search</label>
            <input
              :id="ids.search"
              v-model="search"
              type="search"
              autocomplete="off"
              placeholder="Receipt no, party ID or name"
              :class="inputClass"
              data-search
              @input="debounced.run()"
            />
          </div>
          <div>
            <label :for="ids.from" class="block text-sm font-medium text-slate-700">From</label>
            <input :id="ids.from" v-model.lazy="from" type="date" :class="inputClass" data-from />
          </div>
          <div>
            <label :for="ids.to" class="block text-sm font-medium text-slate-700">To</label>
            <input :id="ids.to" v-model.lazy="to" type="date" :class="inputClass" data-to />
          </div>
          <div>
            <label :for="ids.who" class="block text-sm font-medium text-slate-700">From whom</label>
            <select :id="ids.who" v-model="partyType" :class="inputClass" data-party-type-filter>
              <option value="">All</option>
              <option value="client">Parties</option>
              <option value="owner">Owners</option>
            </select>
          </div>
          <div>
            <label :for="ids.via" class="block text-sm font-medium text-slate-700"
              >Received via</label
            >
            <select :id="ids.via" v-model="paymentMethod" :class="inputClass" data-method-filter>
              <option value="">All</option>
              <option value="cash">Cash in hand</option>
              <option value="bank">Bank</option>
              <option value="mobile_banking">Mobile banking</option>
            </select>
          </div>
          <div>
            <label :for="ids.status" class="block text-sm font-medium text-slate-700">Status</label>
            <select :id="ids.status" v-model="status" :class="inputClass" data-status-filter>
              <option value="">All</option>
              <option value="pending">Pending approval</option>
              <option value="approved">Approved</option>
              <option value="rejected">Returned</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
      </SearchFilterPanel>

      <div class="mt-6 border-t border-stroke pt-2" :aria-busy="isLoading">
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center" data-error>
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>

        <div v-else-if="!list" class="animate-pulse space-y-3 py-4" data-skeleton>
          <div v-for="n in 6" :key="n" class="flex gap-4">
            <div class="h-4 w-1/6 rounded bg-slate-200" />
            <div class="h-4 w-1/4 rounded bg-slate-200" />
            <div class="h-4 w-1/5 rounded bg-slate-200" />
          </div>
          <span class="sr-only">Loading receipts…</span>
        </div>

        <div v-else-if="list.data.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{ hasFilters ? 'No receipts match these filters.' : 'No receipts yet.' }}
          </p>
          <button
            v-if="!hasFilters && can('accounts.prepare')"
            type="button"
            class="btn btn-accent mt-5 text-sm"
            @click="openCreate"
          >
            New receipt
          </button>
        </div>

        <div v-else :class="{ 'opacity-60 transition-opacity': isLoading }">
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead :class="TABLE_HEAD">
                <tr>
                  <th scope="col" :class="TABLE_TH">Receipt no</th>
                  <th scope="col" :class="TABLE_TH">Date</th>
                  <th scope="col" :class="TABLE_TH">Received from</th>
                  <th scope="col" :class="TABLE_TH">Type</th>
                  <th scope="col" :class="TABLE_TH">Received via</th>
                  <th scope="col" :class="[TABLE_TH, 'text-right']">Amount</th>
                  <th scope="col" :class="TABLE_TH">Status</th>
                  <th scope="col" class="py-3"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke">
                <tr v-for="r in list.data" :key="r.id" class="align-top" :data-receipt="r.id">
                  <td :class="[TABLE_TD, 'whitespace-nowrap']">
                    <span class="font-mono text-xs">{{ r.receipt_no }}</span>
                    <!-- The money receipt, in a new tab -->
                    <PrintLink
                      :to="{ name: 'accounts-cash-receipt-print', params: { id: r.id } }"
                      :label="r.receipt_no"
                      :approved="r.status === 'approved' || r.status === 'cancelled'"
                    />
                  </td>
                  <td :class="[TABLE_TD, 'whitespace-nowrap']">{{ toDisplayDate(r.date) }}</td>
                  <td :class="TABLE_TD">
                    <RouterLink
                      :to="{ name: 'accounts-party-ledger', params: { id: r.party.id } }"
                      class="font-semibold text-primary-800 underline-offset-4 hover:underline"
                    >
                      {{ r.party.name }}
                    </RouterLink>
                    <span class="block text-xs text-muted">
                      {{ r.party.code }} · {{ r.party.type === 'owner' ? 'Owner' : 'Party' }} ·
                      {{ r.party.mobile }}
                    </span>
                    <span v-if="r.note" class="block text-xs text-muted">{{ r.note }}</span>
                  </td>
                  <td :class="TABLE_TD">
                    <span
                      class="rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800 ring-1 ring-green-300"
                    >
                      {{ r.party.type === 'owner' ? 'Capital' : r.receipt_type_label }}
                    </span>
                    <!-- What a party's recruitment money paid for, per company: the passports, -->
                    <!-- no amount per company (the receipt's amount is one, user 2026-12-06). -->
                    <!-- Click "N passports" to list them under the company. -->
                    <ul v-if="r.companies?.length" class="mt-1.5 space-y-0.5 text-xs" data-paid-for>
                      <li v-for="c in r.companies" :key="c.company_id">
                        <span class="whitespace-nowrap">
                          <span class="font-medium text-ink">{{ c.company_name }}</span>
                          <span class="text-muted"> · </span>
                          <button
                            v-if="c.passports.length"
                            type="button"
                            class="font-medium text-primary-800 underline underline-offset-2 hover:text-primary-900"
                            :aria-expanded="isOpen(r.id, c.company_id) ? 'true' : 'false'"
                            :aria-controls="`${passportsId}-${r.id}-${c.company_id}`"
                            data-toggle-passports
                            @click="togglePassports(r.id, c.company_id)"
                          >
                            {{ c.passports.length }} passport{{
                              c.passports.length === 1 ? '' : 's'
                            }}
                          </button>
                          <span v-else class="text-muted">0 passports</span>
                          <span v-if="!c.is_full_payment" class="text-muted"> · Part payment</span>
                        </span>
                        <ol
                          v-if="isOpen(r.id, c.company_id)"
                          :id="`${passportsId}-${r.id}-${c.company_id}`"
                          class="mt-1 mb-1.5 space-y-0.5 border-l-2 border-primary-200 pl-2"
                          data-receipt-passports
                        >
                          <li v-for="p in c.passports" :key="p.id" :data-passport="p.id">
                            <span class="font-mono text-muted">#{{ p.entry_no }}</span>
                            <span class="font-medium text-ink"> {{ p.passport_name }}</span>
                            <span class="text-muted"> · {{ p.passport_number }}</span>
                          </li>
                        </ol>
                      </li>
                    </ul>
                  </td>
                  <td :class="TABLE_TD">
                    {{ r.payment_method_label }}
                    <span v-if="r.payment_method === 'bank'" class="block text-xs text-muted">
                      {{ r.bank_name }}, {{ r.bank_branch }}
                      <template v-if="r.bank_account_number">
                        <br />{{ r.bank_account_name }} · {{ r.bank_account_number }}
                      </template>
                    </span>
                    <span
                      v-else-if="r.payment_method === 'mobile_banking'"
                      class="block text-xs text-muted"
                    >
                      {{ r.mobile_provider_label }}, {{ r.mobile_number }}
                    </span>
                  </td>
                  <td
                    :class="[TABLE_TD, 'text-right font-semibold tabular-nums whitespace-nowrap']"
                  >
                    <span :class="{ 'text-red-700 line-through': r.status === 'cancelled' }">{{
                      formatMoney(r.amount)
                    }}</span>
                  </td>
                  <td :class="TABLE_TD">
                    <ApprovalBadge
                      :status="r.status"
                      :label="r.status_label"
                      :reason="r.return_reason"
                      :by="r.returned_by"
                      :cancel-reason="r.cancel_reason"
                      :cancelled-by="r.cancelled_by"
                    />
                    <span v-if="r.approved_by" class="block text-xs text-muted"
                      >by {{ r.approved_by }}</span
                    >
                    <EditRequestBadge v-if="r.edit_request" :request="r.edit_request" />
                  </td>
                  <td class="py-3">
                    <!-- Approve, return, edit and delete: under the "⋯" menu -->
                    <div class="flex justify-end">
                      <RowMenu
                        v-if="
                          r.can.approve ||
                          r.can.send_back ||
                          r.can.update ||
                          r.can.delete ||
                          r.can.request_edit ||
                          r.can.request_cancel ||
                          hasHistory(r) ||
                          r.can.submit_edit
                        "
                        :label="`Actions for ${r.receipt_no}`"
                      >
                        <button
                          v-if="r.can.approve"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-green-800']"
                          :disabled="actions.isBusy(approvalTarget(r))"
                          data-approve
                          @click="actions.approve(approvalTarget(r))"
                        >
                          Approve
                        </button>
                        <button
                          v-if="r.can.send_back"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-amber-800']"
                          data-return
                          @click="actions.askReturn(approvalTarget(r))"
                        >
                          Return
                        </button>
                        <button
                          v-if="r.can.update"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-primary-800']"
                          data-edit
                          @click="openEdit(r)"
                        >
                          Edit
                        </button>
                        <button
                          v-if="r.can.submit_edit"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-primary-800']"
                          data-correct
                          @click="openCorrection(r)"
                        >
                          Edit (allowed)
                        </button>
                        <button
                          v-if="r.can.request_edit"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-primary-800']"
                          data-request-edit
                          @click="
                            editRequest.ask({
                              ...approvalTarget(r),
                              amount: r.amount,
                              date: r.date,
                              who: r.party.name,
                            })
                          "
                        >
                          Request edit
                        </button>
                        <button
                          v-if="r.can.request_cancel"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-red-700']"
                          data-request-cancel
                          @click="
                            editRequest.ask(
                              {
                                ...approvalTarget(r),
                                amount: r.amount,
                                date: r.date,
                                who: r.party.name,
                              },
                              'cancel',
                            )
                          "
                        >
                          Request cancel
                        </button>
                        <button
                          v-if="hasHistory(r)"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-slate-700']"
                          data-history
                          @click="openHistory(r)"
                        >
                          History
                        </button>
                        <button
                          v-if="r.can.delete"
                          type="button"
                          role="menuitem"
                          :class="[menuItemClass, 'text-red-700']"
                          data-delete
                          @click="askDelete(r)"
                        >
                          Delete
                        </button>
                      </RowMenu>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <ListPager :meta="list.meta" :page-link="pageLink" />
        </div>
      </div>
    </section>

    <CashReceiptFormDialog
      v-model:open="formOpen"
      :correction="correcting && !!editing"
      @corrected="onCorrected"
      :receipt="editing"
      :preset-party="presetParty"
      @saved="onSaved"
    />

    <ReturnReasonDialog
      v-model:open="actions.returnOpen.value"
      :title="`Return ${actions.returnTarget.value?.label ?? ''}`"
      :busy="actions.returnBusy.value"
      :error="actions.returnError.value"
      @confirm="actions.confirmReturn"
    />

    <ConfirmDialog
      v-model:open="deleteOpen"
      title="Delete receipt"
      confirm-label="Delete"
      danger
      :busy="deleteBusy"
      :error="deleteError"
      @confirm="confirmDelete"
    >
      <p v-if="deleteTarget">
        Delete receipt <strong>{{ deleteTarget.receipt_no }}</strong> of
        <strong>৳ {{ formatMoney(deleteTarget.amount) }}</strong> from
        {{ deleteTarget.party.name }}? Its line in the party ledger is removed too. This cannot be
        undone.
      </p>
    </ConfirmDialog>

    <ReturnReasonDialog
      v-model:open="editRequest.open.value"
      :title="`Request ${editRequest.kind.value === 'cancel' ? 'cancel' : 'edit'} of ${editRequest.target.value?.label ?? ''}`"
      :busy="editRequest.busy.value"
      :error="editRequest.error.value"
      :placeholder="
        editRequest.kind.value === 'cancel'
          ? 'e.g. Entered by mistake: the party did not pay'
          : 'e.g. The amount should be 50,000, not 5,00,000'
      "
      :missing-text="
        editRequest.kind.value === 'cancel'
          ? 'Write why this entry must be cancelled.'
          : 'Write what is wrong and what it should be.'
      "
      confirm-label="Send to super admin"
      busy-label="Sending…"
      @confirm="editRequest.confirm"
    >
      <dl
        v-if="editRequest.target.value"
        class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-stroke bg-slate-50 px-3 py-2.5 text-sm"
        data-request-edit-entry
      >
        <dt class="text-muted">Entry</dt>
        <dd class="font-semibold">{{ editRequest.target.value.label }}</dd>
        <template v-if="editRequest.target.value.date">
          <dt class="text-muted">Date</dt>
          <dd>{{ toDisplayDate(editRequest.target.value.date) }}</dd>
        </template>
        <template v-if="editRequest.target.value.who">
          <dt class="text-muted">From</dt>
          <dd>{{ editRequest.target.value.who }}</dd>
        </template>
        <dt class="text-muted">Amount</dt>
        <dd class="font-semibold tabular-nums" data-request-edit-amount>
          ৳ {{ formatMoney(editRequest.target.value.amount ?? 0) }}
        </dd>
      </dl>
      <p
        v-if="editRequest.kind.value === 'cancel'"
        class="text-sm text-muted"
        data-request-cancel-note
      >
        The super admin must approve the cancel. Then the entry no longer counts anywhere (cash,
        bank, cash book, ledger, Payment Report), but it is kept on record as Cancelled.
      </p>
      <p v-else class="text-sm text-muted" data-request-edit-note>
        This entry is approved and locked. The super admin must allow the edit; until your edit is
        approved, the entry counts as it is.
      </p>
    </ReturnReasonDialog>

    <EntryHistoryDialog
      v-model:open="historyOpen"
      :type="historyFor?.type ?? null"
      :id="historyFor?.id ?? null"
      :label="historyFor?.label ?? ''"
    />
  </div>
</template>
