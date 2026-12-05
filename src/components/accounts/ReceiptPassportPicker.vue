<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { fetchPartyPassports } from '@/api/accounts'
import { formatMoney, parseAmount, passportPaymentBadge } from '@/lib/accounts'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { PartyPassport, PartyPassportGroups } from '@/types/accounts'

/**
 * "What this money pays for" on a party's recruitment cash receipt: the party's passports of
 * the receipt's country, by company, each with its price (the party's rate, else the
 * company's standard rate), what other receipts paid and its due. Ticking passports of a
 * company asks for the amount received for that company and whether it pays them off (full
 * payment) or is a part payment. A full payment is the ticked passports' due and cannot be
 * typed over; a part payment starts at that due (until typed) and is typed. The company's amount
 * is split equally over its ticked passports, none getting more than its due (the API keeps each
 * share). On a new receipt, part-paid passports come ticked and locked: every receipt includes
 * them until they are paid off. A passport without a price cannot be ticked: the Accounts &
 * Finance Head sets the rate first. Passports paid off by another receipt (approved or waiting) show that receipt
 * and cannot be ticked; when editing, the receipt's own passports are ticked and may be
 * unticked.
 *
 * v-model: per company id, the ticked passport ids and the typed amount.
 */
export type PassportSelection = Record<
  number,
  { passportIds: number[]; amount: string; fullPayment: boolean }
>

const selection = defineModel<PassportSelection>({ required: true })
const props = defineProps<{
  partyId: number
  countryCode: string
  receiptId: number | null
  /** Errors per company id (amount or passports). */
  errors: Record<number, string>
}>()
const emit = defineEmits<{ loaded: [groups: PartyPassportGroups['data']] }>()

const id = useId()
const groups = ref<PartyPassportGroups['data'] | null>(null)
const loadError = ref<string | null>(null)
/** Companies whose passport list is open. */
const expanded = ref(new Set<number>())

const selectable = (p: PartyPassport) => p.can_tick
/** Part paid, on a new receipt: ticked and locked until paid off. */
const locked = (p: PartyPassport) => !!p.must_include && props.receiptId === null
const lockedIds = (companyId: number) =>
  (groups.value?.find((g) => g.company.id === companyId)?.passports ?? [])
    .filter(locked)
    .map((p) => p.id)
/** Not tickable only for want of a price (not paid off, not deleted). */
const needsPrice = (p: PartyPassport) =>
  !p.can_tick &&
  p.price === null &&
  !p.is_deleted &&
  !p.is_returned &&
  p.status !== 'paid' &&
  p.status !== 'pending'
/** Returned to its owner and not already on this receipt: shown, never ticked. */
const notPayable = (p: PartyPassport) => !!p.is_returned && !p.on_this_receipt
const returnedCount = (companyId: number) =>
  (groups.value?.find((g) => g.company.id === companyId)?.passports ?? []).filter(notPayable).length
/** Companies whose returned passports are shown (hidden by default: they cannot be ticked). */
const showReturned = ref(new Set<number>())
function toggleReturned(companyId: number) {
  const next = new Set(showReturned.value)
  if (!next.delete(companyId)) next.add(companyId)
  showReturned.value = next
}
/**
 * The rows of a company: the ones that can be ticked first, then paid / pending / no price,
 * then (only when asked) the returned ones; by SL within each.
 */
function rowsOf(group: PartyPassportGroups['data'][number]): PartyPassport[] {
  const rank = (p: PartyPassport) => (locked(p) ? -1 : selectable(p) ? 0 : notPayable(p) ? 2 : 1)
  return group.passports
    .filter((p) => !notPayable(p) || showReturned.value.has(group.company.id))
    .slice()
    .sort((a, b) => rank(a) - rank(b) || a.entry_no - b.entry_no)
}

/**
 * One amount for the whole receipt (user, 2026-12-05): typed once for every ticked passport of
 * every company, and one choice of full or part payment. It is split equally over the ticked
 * passports, none getting more than its due (the rest goes to the others), and each company's
 * line is the sum of its passports' shares (what the API stores per company).
 */
const total = ref('')
const fullPayment = ref(false)
/** The total follows the ticked dues until the accountant types an amount of their own. */
const totalFollows = ref(true)

const passportsOf = (companyId: number) =>
  groups.value?.find((g) => g.company.id === companyId)?.passports ?? []
const toAmount = (value: number) => (value > 0 ? value.toFixed(2) : '')

/** Every ticked passport with its due (null: no price, no limit), in SL order. */
function tickedPassports(sel: PassportSelection) {
  return Object.entries(sel)
    .flatMap(([companyId, s]) =>
      passportsOf(Number(companyId))
        .filter((p) => s.passportIds.includes(p.id))
        .map((p) => ({ companyId: Number(companyId), passport: p })),
    )
    .sort((a, b) => a.passport.entry_no - b.passport.entry_no)
}
const dueTotal = computed(() =>
  tickedPassports(selection.value).reduce((sum, t) => sum + Math.max(0, t.passport.due ?? 0), 0),
)

/**
 * Equal shares in cents, none over its due: the smallest dues are settled first, the others
 * share the rest; leftover cents go to those with most left to pay (as the API splits a line).
 */
function splitEqually(cents: number, dues: (number | null)[]): number[] {
  const cap = (d: number | null) => (d === null ? Number.MAX_SAFE_INTEGER : Math.round(d * 100))
  const order = dues.map((_, i) => i).sort((a, b) => cap(dues[a]!) - cap(dues[b]!) || a - b)
  const shares = new Array<number>(dues.length).fill(0)
  let left = cents
  order.forEach((i, k) => {
    const even = Math.floor(left / (order.length - k))
    const take = Math.min(k === order.length - 1 ? left : even, cap(dues[i]!))
    shares[i] = take
    left -= take
  })
  for (const i of [...order].reverse()) {
    if (left <= 0) break
    const add = Math.min(left, cap(dues[i]!) - shares[i]!)
    shares[i]! += add
    left -= add
  }
  // More than every due: kept on the last line, so the form and the API refuse it, not lose it.
  if (left > 0 && order.length > 0) shares[order[order.length - 1]!]! += left
  return shares
}

/** Each ticked passport's share of the typed total, by passport id. */
const shares = computed<Record<number, number>>(() => {
  const amount = parseAmount(total.value).amount
  const ticked = tickedPassports(selection.value)
  if (!amount || ticked.length === 0) return {}
  const cents = splitEqually(
    Math.round(amount * 100),
    ticked.map((t) =>
      t.passport.due === null || t.passport.due === undefined ? null : Math.max(0, t.passport.due),
    ),
  )
  return Object.fromEntries(ticked.map((t, i) => [t.passport.id, cents[i]! / 100]))
})

/** Write the ticks with each company's share of the total (and the one full/part choice). */
function writeSelection(ticks: Record<number, number[]>) {
  const base: PassportSelection = {}
  for (const [companyId, ids] of Object.entries(ticks)) {
    if (ids.length > 0)
      base[Number(companyId)] = { passportIds: ids, amount: '', fullPayment: fullPayment.value }
  }
  if (fullPayment.value || totalFollows.value) {
    total.value = toAmount(
      tickedPassports(base).reduce((sum, t) => sum + Math.max(0, t.passport.due ?? 0), 0),
    )
  }
  const amount = parseAmount(total.value).amount
  const ticked = tickedPassports(base)
  const cents = amount
    ? splitEqually(
        Math.round(amount * 100),
        ticked.map((t) =>
          t.passport.due === null || t.passport.due === undefined
            ? null
            : Math.max(0, t.passport.due),
        ),
      )
    : []
  const perCompany: Record<number, number> = {}
  ticked.forEach((t, i) => {
    perCompany[t.companyId] = (perCompany[t.companyId] ?? 0) + (cents[i] ?? 0)
  })
  for (const companyId of Object.keys(base).map(Number)) {
    // An empty total leaves the lines empty: the form asks for the amount.
    base[companyId]!.amount = amount ? ((perCompany[companyId] ?? 0) / 100).toFixed(2) : ''
  }
  selection.value = base
}
const currentTicks = () =>
  Object.fromEntries(Object.entries(selection.value).map(([c, s]) => [Number(c), s.passportIds]))

let request = 0
watch(
  () => [props.partyId, props.countryCode, props.receiptId] as const,
  async ([partyId, country, receiptId]) => {
    const current = ++request
    groups.value = null
    loadError.value = null
    if (!country) return
    try {
      const result = await fetchPartyPassports(partyId, {
        country_code: country,
        ...(receiptId ? { receipt_id: receiptId } : {}),
      })
      if (current !== request) return
      groups.value = result.data
      // Keep only ticks that are still possible, plus the part-paid ones of a new receipt.
      const ticks: Record<number, number[]> = {}
      for (const group of result.data) {
        const allowed = new Set(group.passports.filter(selectable).map((p) => p.id))
        const picked = selection.value[group.company.id]?.passportIds ?? []
        const mustIds = group.passports.filter(locked).map((p) => p.id)
        ticks[group.company.id] = [
          ...new Set([...picked.filter((pid) => allowed.has(pid)), ...mustIds]),
        ]
      }
      // An edited receipt starts with its own total and choice, as saved.
      const saved = Object.values(selection.value)
      if (saved.length > 0) {
        total.value = toAmount(
          saved.reduce((sum, s) => sum + (parseAmount(s.amount).amount ?? 0), 0),
        )
        fullPayment.value = saved.every((s) => s.fullPayment)
        totalFollows.value = false
      } else {
        total.value = ''
        fullPayment.value = false
        totalFollows.value = true
      }
      if (saved.length > 0 && receiptId) {
        // Keep the saved amounts until something changes.
        const kept: PassportSelection = {}
        for (const [companyId, ids] of Object.entries(ticks)) {
          const was = selection.value[Number(companyId)]
          if (ids.length > 0 && was) kept[Number(companyId)] = { ...was, passportIds: ids }
        }
        selection.value = kept
      } else {
        writeSelection(ticks)
      }
      expanded.value = new Set(
        result.data
          .filter((g) => selection.value[g.company.id] || g.passports.some(selectable))
          .map((g) => g.company.id),
      )
      emit('loaded', result.data)
    } catch (error) {
      if (current === request && errorStatus(error) !== 401) {
        loadError.value = errorMessage(error, 'Could not load the passports of this party.')
      }
    }
  },
  { immediate: true },
)

function toggleCompany(companyId: number) {
  const next = new Set(expanded.value)
  if (!next.delete(companyId)) next.add(companyId)
  expanded.value = next
}

function setPicked(companyId: number, wanted: number[]) {
  // Part-paid passports of a new receipt stay ticked.
  writeSelection({
    ...currentTicks(),
    [companyId]: [...new Set([...wanted, ...lockedIds(companyId)])],
  })
}

function togglePassport(companyId: number, passportId: number, checked: boolean) {
  const ids = selection.value[companyId]?.passportIds ?? []
  setPicked(companyId, checked ? [...ids, passportId] : ids.filter((pid) => pid !== passportId))
}

const tickable = (companyId: number) => passportsOf(companyId).filter(selectable)

function toggleAll(companyId: number, checked: boolean) {
  setPicked(companyId, checked ? tickable(companyId).map((p) => p.id) : [])
}

const allTicked = (companyId: number) => {
  const all = tickable(companyId)
  const picked = selection.value[companyId]?.passportIds ?? []
  return all.length > 0 && all.every((p) => picked.includes(p.id))
}

function setFullPayment(value: boolean) {
  // Full payment: the total becomes the ticked dues (and is locked).
  fullPayment.value = value
  writeSelection(currentTicks())
}

function setTotal(value: string) {
  if (fullPayment.value) return
  total.value = value
  totalFollows.value = false
  writeSelection(currentTicks())
}

/** A part payment over what the ticked passports owe (all priced). */
const overDue = computed(() => {
  const amount = parseAmount(total.value).amount
  const ticked = tickedPassports(selection.value)
  return (
    !fullPayment.value &&
    !!amount &&
    ticked.every((t) => t.passport.due !== null && t.passport.due !== undefined) &&
    amount - dueTotal.value > 0.004
  )
})

/** The errors from the form or the API, once each (they were per company). */
const allErrors = computed(() => [...new Set(Object.values(props.errors))])

const isTicked = (companyId: number, passportId: number) =>
  selection.value[companyId]?.passportIds.includes(passportId) ?? false

const tickedCount = computed(() =>
  Object.values(selection.value).reduce((sum, s) => sum + s.passportIds.length, 0),
)
const tickedCompanies = computed(() => Object.keys(selection.value).length)
const tickedTotal = computed(() =>
  Object.values(selection.value).reduce((sum, s) => sum + (parseAmount(s.amount).amount ?? 0), 0),
)

const statusBadge = (p: PartyPassport) =>
  locked(p)
    ? {
        text: 'Part paid · included',
        cls: 'bg-sky-50 text-sky-900 ring-sky-300',
      }
    : p.on_this_receipt && p.status !== 'part_paid'
      ? { text: 'On this receipt', cls: 'bg-primary-50 text-primary-800 ring-primary-200' }
      : notPayable(p)
        ? { text: 'Returned: not payable', cls: 'bg-slate-100 text-slate-500 ring-slate-200' }
        : needsPrice(p)
          ? { text: 'No price', cls: 'bg-amber-50 text-amber-900 ring-amber-300' }
          : { ...passportPaymentBadge(p), text: STATUS_TEXT[p.status] }

/** The badge says only the status; the receipts are listed under the passport. */
const STATUS_TEXT: Record<PartyPassport['status'], string> = {
  paid: 'Paid',
  pending: 'Pending',
  part_paid: 'Part paid',
  unpaid: 'Unpaid',
}
/** The receipts behind a passport, short: the first two and how many more (all on hover). */
const receiptsShort = (p: PartyPassport) => {
  const numbers = p.receipts.map((r) => r.receipt_no)
  return numbers.length > 2
    ? `${numbers.slice(0, 2).join(', ')} +${numbers.length - 2} more`
    : numbers.join(', ')
}

const PRICE_SOURCE: Record<string, string> = {
  company: 'standard rate',
  reference: 'party rate',
  special: 'special price',
}

/** Companies with passports that cannot be ticked for want of a price. */
const unpricedCount = (companyId: number) =>
  groups.value?.find((g) => g.company.id === companyId)?.passports.filter(needsPrice).length ?? 0

const inputClass =
  'block w-full rounded-lg border bg-white px-3 py-2 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600'
</script>

<template>
  <section class="rounded-xl border border-stroke p-4" data-passport-picker>
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 class="text-sm font-semibold text-ink">Passports this money pays for</h3>
      <p v-if="tickedCount > 0" class="text-sm text-muted" data-picked-summary>
        {{ tickedCount }} passport{{ tickedCount === 1 ? '' : 's' }} · ৳
        {{ formatMoney(tickedTotal) }}
      </p>
    </div>
    <p class="mt-1 text-xs text-muted">
      Tick the passports and type one amount for all of them: it is split equally over the ticked
      passports. Leave all unticked for money that is not for particular passports.
    </p>

    <p v-if="loadError" class="mt-3 text-sm text-red-700" role="alert">{{ loadError }}</p>
    <p v-else-if="groups === null" class="mt-3 text-sm text-muted">Loading passports…</p>
    <p
      v-else-if="groups.length === 0"
      class="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-muted"
      data-no-passports
    >
      <span class="font-semibold text-ink">No passports to tick.</span>
      This party has no passports going to this country. You can still save the receipt: the money
      goes to the party's ledger as an advance, not for particular passports.
    </p>

    <ul v-else class="mt-3 space-y-3">
      <li
        v-for="group in groups"
        :key="group.company.id"
        class="rounded-lg border border-stroke"
        :data-company="group.company.id"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <button
            type="button"
            class="flex items-center gap-2 text-left font-semibold text-primary-900"
            :aria-expanded="expanded.has(group.company.id) ? 'true' : 'false'"
            :aria-controls="`${id}-c${group.company.id}`"
            data-company-toggle
            @click="toggleCompany(group.company.id)"
          >
            <svg
              class="h-4 w-4 transition-transform motion-reduce:transition-none"
              :class="expanded.has(group.company.id) ? 'rotate-90' : ''"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M7 5l6 5-6 5V5z" />
            </svg>
            {{ group.company.name }}
          </button>
          <p class="text-xs text-muted" data-counts>
            {{ group.counts.total }} passport{{ group.counts.total === 1 ? '' : 's' }} ·
            {{ group.counts.paid }} paid
            <template v-if="group.counts.pending">· {{ group.counts.pending }} pending</template>
            <template v-if="group.counts.part_paid"
              >· {{ group.counts.part_paid }} part paid</template
            >
            · <span class="font-semibold text-ink">{{ group.counts.unpaid }} unpaid</span>
            <template v-if="returnedCount(group.company.id)">
              · {{ returnedCount(group.company.id) }} returned</template
            >
          </p>
        </div>

        <div v-if="expanded.has(group.company.id)" :id="`${id}-c${group.company.id}`">
          <label
            v-if="tickable(group.company.id).length > 1"
            class="flex items-center gap-2 border-t border-stroke px-3 py-2 text-sm font-medium"
          >
            <input
              type="checkbox"
              class="h-4 w-4 accent-primary-700"
              :checked="allTicked(group.company.id)"
              data-tick-all
              @change="toggleAll(group.company.id, ($event.target as HTMLInputElement).checked)"
            />
            Tick all {{ tickable(group.company.id).length }} not paid off
          </label>
          <p
            v-if="lockedIds(group.company.id).length"
            class="border-t border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900"
            data-part-paid-note
          >
            {{ lockedIds(group.company.id).length }} part-paid passport{{
              lockedIds(group.company.id).length === 1 ? ' is' : 's are'
            }}
            ticked: they stay on every receipt until they are paid off. The amount is split equally
            over the ticked passports, none getting more than its due.
          </p>
          <p
            v-if="unpricedCount(group.company.id)"
            class="border-t border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            data-no-price
          >
            {{ unpricedCount(group.company.id) }} passport{{
              unpricedCount(group.company.id) === 1 ? ' has' : 's have'
            }}
            no price, so cash cannot be received for
            {{ unpricedCount(group.company.id) === 1 ? 'it' : 'them' }} yet. The Accounts &amp;
            Finance Head sets this company's standard rate or this party's rate first.
          </p>
          <ul
            v-if="rowsOf(group).length"
            class="max-h-64 divide-y divide-stroke overflow-y-auto border-t border-stroke"
          >
            <li v-for="p in rowsOf(group)" :key="p.id" :data-passport="p.id">
              <label
                class="flex items-center gap-3 px-3 py-2 text-sm"
                :class="
                  notPayable(p)
                    ? 'bg-slate-50 opacity-60'
                    : selectable(p)
                      ? 'cursor-pointer hover:bg-primary-50/50'
                      : 'opacity-70'
                "
              >
                <input
                  type="checkbox"
                  class="h-4 w-4 accent-primary-700"
                  :checked="isTicked(group.company.id, p.id)"
                  :disabled="locked(p) || (!selectable(p) && !isTicked(group.company.id, p.id))"
                  @change="
                    togglePassport(
                      group.company.id,
                      p.id,
                      ($event.target as HTMLInputElement).checked,
                    )
                  "
                />
                <span class="w-12 font-mono text-xs text-muted">#{{ p.entry_no }}</span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium text-ink">{{ p.passport_name }}</span>
                  <span class="block text-xs text-muted">
                    {{ p.passport_number }}<template v-if="p.stage"> · {{ p.stage }}</template>
                    <template v-if="p.is_deleted"> · deleted</template>
                  </span>
                  <span
                    v-if="p.receipts.length"
                    class="block truncate text-xs text-slate-500"
                    :title="p.receipts.map((r) => r.receipt_no).join(', ')"
                    data-receipts
                    >Receipts: {{ receiptsShort(p) }}</span
                  >
                </span>
                <span class="text-right text-xs whitespace-nowrap tabular-nums" data-price>
                  <template v-if="p.price !== null && p.price !== undefined">
                    <span class="font-semibold text-ink">৳ {{ formatMoney(p.price) }}</span>
                    <span v-if="p.price_source" class="block text-muted">{{
                      PRICE_SOURCE[p.price_source]
                    }}</span>
                    <span
                      v-if="p.due !== null && p.due !== undefined && (p.paid ?? 0) > 0"
                      class="block font-medium"
                      :class="p.due > 0 ? 'text-red-700' : 'text-green-700'"
                      data-due
                      >Due {{ formatMoney(Math.max(0, p.due)) }}</span
                    >
                    <span
                      v-if="shares[p.id] !== undefined && isTicked(group.company.id, p.id)"
                      class="block font-semibold text-primary-800"
                      data-share
                      >Gets ৳ {{ formatMoney(shares[p.id]!) }}</span
                    >
                  </template>
                </span>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1"
                  :class="statusBadge(p).cls"
                  data-status
                  >{{ statusBadge(p).text }}</span
                >
              </label>
            </li>
          </ul>
          <button
            v-if="returnedCount(group.company.id)"
            type="button"
            class="w-full border-t border-stroke px-3 py-2 text-left text-xs font-semibold text-primary-700 hover:bg-primary-50/50"
            :aria-expanded="showReturned.has(group.company.id) ? 'true' : 'false'"
            data-toggle-returned
            @click="toggleReturned(group.company.id)"
          >
            {{
              showReturned.has(group.company.id)
                ? 'Hide returned passports'
                : `Show ${returnedCount(group.company.id)} returned passport${returnedCount(group.company.id) === 1 ? '' : 's'} (not payable)`
            }}
          </button>
        </div>
      </li>
    </ul>

    <!-- One amount for every ticked passport of every company. -->
    <div
      v-if="tickedCount > 0"
      class="mt-3 rounded-lg border border-primary-200 bg-primary-50/40 px-3 py-3"
      data-receipt-amount
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <label :for="`${id}-total`" class="text-sm font-medium text-slate-700">
          Amount for {{ tickedCount }} passport{{ tickedCount === 1 ? '' : 's' }}
          <template v-if="tickedCompanies > 1">({{ tickedCompanies }} companies)</template
          ><span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="`${id}-total`"
          :value="total"
          type="text"
          inputmode="decimal"
          placeholder="0.00"
          :readonly="fullPayment"
          :title="fullPayment ? 'Full payment: the due of the ticked passports' : undefined"
          :class="[
            inputClass,
            'w-44 text-right tabular-nums',
            fullPayment ? 'cursor-not-allowed bg-slate-100 text-slate-600' : '',
            allErrors.length ? 'border-red-500' : 'border-slate-300',
          ]"
          :aria-invalid="allErrors.length ? 'true' : undefined"
          data-total-input
          @input="setTotal(($event.target as HTMLInputElement).value)"
        />
      </div>
      <p class="mt-1 text-xs text-muted" data-ticked-due>
        Due for the ticked passports:
        <span class="font-semibold text-ink tabular-nums">৳ {{ formatMoney(dueTotal) }}</span>
        · split equally over them, none getting more than its due.
      </p>
      <fieldset class="mt-2" data-payment-kind>
        <legend class="sr-only">Full or part payment</legend>
        <div class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <label class="flex items-center gap-2">
            <input
              type="radio"
              class="h-4 w-4 accent-primary-700"
              :name="`${id}-kind`"
              :checked="!fullPayment"
              data-part
              @change="setFullPayment(false)"
            />
            Part payment
            <span class="text-xs text-muted">(more to come)</span>
          </label>
          <label class="flex items-center gap-2">
            <input
              type="radio"
              class="h-4 w-4 accent-primary-700"
              :name="`${id}-kind`"
              :checked="fullPayment"
              data-full
              @change="setFullPayment(true)"
            />
            Full payment
            <span class="text-xs text-muted">(paid off)</span>
          </label>
        </div>
      </fieldset>
      <ul
        v-if="tickedCompanies > 1 && parseAmount(total).amount"
        class="mt-2 space-y-0.5 border-t border-primary-100 pt-2 text-xs text-slate-600"
        data-company-split
      >
        <li
          v-for="group in (groups ?? []).filter((g) => selection[g.company.id])"
          :key="group.company.id"
          class="flex justify-between gap-3"
        >
          <span
            >{{ group.company.name }} ·
            {{ selection[group.company.id]!.passportIds.length }} passport{{
              selection[group.company.id]!.passportIds.length === 1 ? '' : 's'
            }}</span
          >
          <span class="font-medium text-ink tabular-nums"
            >৳ {{ formatMoney(parseAmount(selection[group.company.id]!.amount).amount ?? 0) }}</span
          >
        </li>
      </ul>
      <p v-if="overDue" class="mt-2 text-sm text-amber-800" data-over-due>
        More than the ticked passports owe (৳ {{ formatMoney(dueTotal) }}). Tick more passports, or
        save the rest without passports.
      </p>
      <p
        v-for="message in allErrors"
        :key="message"
        class="mt-2 text-sm text-red-700"
        role="alert"
        data-amount-error
      >
        {{ message }}
      </p>
    </div>
  </section>
</template>
