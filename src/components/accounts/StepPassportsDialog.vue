<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { fetchStepPassports } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { businessToday, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { can } from '@/lib/permissions'
import { downloadCsvRows, escapeHtml, headingHtml, listTableHtml, printPage } from '@/lib/printList'
import type { StepDueRow, StepKey, StepPassport } from '@/types/accounts'

/**
 * The passports behind one count of the Passport Step Payment report (user, 2026-12-30): a
 * reference and company's passports that have done the step, with No., name, passport number,
 * reference and company; Print (the list alone) and Export CSV. Above the list, in short, what
 * the step costs, what was paid and what is due, as on the report's row (user, 2026-12-30);
 * printed first, then the list.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  row: StepDueRow | null
  step: { key: StepKey; label: string } | null
}>()

const passports = ref<StepPassport[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
let request = 0

async function load() {
  if (!props.row || !props.step) return
  const current = ++request
  loading.value = true
  error.value = null
  passports.value = []
  try {
    const result = await fetchStepPassports({
      reference_id: props.row.reference.id,
      company_id: props.row.company.id,
      step: props.step.key,
    })
    if (current === request) passports.value = result
  } catch (err) {
    if (current === request && errorStatus(err) !== 401)
      error.value = errorMessage(err, 'Could not load the passports. Please try again.')
  } finally {
    if (current === request) loading.value = false
  }
}
watch(open, (isOpen) => isOpen && load(), { immediate: true })

const title = computed(() => `${props.step?.label ?? ''}: ${passports.value.length} passports`)
const referenceName = (r: { code: string | null; name: string }) =>
  r.code ? `${r.name} (${r.code})` : r.name
const subtitle = computed(() =>
  props.row ? `${referenceName(props.row.reference)} · ${props.row.company.name}` : '',
)

/** Short amounts, as on the report: no .00. */
const money = (value: number) =>
  Math.abs(value) < 0.005 ? '0' : formatMoney(value).replace(/\.00$/, '')

/**
 * The step's money: passports × rate = total, less paid, due. A reference without step
 * amounts owes the whole price (no split by step): its row's figures, without a rate.
 */
const payment = computed(() => {
  const row = props.row
  const key = props.step?.key
  if (!row || !key) return null
  const qty = row.steps[key].qty
  if (!row.has_steps)
    return { qty, rate: null, total: row.total, paid: Math.min(row.paid, row.total), due: row.due }
  const cell = row.steps[key]
  return { qty, rate: cell.rate, total: cell.total, paid: cell.paid, due: cell.due }
})
/** "Fit: 6 passports × 1,00,000", "… whole price" or "… (rates vary)". */
const chargeLine = computed(() => {
  const p = payment.value
  if (!p) return ''
  const what = `${props.step?.label}: ${p.qty} passports`
  if (!props.row?.has_steps) return `${what}, whole price`
  return p.rate === null ? `${what} (rates vary)` : `${what} × ${money(p.rate)}`
})
const dueTone = computed(() =>
  (payment.value?.due ?? 0) > 0.004 ? 'text-red-700' : 'text-green-800',
)

const HEADINGS = ['#', 'No.', 'Name', 'Passport number', 'Reference', 'Company']
const cells = (p: StepPassport, i: number) => [
  String(i + 1),
  p.entry_no === null ? '' : String(p.entry_no),
  p.passport_name,
  p.passport_number,
  referenceName(p.reference),
  p.company.name,
]

const fileName = () => {
  const reference = props.row?.reference.code || props.row?.reference.name || 'reference'
  const safe = `${props.step?.label ?? 'step'}-${reference}`.replace(/[^\w-]+/g, '-')
  return `step-${safe}-${toDisplayDate(businessToday())}.csv`.toLowerCase()
}

/** Export CSV: the rows as shown. */
function exportCsv() {
  downloadCsvRows(fileName(), HEADINGS, passports.value.map(cells))
}

/**
 * Print: the reference's name and RL number, its account summary set out as an accountant
 * would (charge, less paid, due), then the list.
 */
function print() {
  const row = props.row!
  const p = payment.value!
  const code = [row.reference.code, row.reference.rl_number ? `RL ${row.reference.rl_number}` : '']
    .filter(Boolean)
    .join(' · ')
  const line = (label: string, amount: number, cls = '') =>
    `<tr${cls ? ` class="${cls}"` : ''}><td>${escapeHtml(label)}</td><td>${escapeHtml(money(amount))}</td></tr>`
  printPage(
    title.value,
    headingHtml(row.reference.name, [
      code,
      `Company: ${row.company.name} · Step: ${props.step?.label ?? ''}`,
    ]) +
      `<h2>Account Summary</h2><table class="summary">${line(chargeLine.value, p.total)}${line('Less: Paid', p.paid)}${line('Due', p.due, 'due')}</table>` +
      `<h2>Passport List (${passports.value.length})</h2>` +
      listTableHtml(HEADINGS, passports.value.map(cells)),
  )
}
</script>

<template>
  <BaseDialog v-model:open="open" :title="title" wide data-step-passports>
    <p class="-mt-3 mb-4 text-sm text-muted" data-step-passports-subtitle>{{ subtitle }}</p>

    <p v-if="error" role="alert" class="py-4 text-red-700">
      {{ error }}
      <button type="button" class="ml-2 font-semibold underline" @click="load">Try again</button>
    </p>
    <p v-else-if="loading" class="py-10 text-center text-sm text-muted">Loading…</p>
    <template v-else>
      <!-- The step's money in one short line (user, 2026-12-30). -->
      <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p v-if="payment" class="text-sm text-slate-700 tabular-nums" data-step-payment>
          {{ chargeLine }} = <span class="font-semibold text-ink">{{ money(payment.total) }}</span>
          <span class="mx-1 text-slate-400" aria-hidden="true">·</span> Paid
          <span class="font-semibold text-green-800">{{ money(payment.paid) }}</span>
          <span class="mx-1 text-slate-400" aria-hidden="true">·</span> Due
          <span class="font-bold" :class="dueTone" data-payment-due>{{ money(payment.due) }}</span>
        </p>
        <div class="ml-auto flex gap-2">
          <button
            v-if="can('reports.export')"
            type="button"
            class="btn btn-white text-sm"
            :disabled="!passports.length"
            data-export
            @click="exportCsv"
          >
            Export CSV
          </button>
          <button
            type="button"
            class="btn btn-primary text-sm"
            :disabled="!passports.length"
            data-print-list
            @click="print"
          >
            Print
          </button>
        </div>
      </div>
      <div class="max-h-[60vh] overflow-auto rounded-lg border border-stroke">
        <table class="w-full text-left text-sm whitespace-nowrap">
          <thead class="sticky top-0 bg-slate-100 text-xs tracking-wide text-slate-600 uppercase">
            <tr>
              <th v-for="h in HEADINGS" :key="h" scope="col" class="px-3 py-2 whitespace-nowrap">
                {{ h }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(p, i) in passports"
              :key="p.id"
              class="border-t border-stroke"
              data-step-passport
            >
              <td class="px-3 py-2 text-muted tabular-nums">{{ i + 1 }}</td>
              <td class="px-3 py-2 font-bold text-tone-flame tabular-nums">{{ p.entry_no }}</td>
              <td class="px-3 py-2 font-semibold text-ink">{{ p.passport_name }}</td>
              <td class="px-3 py-2 tabular-nums">{{ p.passport_number }}</td>
              <td class="px-3 py-2">{{ referenceName(p.reference) }}</td>
              <td class="px-3 py-2">{{ p.company.name }}</td>
            </tr>
            <tr v-if="!passports.length">
              <td :colspan="HEADINGS.length" class="px-3 py-8 text-center text-muted">
                No passports.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </BaseDialog>
</template>
