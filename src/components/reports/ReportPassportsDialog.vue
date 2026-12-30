<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import LatestStatusText from '@/components/LatestStatusText.vue'
import PerPageSelect from '@/components/PerPageSelect.vue'
import { perPage } from '@/composables/usePerPage'
import { useToast } from '@/composables/useToast'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage } from '@/lib/errors'
import { listGroups } from '@/lib/companyReport'
import { latestStatusDisplay } from '@/lib/latestStatus'
import { can } from '@/lib/permissions'
import { downloadCsvRows, headingHtml, listTableHtml, printPage } from '@/lib/printList'
import type { ReportPassports } from '@/types/report'

/**
 * The passports behind one number of the Company or References report (a row's Medical
 * pending, In process, …, or a totals-row number), grouped like the returned list (by company
 * or by reference, as the API sends them) and paginated inside the dialog. With `printHeading`
 * (the References report, user 2026-12-30): Export CSV and Print of every passport behind the
 * number, printed under the reference's name, code and RL number.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  title: string
  /** Loads one page (the page's own report call, with its filters). */
  fetchPage: (params: { page: number; per_page: number }) => Promise<ReportPassports>
  /** Changes when another number is opened: reload from page 1. */
  loadKey: string
  /** Export CSV and Print: the printed heading (name, then lines) and the CSV's file name. */
  printHeading?: { title: string; lines: string[]; fileName: string }
}>()
const toast = useToast()

const list = shallowRef<ReportPassports | null>(null)
const page = ref(1)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
let requestId = 0

async function load() {
  const request = ++requestId
  isLoading.value = true
  loadError.value = null
  try {
    const result = await props.fetchPage({ page: page.value, per_page: perPage.value })
    if (request !== requestId) return
    list.value = result
  } catch (error) {
    if (request !== requestId) return
    loadError.value = errorMessage(error, 'Could not load the passports. Please try again.')
  } finally {
    if (request === requestId) isLoading.value = false
  }
}

// A new number: from page 1, without the last list.
watch(
  () => [open.value, props.loadKey] as const,
  ([isOpen]) => {
    if (!isOpen) return
    list.value = null
    page.value = 1
    load()
  },
  { immediate: true },
)
watch(perPage, () => {
  if (!open.value) return
  page.value = 1
  load()
})

function goTo(p: number) {
  page.value = p
  load()
}

/** Group headings (the API sorts the passports by company or by reference). */
const groups = computed(() => listGroups(list.value))
const th = 'py-2 pr-4 font-semibold'

/* ---------- Export CSV and Print: every page, not only the one shown ---------- */

const HEADINGS = ['#', 'No.', 'Name', 'Passport no', 'Reference', 'Company', 'Latest status']
const isPreparing = ref(false)

async function allRows(): Promise<string[][]> {
  const rows: string[][] = []
  for (let p = 1, last = 1; p <= last; p++) {
    const result = await props.fetchPage({ page: p, per_page: 300 })
    last = result.meta.last_page
    for (const passport of result.data) {
      const status = latestStatusDisplay(passport.latest_status)
      rows.push([
        String(rows.length + 1),
        passport.entry_no == null ? '' : String(passport.entry_no),
        passport.passport_name,
        passport.passport_number,
        passport.reference?.name ?? '',
        passport.company?.name ?? '',
        passport.latest_status.date
          ? `${status.text} (${toDisplayDate(passport.latest_status.date)})`
          : status.text,
      ])
    }
  }
  return rows
}

async function withAllRows(use: (rows: string[][]) => void) {
  if (isPreparing.value) return
  isPreparing.value = true
  try {
    use(await allRows())
  } catch (error) {
    toast.error(errorMessage(error, 'Could not get the passports. Please try again.'))
  } finally {
    isPreparing.value = false
  }
}

const exportCsv = () =>
  withAllRows((rows) => downloadCsvRows(props.printHeading!.fileName, HEADINGS, rows))

/** Print: the reference's name, code and RL number, then the list (no summary). */
const print = () =>
  withAllRows((rows) => {
    const h = props.printHeading!
    printPage(
      h.title,
      headingHtml(h.title, h.lines) +
        `<h2>Passport List (${rows.length})</h2>` +
        listTableHtml(HEADINGS, rows),
    )
  })
</script>

<template>
  <BaseDialog v-model:open="open" :title="title" wide>
    <div :aria-busy="isLoading" data-place-passports>
      <div v-if="loadError" role="alert" class="space-y-4 py-8 text-center">
        <p class="text-red-700">{{ loadError }}</p>
        <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
      </div>

      <div v-else-if="!list" class="animate-pulse space-y-3 py-4" data-skeleton>
        <div v-for="n in 5" :key="n" class="h-4 rounded bg-slate-200" />
        <span class="sr-only">Loading passports…</span>
      </div>

      <p v-else-if="list.data.length === 0" class="py-10 text-center text-muted" data-empty>
        No passports here.
      </p>

      <div v-else :class="{ 'opacity-60 transition-opacity': isLoading }">
        <div v-if="printHeading" class="mb-3 flex justify-end gap-2" data-list-actions>
          <button
            v-if="can('reports.export')"
            type="button"
            class="btn btn-white text-sm"
            :disabled="isPreparing"
            data-export
            @click="exportCsv"
          >
            Export CSV
          </button>
          <button
            type="button"
            class="btn btn-primary text-sm"
            :disabled="isPreparing"
            data-print-list
            @click="print"
          >
            Print
          </button>
        </div>
        <div class="max-h-[60vh] overflow-auto">
          <table class="w-full text-left text-sm">
            <thead
              class="sticky top-0 z-10 bg-white text-xs tracking-wider text-muted uppercase shadow-[inset_0_-1px_0_var(--color-stroke)]"
            >
              <tr>
                <th scope="col" :class="[th, 'text-right']">No.</th>
                <th scope="col" :class="th">Name</th>
                <th scope="col" :class="th">Passport no</th>
                <th scope="col" :class="th">Reference</th>
                <th scope="col" :class="th">Company</th>
                <th scope="col" :class="[th, 'pr-0']">Latest status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <template v-for="(p, index) in list.data" :key="p.id">
                <tr
                  v-if="groups.startsAt(index)"
                  class="bg-primary-50/60"
                  :data-group="groups.id(p)"
                >
                  <th scope="colgroup" colspan="6" class="px-3 py-2 text-left text-sm">
                    <span class="font-semibold text-primary-900">{{ groups.name(p) }}</span>
                    <span class="ml-2 font-normal text-muted">
                      {{ groups.count(p) }} {{ groups.count(p) === 1 ? 'passport' : 'passports' }}
                    </span>
                  </th>
                </tr>
                <tr class="align-top" :data-passport-row="p.id">
                  <td class="py-2 pr-4 text-right text-slate-700 tabular-nums">{{ p.entry_no }}</td>
                  <th scope="row" class="py-2 pr-4 text-left font-semibold text-ink">
                    {{ p.passport_name }}
                  </th>
                  <td class="py-2 pr-4 font-mono tracking-wider whitespace-nowrap text-ink">
                    {{ p.passport_number }}
                  </td>
                  <td class="py-2 pr-4 text-slate-700">
                    {{ p.reference?.name ?? '—' }}
                  </td>
                  <td class="py-2 pr-4 text-slate-700">{{ p.company?.name ?? '—' }}</td>
                  <td class="py-2">
                    <LatestStatusText :latest-status="p.latest_status" />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <nav
          aria-label="Pagination"
          class="mt-4 flex flex-col items-center justify-between gap-3 border-t border-stroke pt-4 sm:flex-row"
        >
          <div class="flex flex-wrap items-center justify-center gap-4">
            <p class="text-sm text-muted" data-showing>
              Showing {{ list.meta.from ?? 0 }}–{{ list.meta.to ?? 0 }} of {{ list.meta.total }}
            </p>
            <PerPageSelect />
          </div>
          <div class="flex items-center gap-2">
            <button
              v-if="list.meta.current_page > 1"
              type="button"
              class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
              data-prev
              @click="goTo(list.meta.current_page - 1)"
            >
              Previous
            </button>
            <span class="px-2 text-sm text-muted" aria-current="page">
              Page {{ list.meta.current_page }} of {{ list.meta.last_page }}
            </span>
            <button
              v-if="list.meta.current_page < list.meta.last_page"
              type="button"
              class="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"
              data-next
              @click="goTo(list.meta.current_page + 1)"
            >
              Next
            </button>
          </div>
        </nav>
      </div>
    </div>
  </BaseDialog>
</template>
