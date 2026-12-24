<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PrintDocument from '@/components/accounts/PrintDocument.vue'
import { voucherSignatures } from '@/lib/vouchers'
import { fetchCashPayment } from '@/api/accounts'
import { bankText, paymentMethodText } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import type { CashPayment } from '@/types/accounts'

/**
 * A cash payment's print view (payment voucher), opened in its own tab from the Cash Payment
 * list: who was paid (a party, an owner, a recruitment agent or another payee), the amount, how
 * it was paid and what for (refund, owner loan, expense with its category, agent payment; the
 * purpose and bill no.). The letterhead, amount, approval and signatures are PrintDocument's.
 */
const route = useRoute()
const payment = ref<CashPayment | null>(null)
const loadError = ref<string | null>(null)

watch(
  () => Number(route.params.id),
  async (id) => {
    payment.value = null
    loadError.value = null
    try {
      payment.value = await fetchCashPayment(id)
      document.title = `Payment voucher ${payment.value.payment_no}`
    } catch (error) {
      loadError.value = errorMessage(error, 'Could not load the payment. Please try again.')
    }
  },
  { immediate: true },
)

const doc = computed(() => {
  const p = payment.value
  if (!p) return null
  return {
    title: 'Payment Voucher',
    number: p.payment_no,
    date: p.date,
    status: p.status,
    amountLabel: 'Amount paid',
    amount: p.amount,
    preparedBy: p.prepared_by ?? p.created_by ?? null,
    approvedBy: p.approved_by ?? null,
    approvedAt: p.approved_at,
    cancelledBy: p.cancelled_by ?? null,
    cancelledAt: p.cancelled_at ?? null,
    cancelReason: p.cancel_reason ?? null,
    signatures: voucherSignatures('Received by (payee)'),
  }
})

/** The payee's code and contact: a party's or owner's, or an agent's RL number. */
const payeeCode = computed(() => {
  const p = payment.value
  const code = p?.party?.code ?? p?.agent?.code ?? p?.malaysia_agent?.code ?? null
  // An agent's payee name already ends with its code: "Harmony Agency (AG-002)".
  return code && !p!.payee_name.includes(code) ? code : null
})
const payeeContact = computed(() => {
  const p = payment.value
  if (!p) return ''
  if (p.agent) return p.agent.rl_number ?? ''
  if (p.malaysia_agent) return p.malaysia_agent.phone ? `Phone: ${p.malaysia_agent.phone}` : ''
  return [p.party?.mobile ? `Mobile: ${p.party.mobile}` : null, p.party?.address]
    .filter(Boolean)
    .join(' · ')
})

/** What for: the payment type, with an expense's category. */
const forText = computed(() => {
  const p = payment.value
  if (!p) return ''
  return [p.payment_type_label, p.expense_category_label].filter(Boolean).join(' · ')
})
</script>

<template>
  <PrintDocument noun="the payment" :error="loadError" :doc="doc">
    <template v-if="payment" #who>
      <p class="text-xs text-slate-500 uppercase">Paid to</p>
      <p class="text-base font-bold" data-payee>
        {{ payment.payee_name }}
        <span v-if="payeeCode" class="font-mono text-sm font-normal text-slate-600">
          ({{ payeeCode }})</span
        >
      </p>
      <p class="text-slate-600">
        {{ payment.payee_type_label }}<template v-if="payeeContact"> · {{ payeeContact }}</template>
      </p>
    </template>

    <dl v-if="payment" class="mt-5 grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5">
      <dt class="text-slate-500">Paid by</dt>
      <dd data-paid-by>
        {{
          payment.payment_method === 'bank'
            ? payment.payment_method_label
            : paymentMethodText(payment)
        }}
      </dd>
      <template v-if="payment.payment_method === 'bank' && payment.company_bank_account">
        <dt class="text-slate-500">From our account</dt>
        <dd data-our-account>{{ payment.company_bank_account.label }}</dd>
      </template>
      <template v-if="payment.payment_method === 'bank'">
        <dt class="text-slate-500">Receiver bank</dt>
        <dd data-other-bank>{{ bankText(payment) }}</dd>
      </template>
      <!-- Cash deposited to their bank or sent by mobile banking (user, 2026-12-24). -->
      <template v-if="payment.cash_handover === 'bank_deposit'">
        <dt class="text-slate-500">Cash given</dt>
        <dd data-handover>{{ payment.cash_handover_label }}</dd>
        <dt class="text-slate-500">Their bank</dt>
        <dd data-other-bank>{{ bankText(payment) }}</dd>
        <template v-if="payment.deposit_slip_no">
          <dt class="text-slate-500">Deposit slip no.</dt>
          <dd data-slip>{{ payment.deposit_slip_no }}</dd>
        </template>
      </template>
      <template v-if="payment.cash_handover === 'mobile_send'">
        <dt class="text-slate-500">Cash given</dt>
        <dd data-handover>{{ payment.cash_handover_label }}</dd>
        <dt class="text-slate-500">Sent to</dt>
        <dd data-sent-to>{{ payment.mobile_provider_label }}, {{ payment.mobile_number }}</dd>
        <template v-if="payment.mobile_trx_id">
          <dt class="text-slate-500">Transaction ID</dt>
          <dd data-trx>{{ payment.mobile_trx_id }}</dd>
        </template>
      </template>
      <dt class="text-slate-500">For</dt>
      <dd data-for>{{ forText }}</dd>
      <template v-if="payment.purpose">
        <dt class="text-slate-500">Purpose</dt>
        <dd data-purpose>{{ payment.purpose }}</dd>
      </template>
      <template v-if="payment.bill_no">
        <dt class="text-slate-500">Bill no.</dt>
        <dd data-bill-no>{{ payment.bill_no }}</dd>
      </template>
      <template v-if="payment.note">
        <dt class="text-slate-500">Note</dt>
        <dd>{{ payment.note }}</dd>
      </template>
    </dl>
  </PrintDocument>
</template>
