<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PrintDocument from '@/components/accounts/PrintDocument.vue'
import { fetchCashTransfer } from '@/api/accounts'
import { company } from '@/data/company'
import { errorMessage } from '@/lib/errors'
import type { CashTransfer } from '@/types/accounts'

/**
 * A deposit or withdrawal's print view (voucher), opened in its own tab from the Deposit /
 * Withdrawal list and the Cash Book: which way the money moved (cash in hand to a bank or
 * mobile wallet, or back), the account, the cheque or deposit slip, and who carried it. The
 * letterhead, amount, approval and signatures are PrintDocument's.
 */
const route = useRoute()
const transfer = ref<CashTransfer | null>(null)
const loadError = ref<string | null>(null)

watch(
  () => Number(route.params.id),
  async (id) => {
    transfer.value = null
    loadError.value = null
    try {
      transfer.value = await fetchCashTransfer(id)
      const kind = transfer.value.direction === 'deposit' ? 'Deposit' : 'Withdrawal'
      document.title = `${kind} voucher ${transfer.value.transfer_no}`
    } catch (error) {
      loadError.value = errorMessage(error, 'Could not load the entry. Please try again.')
    }
  },
  { immediate: true },
)

const isDeposit = computed(() => transfer.value?.direction === 'deposit')

const doc = computed(() => {
  const t = transfer.value
  if (!t) return null
  return {
    title: isDeposit.value ? 'Deposit Voucher' : 'Withdrawal Voucher',
    number: t.transfer_no,
    date: t.date,
    status: t.status,
    amountLabel: isDeposit.value ? 'Amount deposited' : 'Amount withdrawn',
    amount: t.amount,
    preparedBy: t.prepared_by ?? t.created_by ?? null,
    approvedBy: t.approved_by ?? null,
    approvedAt: t.approved_at,
    cancelledBy: t.cancelled_by ?? null,
    cancelledAt: t.cancelled_at ?? null,
    cancelReason: t.cancel_reason ?? null,
    signatures: [
      isDeposit.value ? 'Deposited by' : 'Withdrawn by',
      'Prepared by',
      `Authorized signature · ${company.name}`,
    ],
  }
})

/** The bank (and branch) or the mobile wallet. */
const account = computed(() => {
  const t = transfer.value
  if (!t) return ''
  if (t.channel === 'bank') return [t.bank_name, t.bank_branch].filter(Boolean).join(', ')
  return [t.mobile_provider_label, t.mobile_number].filter(Boolean).join(', ')
})

/** "Cash in hand → Bank" for a deposit, the other way for a withdrawal. */
const movement = computed(() => {
  const t = transfer.value
  if (!t) return ''
  return isDeposit.value ? `Cash in hand → ${t.channel_label}` : `${t.channel_label} → Cash in hand`
})
</script>

<template>
  <PrintDocument noun="the entry" :error="loadError" :doc="doc">
    <template v-if="transfer" #who>
      <p class="text-xs text-slate-500 uppercase">{{ transfer.direction_label }}</p>
      <p class="text-base font-bold" data-movement>{{ movement }}</p>
      <p class="text-slate-600" data-account>{{ account }}</p>
    </template>

    <dl v-if="transfer" class="mt-5 grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5">
      <template v-if="transfer.cheque_no">
        <dt class="text-slate-500">Cheque no.</dt>
        <dd data-cheque>{{ transfer.cheque_no }}</dd>
      </template>
      <template v-if="transfer.deposit_slip_no">
        <dt class="text-slate-500">Deposit slip no.</dt>
        <dd data-slip>{{ transfer.deposit_slip_no }}</dd>
      </template>
      <template v-if="transfer.reference_name">
        <dt class="text-slate-500">{{ isDeposit ? 'Deposited by' : 'Withdrawn by' }}</dt>
        <dd data-carrier>
          {{ transfer.reference_name
          }}<template v-if="transfer.reference_mobile"> · {{ transfer.reference_mobile }}</template
          ><template v-if="transfer.reference_nid_passport">
            · NID / passport {{ transfer.reference_nid_passport }}</template
          >
        </dd>
      </template>
      <template v-if="transfer.note">
        <dt class="text-slate-500">Note</dt>
        <dd>{{ transfer.note }}</dd>
      </template>
    </dl>
  </PrintDocument>
</template>
