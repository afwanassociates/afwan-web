<script setup lang="ts">
import { formatMoney } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import type { ReceiptPaymentAccount, ReceiptPaymentEntry } from '@/types/accounts'

/**
 * The Receipt & Payment Account (user, 2026-12-22), laid out like the accounts team's monthly
 * sheet: the statement (opening and receipts, the payment heads with their note numbers, the
 * closing balance), the signature line, then the notes: one table per note with its entries.
 * Cash, bank and mobile banking together; the closing is split by place.
 */
defineProps<{ account: ReceiptPaymentAccount; period: string }>()

/** The sheet's amounts: "-" for nothing, a minus sign below zero. */
const amount = (value: number) =>
  Math.abs(value) < 0.005 ? '–' : `${value < 0 ? '−' : ''}${formatMoney(Math.abs(value))}`

const noteId = (note: number) => `rp-note-${note}`

interface Note {
  note: number
  label: string
  amount: number
  entries: ReceiptPaymentEntry[]
}
const notesOf = (account: ReceiptPaymentAccount): Note[] => [
  { ...account.receipts, label: 'Fund Received' },
  ...account.payments.heads,
]
</script>

<template>
  <div data-receipt-payment>
    <!-- The statement -->
    <div class="text-center">
      <h2 class="text-lg font-bold text-primary-900">Cash Receipt &amp; Payment Account</h2>
      <p class="text-sm text-slate-600" data-rp-period>For {{ period }}</p>
    </div>

    <div class="mx-auto mt-5 max-w-3xl text-sm print:mt-3">
      <div
        class="flex items-baseline justify-between border-b-2 border-slate-800 pb-1 text-base font-bold text-ink"
      >
        <span>Receipts</span>
        <span class="tabular-nums" data-rp-receipts-total>{{
          amount(account.opening.total + account.receipts.amount)
        }}</span>
      </div>
      <table class="mt-1 w-full">
        <colgroup>
          <col />
          <col class="w-16" />
          <col class="w-36" />
        </colgroup>
        <tbody>
          <tr class="border-b border-slate-100">
            <td class="py-1.5 pl-2 sm:pl-8 print:py-1">Opening Balance</td>
            <td />
            <td class="py-1.5 text-right tabular-nums print:py-1" data-rp-opening>
              {{ amount(account.opening.total) }}
            </td>
          </tr>
          <tr class="border-b border-slate-100">
            <td class="py-1.5 pl-2 sm:pl-8 print:py-1">Add: Receipt During the Period</td>
            <td class="text-center">
              <a
                :href="`#${noteId(account.receipts.note)}`"
                class="text-primary-800 hover:underline"
                >{{ account.receipts.note }}</a
              >
            </td>
            <td class="py-1.5 text-right tabular-nums print:py-1" data-rp-receipts>
              {{ amount(account.receipts.amount) }}
            </td>
          </tr>
        </tbody>
      </table>

      <div
        class="mt-5 flex items-baseline justify-between border-b-2 border-slate-800 pb-1 text-base font-bold text-ink print:mt-3"
      >
        <span>Payments</span>
        <span class="tabular-nums" data-rp-payments-total>{{
          amount(account.payments.amount)
        }}</span>
      </div>
      <table class="mt-1 w-full">
        <colgroup>
          <col />
          <col class="w-16" />
          <col class="w-36" />
        </colgroup>
        <tbody>
          <tr
            v-for="head in account.payments.heads"
            :key="head.key"
            class="border-b border-slate-100"
            :class="{ 'text-muted print:hidden': head.amount === 0 }"
            data-rp-head
          >
            <td class="py-1.5 pl-2 sm:pl-8 print:py-1">{{ head.label }}</td>
            <td class="text-center">
              <a :href="`#${noteId(head.note)}`" class="text-primary-800 hover:underline">{{
                head.note
              }}</a>
            </td>
            <td class="py-1.5 text-right tabular-nums print:py-1" data-amount>
              {{ amount(head.amount) }}
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Printed, the closing balance and the signatures stay together: when the sheet runs
           over one page they move on together, never the signatures alone (user, 2026-12-30). -->
      <div class="break-inside-avoid" data-rp-sign-off>
        <div
          class="mt-5 flex items-baseline justify-between border-y-2 border-slate-800 py-1.5 text-base font-bold text-ink print:mt-3"
        >
          <span>Closing Balance</span>
          <span class="tabular-nums" data-rp-closing>{{ amount(account.closing.total) }}</span>
        </div>
        <dl class="mt-1 space-y-1 pl-2 text-sm sm:pl-8" data-rp-closing-places>
          <div class="flex justify-between">
            <dt>Cash In Hand</dt>
            <dd class="tabular-nums" data-place="cash">{{ amount(account.closing.cash) }}</dd>
          </div>
          <div class="flex justify-between">
            <dt>Bank</dt>
            <dd class="tabular-nums" data-place="bank">{{ amount(account.closing.bank) }}</dd>
          </div>
          <div class="flex justify-between">
            <dt>Mobile Banking</dt>
            <dd class="tabular-nums" data-place="mobile_banking">
              {{ amount(account.closing.mobile_banking) }}
            </dd>
          </div>
        </dl>

        <!-- Prepared, checked, then approved by the Head of Accounts & HR, the Managing Director
           and the Chairman (user, 2026-12-30). -->
        <div
          class="mt-16 grid grid-cols-5 gap-3 text-center text-xs font-bold text-ink sm:gap-6 sm:text-sm"
          data-rp-signatures
        >
          <span
            v-for="line in [
              'Prepared By',
              'Checked By',
              'Head of Accounts & HR',
              'Managing Director',
              'Chairman',
            ]"
            :key="line"
            class="border-t border-slate-800 pt-1"
            >{{ line }}</span
          >
        </div>
      </div>
    </div>

    <!-- The notes -->
    <div class="mt-10 border-t border-slate-200 pt-6 print:break-before-page print:border-0">
      <h2 class="text-center text-base font-bold text-primary-900">Notes to the Accounts</h2>
      <section
        v-for="n in notesOf(account)"
        :id="noteId(n.note)"
        :key="n.note"
        class="mt-6 scroll-mt-24 print:break-inside-auto"
        :class="{ 'print:hidden': n.entries.length === 0 }"
        :data-rp-note="n.note"
      >
        <h3 class="flex items-baseline justify-between gap-3 text-sm font-bold text-ink">
          <span
            ><span class="mr-2 tabular-nums">{{ String(n.note).padStart(2, '0') }}</span
            >{{ n.label }}</span
          >
          <span class="tabular-nums">{{ amount(n.amount) }}</span>
        </h3>
        <p v-if="n.entries.length === 0" class="mt-1 text-xs text-muted">
          No entries in this period.
        </p>
        <div v-else class="mt-1 overflow-x-auto">
          <table class="w-full min-w-[36rem] border border-slate-300 text-xs sm:text-sm">
            <thead class="bg-slate-50">
              <tr>
                <th scope="col" class="w-8 border border-slate-300 px-2 py-1 text-right">#</th>
                <th scope="col" class="w-24 border border-slate-300 px-2 py-1 text-left">Date</th>
                <th scope="col" class="w-28 border border-slate-300 px-2 py-1 text-left">
                  Voucher
                </th>
                <th scope="col" class="border border-slate-300 px-2 py-1 text-left">
                  Particular / Name
                </th>
                <th scope="col" class="w-28 border border-slate-300 px-2 py-1 text-right">Taka</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(e, i) in n.entries" :key="e.id" data-rp-entry>
                <td class="border border-slate-300 px-2 py-1 text-right text-muted tabular-nums">
                  {{ i + 1 }}
                </td>
                <td class="border border-slate-300 px-2 py-1 whitespace-nowrap tabular-nums">
                  {{ toDisplayDate(e.date) }}
                </td>
                <td class="border border-slate-300 px-2 py-1 whitespace-nowrap">{{ e.number }}</td>
                <td class="border border-slate-300 px-2 py-1">
                  {{ e.particulars }}
                  <span class="text-muted">· {{ e.via }}</span>
                </td>
                <td class="border border-slate-300 px-2 py-1 text-right tabular-nums">
                  {{ formatMoney(e.amount) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>
