<script setup lang="ts">
/**
 * The total cards over a cash list (Cash Receive, Cash Payment, Deposit / Withdrawal), like the
 * Payment Report's Financial Summary boxes (user, 2026-12-24): a coloured left edge, a small
 * label and the amount on one line.
 */
export interface TotalCard {
  key: string
  label: string
  value: string | number
  /** Edge and label colours, e.g. "border-l-green-700 text-green-800". */
  tone: string
  /** Background for a card that stands out (the total). */
  fill?: string
  /** Kept data attributes (e.g. data-total-amount). */
  attrs?: Record<string, string>
}

defineProps<{ cards: TotalCard[]; columns: string }>()
</script>

<template>
  <dl class="mt-4 grid grid-cols-2 gap-3" :class="columns" data-totals>
    <div
      v-for="card in cards"
      :key="card.key"
      class="min-w-0 rounded-r-lg border border-l-[6px] border-slate-200 px-4 py-3 shadow-sm"
      :class="[card.tone, card.fill ?? 'bg-white']"
      :data-card="card.key"
      v-bind="card.attrs"
    >
      <dt class="text-xs font-bold tracking-wide uppercase">{{ card.label }}</dt>
      <dd class="mt-1.5 text-lg font-bold whitespace-nowrap text-ink tabular-nums">
        {{ card.value }}
      </dd>
    </div>
  </dl>
</template>
