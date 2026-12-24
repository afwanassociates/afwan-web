<script setup lang="ts">
import { computed } from 'vue'
import { company } from '@/data/company'
import { formatMoney } from '@/lib/accounts'
import { takaInWords } from '@/lib/amountInWords'
import { toDisplayDate } from '@/lib/dates'
import type { ApprovalStatus } from '@/types/accounts'

/**
 * A printable accounts document (money receipt, payment voucher, deposit / withdrawal
 * voucher), in a page of its own: the Print button (screen only), the letterhead with the
 * title, number and date, the amount in figures and in words, then the page's own details
 * (slots), who prepared and approved it, and the signature lines. While `doc` is null it shows
 * `error`, or that it is loading. An approved entry prints, and since 2026-12-23 one waiting for
 * approval too, with no mark (user, 2026-12-23); a returned one shows that instead.
 */
const props = defineProps<{
  /** What it is, for the loading text ("the receipt"). */
  noun: string
  error: string | null
  doc: {
    title: string
    number: string
    date: string
    status: ApprovalStatus
    amountLabel: string
    amount: number
    preparedBy: string | null
    approvedBy: string | null
    approvedAt: string | null
    /** A cancelled entry prints with a CANCELLED mark, for the record. */
    cancelledBy?: string | null
    cancelledAt?: string | null
    cancelReason?: string | null
    signatures: string[]
  } | null
  /**
   * Show an entry that is not approved yet (for the approver to read), marked as a draft and
   * without the Print button.
   */
  preview?: boolean
}>()

/** The phone in the company details may still be a [placeholder]: left off the letterhead. */
const phone = company.phone.startsWith('[') ? null : company.phone

/** Not approved (yet): waiting, or returned for correction. */
const unapproved = computed(() => {
  const status = props.doc?.status
  if (!status || status === 'approved' || status === 'cancelled') return null
  return status === 'pending' ? 'is waiting for approval' : 'was returned for correction'
})
/** A pending entry prints too (user, 2026-12-23), unmarked; not on a preview page. */
const pendingPrint = computed(() => !props.preview && props.doc?.status === 'pending')
/** A returned entry does not print. */
const blocked = computed(() => (props.preview || pendingPrint.value ? null : unapproved.value))

/** "Prepared by A · Approved by B on 05-12-2026". */
const people = computed(() => {
  const d = props.doc
  if (!d) return ''
  let text = `Prepared by ${d.preparedBy ?? '—'}`
  if (d.approvedBy) {
    text += ` · Approved by ${d.approvedBy}`
    if (d.approvedAt) text += ` on ${toDisplayDate(d.approvedAt.slice(0, 10))}`
  }
  if (d.status === 'cancelled') {
    text += ` · Cancelled by ${d.cancelledBy ?? '—'}`
    if (d.cancelledAt) text += ` on ${toDisplayDate(d.cancelledAt.slice(0, 10))}`
  }
  return text
})

function print() {
  window.print()
}
</script>

<template>
  <main id="main-content" class="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
    <!-- Screen only -->
    <div class="mx-auto mb-4 flex max-w-3xl justify-end gap-2 px-4 print:hidden">
      <slot name="actions" />
      <button
        v-if="doc && (!unapproved || pendingPrint)"
        type="button"
        class="btn btn-primary text-sm"
        data-print
        @click="print"
      >
        Print
      </button>
    </div>

    <p
      v-if="error"
      role="alert"
      class="mx-auto max-w-3xl rounded-lg bg-white p-6 text-center text-red-700"
      data-error
    >
      {{ error }}
    </p>
    <p v-else-if="!doc" class="mx-auto max-w-3xl p-6 text-center text-muted">Loading {{ noun }}…</p>

    <div
      v-else-if="blocked"
      role="alert"
      class="mx-auto max-w-3xl rounded-lg border border-amber-300 bg-white p-6 text-center"
      data-blocked
    >
      <p class="font-semibold text-amber-900">Only approved entries can be printed.</p>
      <p class="mt-1 text-sm text-slate-600">
        {{ doc.number }} {{ blocked }}. Print it once the Accounts &amp; Finance Head approves it.
      </p>
    </div>

    <article
      v-else
      class="relative mx-auto max-w-3xl overflow-hidden bg-white p-8 text-sm text-slate-900 shadow-md print:max-w-none print:p-0.5 print:shadow-none"
      data-print-document
    >
      <!-- A cancelled entry: kept for the record, worth nothing. -->
      <template v-if="doc.status === 'cancelled'">
        <div
          class="pointer-events-none absolute inset-0 flex items-center justify-center"
          aria-hidden="true"
        >
          <span
            class="-rotate-30 rounded-lg border-8 border-red-600/40 px-8 py-2 text-7xl font-black tracking-widest text-red-600/40"
            >CANCELLED</span
          >
        </div>
        <p
          class="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-center text-sm font-semibold text-red-800"
          data-cancelled
        >
          CANCELLED — this entry does not count.<template v-if="doc.cancelReason">
            Reason: “{{ doc.cancelReason }}”</template
          >
        </p>
      </template>

      <p
        v-if="unapproved && !pendingPrint"
        class="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-center text-sm font-semibold text-amber-900 print:hidden"
        data-draft
      >
        DRAFT — {{ doc.number }} {{ unapproved }}. It prints once approved.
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
          <h1 class="text-xl font-bold tracking-wide text-primary-900 uppercase" data-title>
            {{ doc.title }}
          </h1>
          <p class="mt-1 font-mono text-base font-semibold" data-number>{{ doc.number }}</p>
          <p class="text-slate-600">Date: {{ toDisplayDate(doc.date) }}</p>
        </div>
      </header>

      <!-- Who paid, or who was paid -->
      <section class="mt-5">
        <slot name="who" />
      </section>

      <!-- The amount -->
      <section class="mt-5 rounded border border-slate-300">
        <div class="flex items-center justify-between gap-4 bg-slate-50 px-4 py-3">
          <span class="font-semibold">{{ doc.amountLabel }}</span>
          <span class="text-2xl font-bold tabular-nums" data-amount
            >৳ {{ formatMoney(doc.amount) }}</span
          >
        </div>
        <p class="border-t border-slate-300 px-4 py-2" data-amount-words>
          <span class="text-slate-500">In words:</span>
          <span class="font-semibold"> {{ takaInWords(doc.amount) }}</span>
        </p>
      </section>

      <slot />

      <!-- Who prepared and approved it -->
      <p class="mt-5 text-xs text-slate-500" data-people>{{ people }}</p>

      <!-- Signatures -->
      <div
        class="mt-16 grid gap-4 text-center text-xs text-slate-600 sm:gap-6"
        :style="{ gridTemplateColumns: `repeat(${doc.signatures.length}, minmax(0, 1fr))` }"
        data-signatures
      >
        <p v-for="line in doc.signatures" :key="line" class="border-t border-slate-400 pt-1">
          {{ line }}
        </p>
      </div>

      <p class="mt-6 text-center text-[10px] text-slate-400">
        Computer-generated document · {{ company.name }}
      </p>
    </article>
  </main>
</template>

<style>
/* Vouchers print on A4 (user, 2026-12-24): without this the printer's default, often Letter. */
@page {
  size: A4 portrait;
  margin: 12mm;
}
</style>
