<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PrintDocument from '@/components/accounts/PrintDocument.vue'
import { fetchCashReceipt } from '@/api/accounts'
import { company } from '@/data/company'
import { bankText, paymentMethodText } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import type { CashReceipt } from '@/types/accounts'

/**
 * A cash receipt's print view (money receipt), opened in its own tab from the Payment Report
 * and the Cash Receive list: who paid, the amount, how it was paid, what it pays for (the
 * companies and their passports, no amount per company: money is followed per party, user
 * 2026-12-06). The letterhead, amount, approval and signatures are PrintDocument's.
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

const doc = computed(() => {
  const r = receipt.value
  if (!r) return null
  return {
    title: 'Money Receipt',
    number: r.receipt_no,
    date: r.date,
    status: r.status,
    amountLabel: 'Amount received',
    amount: r.amount,
    preparedBy: r.prepared_by ?? r.created_by ?? null,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at,
    cancelledBy: r.cancelled_by ?? null,
    cancelledAt: r.cancelled_at ?? null,
    cancelReason: r.cancel_reason ?? null,
    signatures: ['Received by (party)', `Authorized signature · ${company.name}`],
  }
})

const passportCount = computed(
  () => receipt.value?.companies?.reduce((sum, c) => sum + c.passports.length, 0) ?? 0,
)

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
</script>

<template>
  <PrintDocument noun="the receipt" :error="loadError" :doc="doc">
    <template v-if="receipt" #who>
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
    </template>

    <template v-if="receipt">
      <dl class="mt-5 grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5">
        <dt class="text-slate-500">Paid by</dt>
        <dd data-paid-by>
          {{
            receipt.payment_method === 'bank'
              ? receipt.payment_method_label
              : paymentMethodText(receipt)
          }}
        </dd>
        <template v-if="receipt.payment_method === 'bank'">
          <dt class="text-slate-500">Sender bank</dt>
          <dd data-other-bank>{{ bankText(receipt) }}</dd>
        </template>
        <template v-if="receipt.payment_method === 'bank' && receipt.company_bank_account">
          <dt class="text-slate-500">Into our account</dt>
          <dd data-our-account>{{ receipt.company_bank_account.label }}</dd>
        </template>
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
    </template>
  </PrintDocument>
</template>
