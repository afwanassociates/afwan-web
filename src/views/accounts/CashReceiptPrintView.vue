<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchCashReceipt } from '@/api/accounts'
import { company } from '@/data/company'
import { formatMoney } from '@/lib/accounts'
import { takaInWords } from '@/lib/amountInWords'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage } from '@/lib/errors'
import type { CashReceipt } from '@/types/accounts'

/**
 * A cash receipt's print view (money receipt), opened in its own tab from the Payment Report
 * and the Cash Receive list: the letterhead, who paid, the amount in figures and in words, how
 * it was paid, what it pays for (the companies and their passports, no amount per company:
 * money is followed per party, user 2026-12-06), who prepared and approved it, and signatures.
 * Without the staff menu, so only the receipt prints. A receipt not approved yet says so.
 */
const route = useRoute()
const receipt = ref<CashReceipt | null>(null)
const loadError = ref<string | null>(null)

watch(
  () => Number(route.params.id),
  async (id) => {
    receipt.value = null
    loadError.value = null
    try {
      receipt.value = await fetchCashReceipt(id)
      document.title = `Money receipt ${receipt.value.receipt_no}`
    } catch (error) {
      loadError.value = errorMessage(error, 'Could not load the receipt. Please try again.')
    }
  },
  { immediate: true },
)

/** The phone in the company details may still be a [placeholder]: left off the letterhead. */
const phone = company.phone.startsWith('[') ? null : company.phone

const passportCount = computed(
  () => receipt.value?.companies?.reduce((sum, c) => sum + c.passports.length, 0) ?? 0,
)

const paidBy = computed(() => {
  const r = receipt.value
  if (!r) return ''
  if (r.payment_method === 'bank') {
    const account = r.bank_account_number
      ? ` · ${r.bank_account_name ?? ''} ${r.bank_account_number}`.trimEnd()
      : ''
    return `${r.payment_method_label}: ${r.bank_name ?? ''}, ${r.bank_branch ?? ''}${account}`
  }
  if (r.payment_method === 'mobile_banking') {
    return `${r.payment_method_label}: ${r.mobile_provider_label ?? ''}, ${r.mobile_number ?? ''}`
  }
  return r.payment_method_label
})

/** What it is for: a party's business (Recruitment · Malaysia), else the receipt type (Capital). */
const forText = computed(() => {
  const r = receipt.value
  if (!r) return ''
  return [
    r.business_type_label ?? r.receipt_type_label,
    r.country?.name,
    r.owner_loan ? `loan ${r.owner_loan.payment_no}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
})

/** Not approved yet (or returned): printed across the receipt, so it is not taken as final. */
const notFinal = computed(() =>
  receipt.value && receipt.value.status !== 'approved'
    ? receipt.value.status === 'pending'
      ? 'Waiting approval'
      : 'Returned for correction'
    : null,
)

function print() {
  window.print()
}
</script>

<template>
  <main id="main-content" class="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
    <!-- Screen only: print and close -->
    <div class="mx-auto mb-4 flex max-w-3xl justify-end gap-2 px-4 print:hidden">
      <button
        v-if="receipt"
        type="button"
        class="btn btn-primary text-sm"
        data-print
        @click="print"
      >
        Print
      </button>
    </div>

    <p
      v-if="loadError"
      role="alert"
      class="mx-auto max-w-3xl rounded-lg bg-white p-6 text-center text-red-700"
      data-error
    >
      {{ loadError }}
    </p>
    <p v-else-if="!receipt" class="mx-auto max-w-3xl p-6 text-center text-muted">
      Loading the receipt…
    </p>

    <article
      v-else
      class="relative mx-auto max-w-3xl overflow-hidden bg-white p-8 text-sm text-slate-900 shadow-md print:max-w-none print:p-0 print:shadow-none"
      data-receipt-print
    >
      <!-- Not final: across the page -->
      <p
        v-if="notFinal"
        class="pointer-events-none absolute inset-0 flex items-center justify-center text-6xl font-black tracking-widest text-red-600/10 uppercase select-none"
        style="transform: rotate(-24deg)"
        aria-hidden="true"
      >
        {{ notFinal }}
      </p>

      <!-- Letterhead -->
      <header class="flex items-start justify-between gap-6 border-b-2 border-primary-900 pb-4">
        <div>
          <img src="/images/logo.png" :alt="company.name" class="h-12 w-auto" />
          <p class="mt-2 text-xs leading-snug text-slate-600">
            <template v-for="line in company.address" :key="line">{{ line }}<br /></template>
            {{ company.email }}<template v-if="phone"> · {{ phone }}</template>
          </p>
        </div>
        <div class="text-right">
          <h1 class="text-xl font-bold tracking-wide text-primary-900 uppercase">Money Receipt</h1>
          <p class="mt-1 font-mono text-base font-semibold" data-receipt-no>
            {{ receipt.receipt_no }}
          </p>
          <p class="text-slate-600">Date: {{ toDisplayDate(receipt.date) }}</p>
        </div>
      </header>

      <p
        v-if="notFinal"
        class="mt-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800"
        data-not-final
      >
        {{ notFinal }}: this receipt is not final until the Accounts &amp; Finance Head approves it.
      </p>

      <!-- Who paid -->
      <section class="mt-5">
        <p class="text-xs text-slate-500 uppercase">Received with thanks from</p>
        <p class="text-base font-bold" data-party>
          {{ receipt.party.name }}
          <span v-if="receipt.party.code" class="font-mono text-sm font-normal text-slate-600">
            ({{ receipt.party.code }})</span
          >
        </p>
        <p class="text-slate-600">
          <template v-if="receipt.party.mobile">Mobile: {{ receipt.party.mobile }}</template>
          <template v-if="receipt.party.mobile && receipt.party.address"> · </template>
          <template v-if="receipt.party.address">{{ receipt.party.address }}</template>
        </p>
      </section>

      <!-- The amount -->
      <section class="mt-5 rounded border border-slate-300">
        <div class="flex items-center justify-between gap-4 bg-slate-50 px-4 py-3">
          <span class="font-semibold">Amount received</span>
          <span class="text-2xl font-bold tabular-nums" data-amount
            >৳ {{ formatMoney(receipt.amount) }}</span
          >
        </div>
        <p class="border-t border-slate-300 px-4 py-2" data-amount-words>
          <span class="text-slate-500">In words:</span>
          <span class="font-semibold"> {{ takaInWords(receipt.amount) }}</span>
        </p>
      </section>

      <!-- Details -->
      <dl class="mt-5 grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5">
        <dt class="text-slate-500">Paid by</dt>
        <dd data-paid-by>{{ paidBy }}</dd>
        <dt class="text-slate-500">For</dt>
        <dd data-for>{{ forText }}</dd>
        <template v-if="receipt.note">
          <dt class="text-slate-500">Note</dt>
          <dd>{{ receipt.note }}</dd>
        </template>
      </dl>

      <!-- What it pays for: companies and passports, no amount per company -->
      <section v-if="receipt.companies?.length" class="mt-5" data-for-passports>
        <h2 class="text-xs font-semibold text-slate-500 uppercase">
          For {{ passportCount }} {{ passportCount === 1 ? 'passport' : 'passports' }}
        </h2>
        <div
          v-for="c in receipt.companies"
          :key="c.company_id"
          class="mt-2 break-inside-avoid"
          :data-company="c.company_id"
        >
          <p class="font-semibold">
            {{ c.company_name ?? '—' }}
            <span class="font-normal text-slate-600">
              · {{ c.passports.length }} {{ c.passports.length === 1 ? 'passport' : 'passports' }} ·
              {{ c.is_full_payment ? 'Full payment' : 'Part payment' }}
            </span>
          </p>
          <table v-if="c.passports.length" class="mt-1 w-full border-collapse text-xs">
            <thead>
              <tr class="border-b border-slate-300 text-left text-slate-500">
                <th scope="col" class="w-12 py-1 pr-2 font-medium">SL</th>
                <th scope="col" class="py-1 pr-2 font-medium">Name</th>
                <th scope="col" class="py-1 font-medium">Passport no.</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in c.passports" :key="p.id" class="border-b border-slate-200">
                <td class="py-1 pr-2 font-mono">{{ p.entry_no }}</td>
                <td class="py-1 pr-2">{{ p.passport_name }}</td>
                <td class="py-1 font-mono">{{ p.passport_number }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Who prepared and approved it -->
      <p class="mt-5 text-xs text-slate-500" data-people>
        Prepared by {{ receipt.prepared_by ?? receipt.created_by ?? '—' }}
        <template v-if="receipt.approved_by">
          · Approved by {{ receipt.approved_by }}
          <template v-if="receipt.approved_at">
            on {{ toDisplayDate(receipt.approved_at.slice(0, 10)) }}</template
          >
        </template>
      </p>

      <!-- Signatures -->
      <div class="mt-16 grid grid-cols-2 gap-16 text-center text-xs text-slate-600">
        <p class="border-t border-slate-400 pt-1">Received by (party)</p>
        <p class="border-t border-slate-400 pt-1">Authorized signature · {{ company.name }}</p>
      </div>

      <p class="mt-6 text-center text-[10px] text-slate-400">
        Computer-generated receipt · {{ company.name }}
      </p>
    </article>
  </main>
</template>
