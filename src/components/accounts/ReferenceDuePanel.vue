<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fetchPartyPassports } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { PartyPassportGroups } from '@/types/accounts'

/**
 * On a cash receipt from a party (user, 2026-12-19): what the reference owes now, by company.
 * The money belongs to the reference, not to ticked passports: it pays Fit first, then Calling,
 * Visa and Flight; what is over stays as the reference's advance. When editing, the receipt's
 * own money is left out (`receiptId`). `amount` shows what is left after this receipt.
 */
const props = defineProps<{ partyId: number; receiptId: number | null; amount: number | null }>()

const result = ref<PartyPassportGroups | null>(null)
const loadError = ref<string | null>(null)

let request = 0
watch(
  () => [props.partyId, props.receiptId] as const,
  async ([partyId, receiptId]) => {
    const current = ++request
    result.value = null
    loadError.value = null
    try {
      const data = await fetchPartyPassports(partyId, receiptId ? { receipt_id: receiptId } : {})
      if (current === request) result.value = data
    } catch (error) {
      if (current === request && errorStatus(error) !== 401)
        loadError.value = errorMessage(error, 'Could not load what this party owes.')
    }
  },
  { immediate: true },
)

const round = (value: number) => Math.round(value * 100) / 100
const companies = computed(() =>
  (result.value?.data ?? [])
    .map((g) => ({
      id: g.company.id,
      name: g.company.name,
      due: round(g.passports.reduce((sum, p) => sum + (p.due ?? 0), 0)),
      count: g.passports.filter((p) => (p.due ?? 0) > 0.004).length,
    }))
    .filter((c) => c.due > 0.004),
)
const due = computed(() => round(companies.value.reduce((sum, c) => sum + c.due, 0)))
const advance = computed(() => result.value?.meta.advance ?? 0)
/** After this receipt: + still due, - advance. */
const after = computed(() => round(due.value - advance.value - (props.amount ?? 0)))
</script>

<template>
  <section class="rounded-lg border border-stroke p-3 text-sm" aria-label="Due now" data-due-panel>
    <p v-if="loadError" class="text-red-700" role="alert">{{ loadError }}</p>
    <p v-else-if="!result" class="text-muted">Loading what this party owes…</p>
    <template v-else>
      <ul v-if="companies.length" class="space-y-1">
        <li
          v-for="c in companies"
          :key="c.id"
          class="flex justify-between gap-3"
          :data-due-company="c.id"
        >
          <span
            >{{ c.name }}
            <span class="text-muted"
              >· {{ c.count }} {{ c.count === 1 ? 'passport' : 'passports' }}</span
            ></span
          >
          <span class="tabular-nums">৳ {{ formatMoney(c.due) }}</span>
        </li>
      </ul>
      <p class="flex justify-between gap-3 font-semibold text-ink" data-due-total>
        <span>Due now</span><span class="tabular-nums">৳ {{ formatMoney(due) }}</span>
      </p>
      <p v-if="advance > 0.004" class="flex justify-between gap-3 text-sky-700" data-due-advance>
        <span>Advance already held</span
        ><span class="tabular-nums">৳ {{ formatMoney(advance) }}</span>
      </p>
      <p
        v-if="amount"
        class="mt-1 flex justify-between gap-3 border-t border-stroke pt-1 font-semibold"
        :class="after > 0.004 ? 'text-red-700' : 'text-green-800'"
        data-due-after
      >
        <span>{{ after < -0.004 ? 'Advance after this receipt' : 'Due after this receipt' }}</span
        ><span class="tabular-nums">৳ {{ formatMoney(Math.abs(after)) }}</span>
      </p>
      <p class="mt-2 text-xs text-muted">
        The money is for the whole party: it pays Fit first, then Calling, Visa and Flight. Any
        extra stays as their advance.
      </p>
    </template>
  </section>
</template>
