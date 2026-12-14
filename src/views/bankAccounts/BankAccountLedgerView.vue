<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { fetchBankLedger, fetchOutsideBankLedger } from '@/api/bankAccounts'
import { formatMoney } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { BankLedger, OutsideBankLedger } from '@/types/bankAccounts'

/**
 * One of our bank accounts in detail (the accounts head, user 2026-12-14): every approved bank
 * receipt into it (money in) and bank payment from it (money out), by date, with the running
 * balance and the final balance. Waiting, returned and cancelled entries are not counted.
 * The same page shows an outside bank account we dealt with (not ours): money we received from
 * it and paid to it (/accounts/bank-accounts/outside/<account number>).
 * An account held by another person (user, 2026-12-15) reads as company money kept with them:
 * money given, bills paid from it, and what is still with them; each line shows its purpose.
 */
const route = useRoute()
const isOutside = computed(() => route.name === 'accounts-outside-bank-ledger')
const ledger = shallowRef<BankLedger | OutsideBankLedger | null>(null)
const loadError = ref<string | null>(null)

async function load() {
  loadError.value = null
  ledger.value = null
  try {
    ledger.value = isOutside.value
      ? await fetchOutsideBankLedger(String(route.params.number))
      : await fetchBankLedger(Number(route.params.id))
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value =
        errorStatus(error) === 404
          ? 'This bank account was not found.'
          : errorMessage(error, 'Could not load the ledger. Please try again.')
  }
}
watch(() => [route.params.id, route.params.number], load, { immediate: true })

/** Our account (with is_active) or the outside one. */
const ours = computed(() =>
  ledger.value && 'is_active' in ledger.value.account ? ledger.value.account : null,
)
const outside = computed(() =>
  ledger.value && !('is_active' in ledger.value.account) ? ledger.value.account : null,
)

/** Our account held by another person: company money kept in their account. */
const heldBy = computed(() => ours.value?.held_by ?? null)

const money = (value: number) => `৳ ${formatMoney(value)}`
const printRoute = (row: BankLedger['rows'][number]) => ({
  name: row.kind === 'receipt' ? 'accounts-cash-receipt-print' : 'accounts-cash-payment-print',
  params: { id: row.id },
})

const cards = computed(
  () =>
    [
      {
        key: 'money_in',
        label: isOutside.value
          ? 'Received from this bank'
          : heldBy.value
            ? 'Company money given'
            : 'Money in',
        tone: 'border-l-green-600 text-green-900',
      },
      {
        key: 'money_out',
        label: isOutside.value
          ? 'Paid to this bank'
          : heldBy.value
            ? 'Bills paid from it'
            : 'Money out',
        tone: 'border-l-red-600 text-red-900',
      },
      {
        key: 'balance',
        label: isOutside.value
          ? 'Net (received − paid)'
          : heldBy.value
            ? 'Company money still with them'
            : 'Final balance',
        tone: 'border-l-primary-600 text-primary-900',
      },
    ] as const,
)
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <RouterLink
      :to="{ name: 'accounts-bank-accounts' }"
      class="text-sm font-semibold text-primary-700 hover:underline"
      data-back
    >
      ← Bank Accounts
    </RouterLink>

    <div v-if="loadError" role="alert" class="glass-card mt-4 space-y-4 p-10 text-center">
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!ledger" class="mt-8 text-center text-muted">Loading the ledger…</p>

    <template v-else>
      <div v-if="ours" class="mt-2">
        <h1 class="text-2xl font-bold text-primary-900 sm:text-3xl" data-title>
          {{ ours.bank_name }}, {{ ours.branch }}
        </h1>
        <p class="mt-1 text-sm text-muted">
          {{ ours.account_name }} ·
          <span class="font-mono">{{ ours.account_number }}</span>
          <span v-if="heldBy" class="font-semibold text-amber-800" data-held-by>
            · Held by {{ heldBy }} (company money)</span
          >
          <span
            v-if="!ours.is_active"
            class="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-300"
            >Inactive</span
          >
        </p>
        <p v-if="heldBy" class="mt-1 text-xs text-muted">
          {{ heldBy }}'s account holding company money. Money put into it and the bills paid from it
          (approved entries only).
        </p>
        <p v-else class="mt-1 text-xs text-muted">
          Our account. Approved bank receipts into it and bank payments from it. Entries waiting for
          approval are not counted.
        </p>
      </div>
      <div v-else-if="outside" class="mt-2">
        <p class="text-xs font-semibold tracking-wider text-amber-800 uppercase">
          Other bank (not ours)
        </p>
        <h1 class="text-2xl font-bold text-primary-900 sm:text-3xl" data-title>
          {{ outside.bank_name || 'Bank'
          }}<template v-if="outside.branch">, {{ outside.branch }}</template>
        </h1>
        <p class="mt-1 text-sm text-muted">
          {{ outside.account_name || '—' }} ·
          <span class="font-mono">{{ outside.account_number }}</span>
          <template v-if="outside.names.length"> · {{ outside.names.join(', ') }}</template>
        </p>
        <p class="mt-1 text-xs text-muted">
          Approved bank receipts that came from this account and bank payments sent to it.
        </p>
      </div>

      <dl class="mt-5 grid gap-4 sm:grid-cols-3" data-cards>
        <div
          v-for="c in cards"
          :key="c.key"
          class="rounded-xl border border-l-4 border-slate-200 bg-white p-4 shadow-sm"
          :class="c.tone"
          :data-card="c.key"
        >
          <dt class="text-sm font-medium">{{ c.label }}</dt>
          <dd
            class="mt-1 text-2xl font-bold tabular-nums"
            :class="c.key === 'balance' && ledger.balance < 0 ? 'text-red-700' : ''"
          >
            {{ money(ledger[c.key]) }}
          </dd>
        </div>
      </dl>

      <section class="glass-card mt-6 p-4 sm:p-6" aria-label="Ledger">
        <p v-if="ledger.rows.length === 0" class="py-10 text-center text-muted" data-empty>
          No approved money in or out of this account yet.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm" data-ledger>
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Date</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Entry</th>
                <th scope="col" class="py-3 pr-4 font-semibold">
                  {{ heldBy ? 'Paid to / From' : 'From / To' }}
                </th>
                <th v-if="heldBy" scope="col" class="py-3 pr-4 font-semibold">Purpose</th>
                <th scope="col" class="py-3 pr-4 font-semibold">
                  {{ isOutside ? 'Our account' : 'Their bank' }}
                </th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">
                  {{ heldBy ? 'In' : 'Money in' }}
                </th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">
                  {{ heldBy ? 'Out (bills)' : 'Money out' }}
                </th>
                <th scope="col" class="py-3 text-right font-semibold">Balance</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr
                v-for="row in ledger.rows"
                :key="`${row.kind}-${row.id}`"
                class="align-top"
                :data-row="`${row.kind}-${row.id}`"
              >
                <td class="py-3 pr-4 whitespace-nowrap tabular-nums">
                  {{ toDisplayDate(row.date) }}
                </td>
                <td class="py-3 pr-4">
                  <RouterLink
                    :to="printRoute(row)"
                    target="_blank"
                    class="font-mono font-semibold text-primary-700 hover:underline"
                    >{{ row.number }}</RouterLink
                  >
                  <span class="block text-xs text-muted">{{ row.detail }}</span>
                </td>
                <td class="py-3 pr-4">{{ row.name }}</td>
                <td v-if="heldBy" class="py-3 pr-4" data-purpose>{{ row.purpose || '—' }}</td>
                <td class="py-3 pr-4 text-slate-600">
                  {{ (isOutside ? row.our_account : row.other_bank) || '—' }}
                </td>
                <td class="py-3 pr-4 text-right text-green-800 tabular-nums">
                  {{ row.money_in ? money(row.money_in) : '' }}
                </td>
                <td class="py-3 pr-4 text-right text-red-800 tabular-nums">
                  {{ row.money_out ? money(row.money_out) : '' }}
                </td>
                <td
                  class="py-3 text-right font-semibold tabular-nums"
                  :class="row.balance < 0 ? 'text-red-700' : 'text-ink'"
                >
                  {{ money(row.balance) }}
                </td>
              </tr>
            </tbody>
            <tfoot class="border-t-2 border-stroke font-bold" data-totals>
              <tr>
                <th scope="row" :colspan="heldBy ? 5 : 4" class="py-3 pr-4 text-left">Total</th>
                <td class="py-3 pr-4 text-right text-green-800 tabular-nums">
                  {{ money(ledger.money_in) }}
                </td>
                <td class="py-3 pr-4 text-right text-red-800 tabular-nums">
                  {{ money(ledger.money_out) }}
                </td>
                <td class="py-3 text-right tabular-nums">{{ money(ledger.balance) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
