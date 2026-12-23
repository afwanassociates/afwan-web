<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { fetchPaymentReport } from '@/api/accounts'
import ChartCard from '@/components/dashboard/ChartCard.vue'
import { formatMoney } from '@/lib/accounts'
import { barPercent } from '@/lib/dashboardCharts'
import { errorMessage } from '@/lib/errors'
import type { PaymentReport } from '@/types/accounts'

/**
 * Chart 4 (user, 2026-12-21; 15 since 2026-12-22): the 15 references owing the most now (steps done), with the money
 * each holds in advance. The Reference Payment Report's figures, without its passport lists.
 */
const TOP = 15
// Every reference on one page (the report's most). Past 300 references only the first 300 count.
const ALL_REFERENCES = 300

const report = ref<PaymentReport | null>(null)
const error = ref<string | null>(null)

async function load() {
  error.value = null
  try {
    report.value = await fetchPaymentReport({ per_page: ALL_REFERENCES, brief: true })
  } catch (e) {
    error.value = errorMessage(e, 'Could not load the references.')
  }
}
load()

const withMoney = computed(() =>
  (report.value?.data ?? [])
    .map((row) => ({
      id: row.reference.id,
      name: row.reference.name,
      code: row.reference.code,
      due: Math.max(0, row.due_now ?? 0),
      advance: Math.max(0, row.advance_held ?? 0),
    }))
    .filter((row) => row.due > 0 || row.advance > 0)
    .sort((a, b) => b.due - a.due || b.advance - a.advance || a.name.localeCompare(b.name)),
)
const rows = computed(() => withMoney.value.slice(0, TOP))
const max = computed(() => Math.max(0, ...rows.value.flatMap((r) => [r.due, r.advance])))
</script>

<template>
  <ChartCard
    heading-id="chart-dues-heading"
    title="Top 15 references by due now"
    subtitle="Due for steps done, and money held in advance. Click a name for its payment report."
    data-chart="dues"
  >
    <div v-if="error" role="alert" class="space-y-3">
      <p class="text-sm text-red-700">{{ error }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!report" class="py-16 text-center text-sm text-muted">Loading…</p>
    <template v-else>
      <dl class="flex flex-wrap gap-2 text-xs sm:text-sm">
        <div class="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          <dt class="inline font-semibold opacity-80">Total due now</dt>
          <dd class="ml-1 inline font-bold tabular-nums" data-due-total>
            ৳ {{ formatMoney(report.summary.due_now ?? 0) }}
          </dd>
        </div>
        <div
          v-if="(report.summary.advance_held ?? 0) > 0"
          class="rounded-lg bg-sky-50 px-3 py-2 text-sky-900"
        >
          <dt class="inline font-semibold opacity-80">Advance held</dt>
          <dd class="ml-1 inline font-bold tabular-nums" data-advance-total>
            ৳ {{ formatMoney(report.summary.advance_held ?? 0) }}
          </dd>
        </div>
      </dl>

      <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700" aria-hidden="true">
        <li class="flex items-center gap-1.5">
          <span class="size-3 rounded-sm bg-amber-500" />Due now
        </li>
        <li class="flex items-center gap-1.5">
          <span class="size-3 rounded-sm bg-sky-400" />Advance held
        </li>
      </ul>

      <p v-if="rows.length === 0" class="py-12 text-center text-sm text-muted" data-empty>
        No reference owes anything now.
      </p>
      <ol v-else class="mt-3 grid gap-x-8 gap-y-3 lg:grid-cols-2 xl:grid-cols-1">
        <li v-for="(r, i) in rows" :key="r.id" class="min-w-0" data-due-row>
          <div class="flex items-baseline justify-between gap-3 text-xs sm:text-sm">
            <RouterLink
              :to="{ name: 'payment-report-passports', query: { reference_id: String(r.id) } }"
              class="min-w-0 truncate font-semibold text-primary-800 hover:underline"
              :title="r.name"
            >
              <span class="text-muted">{{ i + 1 }}.</span> {{ r.name }}
              <span v-if="r.code" class="font-normal text-muted">({{ r.code }})</span>
            </RouterLink>
            <span class="shrink-0 text-right tabular-nums">
              <span v-if="r.due > 0" class="font-semibold text-amber-900" data-due
                >৳ {{ formatMoney(r.due) }}</span
              >
              <span v-if="r.advance > 0" class="ml-2 font-semibold text-sky-800" data-advance
                >৳ {{ formatMoney(r.advance) }} held</span
              >
            </span>
          </div>
          <div class="mt-1 space-y-0.5" aria-hidden="true">
            <div v-if="r.due > 0" class="h-2.5 rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-amber-500"
                :style="{ width: `${barPercent(r.due, max)}%` }"
              />
            </div>
            <div v-if="r.advance > 0" class="h-2.5 rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-sky-400"
                :style="{ width: `${barPercent(r.advance, max)}%` }"
              />
            </div>
          </div>
        </li>
      </ol>
      <p v-if="withMoney.length > TOP" class="mt-3 text-xs text-muted">
        {{ withMoney.length - TOP }} more references owe money or hold an advance: see the
        <RouterLink
          :to="{ name: 'payment-report-passports' }"
          class="font-semibold text-primary-800 hover:underline"
          >Reference Payment Report</RouterLink
        >.
      </p>
    </template>
  </ChartCard>
</template>
