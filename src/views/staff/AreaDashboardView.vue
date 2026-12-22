<script setup lang="ts">
import { computed, ref } from 'vue'
import { fetchReportSummary } from '@/api/reports'
import { fetchFinanceSummary } from '@/api/accounts'
import ExpenseTypeChart from '@/components/dashboard/ExpenseTypeChart.vue'
import MoneyFlowChart from '@/components/dashboard/MoneyFlowChart.vue'
import MoneyPlacesChart from '@/components/dashboard/MoneyPlacesChart.vue'
import MonthlyMoneyChart from '@/components/dashboard/MonthlyMoneyChart.vue'
import PassportPipelineChart from '@/components/dashboard/PassportPipelineChart.vue'
import ReferenceDueChart from '@/components/dashboard/ReferenceDueChart.vue'
import { errorMessage } from '@/lib/errors'
import { can } from '@/lib/permissions'
import type { FinanceSummary } from '@/types/accounts'
import type { SummaryCounts } from '@/types/report'

/*
 * ---------- Charts. No accounts summary cards here (user, 2026-12-21: removed for every role;
 * Cash Management keeps them): charts A and B show the same money. The money charts follow
 * Settings → Permissions: Accounts summary. ----------
 */

const showFinance = computed(() => can('accounts.summary'))
/** Chart 4: the Reference Payment Report's figures, for who may open that report. */
const showDues = computed(() => can('report.payment'))

/** Charts A and B (user, 2026-12-21): the money summary as charts, in place of its cards. */
const finance = ref<FinanceSummary | null>(null)
const financeFailed = ref(false)

async function loadFinance() {
  if (!showFinance.value) return
  financeFailed.value = false
  try {
    finance.value = await fetchFinanceSummary()
  } catch {
    financeFailed.value = true
  }
}

loadFinance()

/*
 * ---------- Passport counts: the pipeline chart only (user, 2026-12-21: the Passport summary
 * cards removed for every role). ----------
 */

const summary = ref<SummaryCounts | null>(null)
const summaryError = ref<string | null>(null)
const isSummaryLoading = ref(false)

async function loadSummary() {
  isSummaryLoading.value = true
  summaryError.value = null
  try {
    summary.value = await fetchReportSummary()
  } catch (e) {
    summaryError.value = errorMessage(e, 'Could not load the passport summary.')
  } finally {
    isSummaryLoading.value = false
  }
}

loadSummary()
</script>

<template>
  <!-- The dashboard charts (user, 2026-12-21): money first, then the passports. -->
  <!--
    Rows (user, 2026-12-21): Where the money went and Where the money is now side by side, then
    Top 10 references and Expenses by type side by side, then Money in vs out across. A chart
    alone in its row (the other one not allowed) takes the whole row. One column on smaller screens.
  -->
  <div v-if="showFinance || showDues" class="mb-10 space-y-6" data-charts>
    <div v-if="showFinance" class="grid gap-6 xl:grid-cols-2" data-chart-row="money">
      <MoneyFlowChart :summary="finance" :failed="financeFailed" @retry="loadFinance" />
      <MoneyPlacesChart :summary="finance" :failed="financeFailed" @retry="loadFinance" />
    </div>
    <div class="grid gap-6 xl:grid-cols-2" data-chart-row="dues">
      <ReferenceDueChart v-if="showDues" :class="{ 'xl:col-span-2': !showFinance }" />
      <ExpenseTypeChart v-if="showFinance" :class="{ 'xl:col-span-2': !showDues }" />
    </div>
    <MonthlyMoneyChart v-if="showFinance" />
  </div>

  <h1 class="sr-only">Dashboard</h1>

  <section aria-label="Passport pipeline" :aria-busy="isSummaryLoading" data-passports>
    <div v-if="summaryError" role="alert" class="space-y-3">
      <p class="text-red-700">{{ summaryError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="loadSummary">Try again</button>
    </div>
    <PassportPipelineChart v-else :summary="summary" />
  </section>
</template>
