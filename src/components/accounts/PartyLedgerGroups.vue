<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { formatMoney } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import type { LedgerLine, PartyLedger } from '@/types/accounts'

/**
 * A client's ledger in three plain groups (user, 2026-12-31): money received, passport charges
 * and refunds, each with its total, then what it comes to: "Due" or "Advance".
 * No Dr/Cr and no running balance.
 */
const props = defineProps<{
  ledger: PartyLedger
  partyId: number
  /** Whether "Brought forward" is shown (a from date is set). */
  fromDate: string
  canOpenPaymentReport: boolean
}>()
const emit = defineEmits<{ return: [line: LedgerLine] }>()

const SIGNATURES = ['Prepared by', 'Accounts', 'Accounts Head & HR', 'Receiver']

type GroupKey = 'received' | 'charges' | 'slip' | 'other' | 'refunds'
interface Group {
  key: GroupKey
  title: string
  hint: string
  lines: LedgerLine[]
  total: number
  /** Money in (received) is taken off; the others are added to what they owe. */
  sign: 1 | -1
}

const groupOf = (line: LedgerLine): GroupKey => {
  if (line.credit > 0) return 'received'
  if (line.type === 'receivable' && line.step_key === 'slip') return 'slip'
  if (line.type === 'receivable' && !line.is_manual) return 'charges'
  if (line.type === 'refund') return 'refunds'
  return 'other'
}

const groups = computed<Group[]>(() => {
  const by: Record<GroupKey, LedgerLine[]> = {
    received: [],
    charges: [],
    slip: [],
    other: [],
    refunds: [],
  }
  for (const line of props.ledger.lines) by[groupOf(line)].push(line)
  const sum = (lines: LedgerLine[]) => lines.reduce((t, l) => t + l.debit + l.credit, 0)
  const all: Group[] = [
    {
      key: 'received',
      title: 'Money received',
      hint: 'What the party paid us.',
      lines: by.received,
      total: sum(by.received),
      sign: -1,
    },
    {
      key: 'charges',
      title: 'Passport charges',
      hint: 'What its passports cost, for the steps they have done.',
      lines: by.charges,
      total: sum(by.charges),
      sign: 1,
    },
    {
      key: 'slip',
      title: 'MYGRAM slip charges',
      hint: 'A fixed amount for each medical slip issued, on top of the passport price.',
      lines: by.slip,
      total: sum(by.slip),
      sign: 1,
    },
    {
      key: 'other',
      title: 'Other charges',
      hint: 'Entered by hand (Add receivable).',
      lines: by.other,
      total: sum(by.other),
      sign: 1,
    },
    {
      key: 'refunds',
      title: 'Refunds',
      hint: 'Money we gave back to the party.',
      lines: by.refunds,
      total: sum(by.refunds),
      sign: 1,
    },
  ]
  // "MYGRAM slip charges" and "Other charges" only when there are some.
  return all.filter((g) => (g.key !== 'other' && g.key !== 'slip') || g.lines.length > 0)
})

/*
 * The result in two lines (user, 2026-12-31):
 *   Money received − Refunds = Kept
 *   Passport charges (+ MYGRAM slip charges + Other charges) − Kept = Due / Advance
 * An opening due joins the charges; an opening advance joins the money kept.
 */
const totalOf = (key: GroupKey) => groups.value.find((g) => g.key === key)?.total ?? 0
const hasOther = computed(() => groups.value.some((g) => g.key === 'other'))
const hasSlip = computed(() => groups.value.some((g) => g.key === 'slip'))
/** How many slips: each line can stand for several passports of one day. */
/** Passport charges: one per passport and step done, as the lines add up (user, 2027-01-02). */
const chargeCount = (g: Group) =>
  g.lines.reduce((n, l) => n + Math.max(1, l.passports?.length ?? 0), 0)
const countText = (g: Group) => {
  if (g.key === 'slip') return `${slipCount(g)} slips`
  if (g.key === 'charges') {
    const n = chargeCount(g)
    return `${n} passport ${n === 1 ? 'charge' : 'charges'}`
  }
  return String(g.lines.length)
}
const slipCount = (g: Group) =>
  g.lines.reduce((n, l) => n + Math.max(1, l.passports?.length ?? 0), 0)
const kept = computed(
  () => totalOf('received') - totalOf('refunds') + (opening.value < 0 ? -opening.value : 0),
)

const opening = computed(() => props.ledger.opening_balance)
const hasOpening = computed(() => Math.abs(opening.value) >= 0.005)
const openingLabel = computed(() => (props.fromDate ? 'Brought forward' : 'Opening'))
const result = computed(() => props.ledger.closing_balance)

/** Plain words for a balance: positive = the party owes us. */
function words(value: number): string {
  if (Math.abs(value) < 0.005) return 'Settled'
  return value > 0 ? 'Due' : 'Advance'
}
const resultTextClass = (value: number) =>
  Math.abs(value) < 0.005 ? 'text-slate-800' : value > 0 ? 'text-red-700' : 'text-sky-700'

const lineLabel = (line: LedgerLine) =>
  line.type === 'receivable' && !line.is_manual ? 'Passport charges' : line.type_label
const voucherLink = (line: LedgerLine) => ({
  name: line.cash_payment_id ? 'accounts-cash-payments' : 'accounts-cash-receipts',
  query: { q: line.reference },
})
const actionClass =
  'rounded-md px-2 py-1 text-sm font-semibold whitespace-nowrap hover:bg-primary-50 focus-visible:bg-primary-50'
</script>

<template>
  <div class="space-y-5" data-ledger-groups>
    <p
      v-if="hasOpening"
      class="flex justify-between gap-4 rounded-lg bg-primary-50/60 px-4 py-3 text-sm font-semibold"
      data-opening-row
    >
      <span>{{ fromDate ? 'Brought forward' : 'Opening balance' }} · {{ words(opening) }}</span>
      <span class="tabular-nums">৳ {{ formatMoney(Math.abs(opening)) }}</span>
    </p>

    <section
      v-for="g in groups"
      :key="g.key"
      class="rounded-lg ring-1 ring-stroke"
      :data-group="g.key"
    >
      <header
        class="flex break-after-avoid items-baseline justify-between gap-4 rounded-t-lg bg-slate-50 px-4 py-2.5"
      >
        <div>
          <h3 class="font-bold text-primary-900">
            {{ g.title }}
            <span class="text-sm font-normal text-muted" data-group-count
              >({{ countText(g) }})</span
            >
          </h3>
          <p class="text-xs text-muted">{{ g.hint }}</p>
        </div>
        <p
          class="text-lg font-bold tabular-nums"
          :class="g.key === 'received' ? 'text-green-800' : 'text-ink'"
          data-group-total
        >
          ৳ {{ formatMoney(g.total) }}
        </p>
      </header>
      <p v-if="g.lines.length === 0" class="px-4 py-3 text-sm text-muted">None.</p>
      <ul v-else class="divide-y divide-stroke">
        <li
          v-for="line in g.lines"
          :key="line.id"
          class="flex break-inside-avoid flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm"
          :data-line="line.id"
        >
          <span class="w-24 shrink-0 whitespace-nowrap text-muted">{{
            toDisplayDate(line.date)
          }}</span>
          <span class="min-w-0 flex-1">
            <span class="font-medium">{{ line.note || lineLabel(line) }}</span>
            <span
              v-if="line.reference"
              class="ml-2 font-mono text-xs whitespace-nowrap text-muted"
              >{{ line.reference }}</span
            >
          </span>
          <span class="font-semibold tabular-nums">{{
            formatMoney(line.debit + line.credit)
          }}</span>
          <span class="w-28 text-right print:hidden">
            <button
              v-if="line.is_manual && line.can.send_back"
              type="button"
              :class="[actionClass, 'text-red-700 hover:bg-red-50']"
              data-return
              @click="emit('return', line)"
            >
              Return
            </button>
            <RouterLink
              v-else-if="line.passport_entry_id && canOpenPaymentReport"
              :to="{ name: 'payment-report-passports', query: { reference_id: partyId } }"
              :class="[actionClass, 'text-primary-700']"
              data-passport-price
            >
              Payment report
            </RouterLink>
            <span
              v-else-if="line.passport_entry_id"
              class="px-2 text-xs text-muted"
              data-passport-price
              >Passport step</span
            >
            <RouterLink
              v-else-if="line.reference"
              :to="voucherLink(line)"
              :class="[actionClass, 'text-primary-700']"
              data-voucher
            >
              {{ line.cash_payment_id ? 'Payment' : 'Receipt' }}
            </RouterLink>
          </span>
        </li>
      </ul>
    </section>

    <!-- The statement and the signatures print together, on one page (user, 2027-01-02). -->
    <div class="break-inside-avoid" data-result-block>
      <!-- What it comes to: an account statement, amounts lined up (user, 2026-12-31). -->
      <table class="ml-auto w-full max-w-md text-sm tabular-nums" data-result>
        <tbody data-result-kept>
          <tr v-if="opening < -0.004">
            <td class="py-1">{{ openingLabel }} advance</td>
            <td class="py-1 text-right">{{ formatMoney(-opening) }}</td>
          </tr>
          <tr>
            <td class="py-1">Money received</td>
            <td class="py-1 text-right">{{ formatMoney(totalOf('received')) }}</td>
          </tr>
          <tr>
            <td class="py-1">Less: Refunds</td>
            <td class="py-1 text-right">({{ formatMoney(totalOf('refunds')) }})</td>
          </tr>
          <tr class="font-semibold">
            <td class="pt-1 pb-4">Money kept</td>
            <td class="border-t border-slate-400 pt-1 pb-4 text-right">{{ formatMoney(kept) }}</td>
          </tr>
        </tbody>
        <tbody data-result-sum>
          <tr v-if="opening > 0.004">
            <td class="py-1">{{ openingLabel }} due</td>
            <td class="py-1 text-right">{{ formatMoney(opening) }}</td>
          </tr>
          <tr>
            <td class="py-1">Passport charges</td>
            <td class="py-1 text-right">{{ formatMoney(totalOf('charges')) }}</td>
          </tr>
          <tr v-if="hasSlip" data-result-slip>
            <td class="py-1">Add: MYGRAM slip charges</td>
            <td class="py-1 text-right">{{ formatMoney(totalOf('slip')) }}</td>
          </tr>
          <tr v-if="hasOther">
            <td class="py-1">Add: Other charges</td>
            <td class="py-1 text-right">{{ formatMoney(totalOf('other')) }}</td>
          </tr>
          <tr>
            <td class="py-1">Less: Money kept</td>
            <td class="py-1 text-right">({{ formatMoney(kept) }})</td>
          </tr>
          <tr class="text-lg font-bold" :class="resultTextClass(result)">
            <td class="pt-2 uppercase" data-result-words>{{ words(result) }}</td>
            <td
              class="border-t-4 border-double border-slate-500 pt-2 text-right"
              data-result-amount
            >
              ৳ {{ formatMoney(Math.abs(result)) }}
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Signatures, on the print only (user, 2027-01-02). -->
      <div
        class="mt-16 hidden grid-cols-4 gap-6 text-center text-xs text-slate-600 print:grid"
        data-ledger-signatures
      >
        <p v-for="line in SIGNATURES" :key="line" class="border-t border-slate-400 pt-1">
          {{ line }}
        </p>
      </div>
    </div>
  </div>
</template>
