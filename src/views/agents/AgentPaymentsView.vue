<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { listAgentPayments } from '@/api/agents'
import ListPager from '@/components/accounts/ListPager.vue'
import { usePageHeading } from '@/composables/usePageHeading'
import { perPage } from '@/composables/usePerPage'
import { formatMoney } from '@/lib/accounts'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { AgentPaymentsRow } from '@/types/agents'

/**
 * Agent payments (the accounts team): what the company paid each recruitment agent. Agents have
 * no rate and are paid in part payments only, so there is no due: the counted passports,
 * the total paid and the average paid per counted passport.
 */
const HEADING = {
  title: 'Processing Agent Payments',
  subtitle: 'Part payments to recruitment agents (Cash Management → Payment).',
}
usePageHeading(() => HEADING)

const route = useRoute()
const rows = shallowRef<AgentPaymentsRow[] | null>(null)
const loadError = ref<string | null>(null)

async function load() {
  loadError.value = null
  try {
    rows.value = await listAgentPayments()
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the agent payments.')
  }
}
load()

const totals = computed(() =>
  (rows.value ?? []).reduce(
    (t, r) => ({
      counted: t.counted + r.counted_passports,
      paid: t.paid + r.total_paid,
      pending: t.pending + r.pending_amount,
    }),
    { counted: 0, paid: 0, pending: 0 },
  ),
)

/** The three totals over the table: label, value, colours and icon (24×24, stroked). */
const TOTAL_CARDS = [
  {
    key: 'counted',
    label: 'Counted passports',
    value: () => String(totals.value.counted),
    tone: 'border-sky-200 border-l-sky-600 text-sky-900',
    chip: 'bg-sky-50 text-sky-700 ring-sky-200',
    icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 15l2 2 4-4',
  },
  {
    key: 'paid',
    label: 'Total paid',
    value: () => `৳ ${formatMoney(totals.value.paid)}`,
    tone: 'border-green-200 border-l-green-600 text-green-900',
    chip: 'bg-green-50 text-green-700 ring-green-200',
    icon: 'M2 7h20v10H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 7v10M18 7v10',
  },
  {
    key: 'pending',
    label: 'Pending approval',
    value: () => `৳ ${formatMoney(totals.value.pending)}`,
    tone: 'border-amber-200 border-l-amber-500 text-amber-900',
    chip: 'bg-amber-50 text-amber-700 ring-amber-200',
    icon: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  },
] as const

/* ---------- Agents, a page at a time (all are loaded; rows per page as on every list) ---------- */

const meta = computed(() => {
  const total = rows.value?.length ?? 0
  const last_page = Math.max(1, Math.ceil(total / perPage.value))
  const asked = Number(route.query.page)
  const current_page = Number.isInteger(asked) && asked > 1 ? Math.min(asked, last_page) : 1
  return { current_page, last_page, per_page: perPage.value, total }
})

const pageRows = computed(() => {
  const start = (meta.value.current_page - 1) * meta.value.per_page
  return (rows.value ?? []).slice(start, start + meta.value.per_page)
})

const pageLink = (page: number) => ({ query: page > 1 ? { page: String(page) } : {} })
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <!-- The title and description are in the header bar (usePageHeading). -->
    <h1 class="sr-only">{{ HEADING.title }}</h1>

    <div v-if="loadError" role="alert" class="glass-card space-y-4 p-6 text-center">
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!rows" class="text-muted">Loading…</p>
    <template v-else>
      <div class="grid gap-4 sm:grid-cols-3" data-totals>
        <div
          v-for="card in TOTAL_CARDS"
          :key="card.key"
          class="flex items-center gap-4 rounded-xl border border-l-4 bg-white px-5 py-4 shadow-md"
          :class="card.tone"
          :data-total="card.key"
        >
          <span
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1"
            :class="card.chip"
            aria-hidden="true"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="card.icon" />
            </svg>
          </span>
          <div class="min-w-0">
            <p class="text-sm font-semibold opacity-80">{{ card.label }}</p>
            <p class="mt-0.5 text-2xl font-bold break-words tabular-nums">{{ card.value() }}</p>
          </div>
        </div>
      </div>

      <section class="glass-card mt-6 p-4 sm:p-6" aria-label="Agents">
        <p v-if="rows.length === 0" class="py-8 text-center text-muted">
          No recruitment agents yet.
        </p>
        <template v-else>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
                <tr>
                  <th scope="col" class="py-3 pr-4 font-semibold">Agent</th>
                  <th scope="col" class="py-3 pr-4 font-semibold">RL No.</th>
                  <th scope="col" class="py-3 pr-4 text-right font-semibold">Counted passports</th>
                  <th scope="col" class="py-3 pr-4 text-right font-semibold">Total paid</th>
                  <th scope="col" class="py-3 pr-4 text-right font-semibold">Pending approval</th>
                  <th scope="col" class="py-3 text-right font-semibold">Average per passport</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-stroke">
                <tr v-for="r in pageRows" :key="r.id" :data-agent-payments="r.id">
                  <th scope="row" class="py-3 pr-4 text-left">
                    <RouterLink
                      :to="{ name: 'accounts-agent-ledger', params: { id: r.id } }"
                      class="font-semibold text-primary-900 hover:underline"
                      >{{ r.name }}</RouterLink
                    >
                    <span class="block text-xs font-normal text-muted"
                      >{{ r.code }}<template v-if="!r.is_active"> · inactive</template></span
                    >
                  </th>
                  <td class="py-3 pr-4 font-mono">{{ r.rl_number }}</td>
                  <td class="py-3 pr-4 text-right tabular-nums">{{ r.counted_passports }}</td>
                  <td class="py-3 pr-4 text-right font-semibold tabular-nums">
                    ৳ {{ formatMoney(r.total_paid) }}
                  </td>
                  <td class="py-3 pr-4 text-right tabular-nums">
                    <template v-if="r.pending_count"
                      >৳ {{ formatMoney(r.pending_amount) }} ({{ r.pending_count }})</template
                    >
                    <template v-else>—</template>
                  </td>
                  <td class="py-3 text-right tabular-nums">
                    {{
                      r.average_per_passport === null
                        ? '—'
                        : `৳ ${formatMoney(r.average_per_passport)}`
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <ListPager :meta="meta" :page-link="pageLink" noun="agents" data-agents-pager />
        </template>
      </section>
    </template>
  </div>
</template>
