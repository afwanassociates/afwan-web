<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { fetchAgentGroup } from '@/api/agents'
import { toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus } from '@/lib/errors'
import { medicalListHeading, type AgentGroup } from '@/types/agents'

/**
 * A processing agent group's medical submission list (user, 2026-12-14), like the agent's own
 * sheets: two title lines ("<agent> (<RL>)" and "Medical Submission List Agent Copy", or
 * "… Office Copy" with ?copy=office; the "Print title" box leaves them out), and
 * a plain bordered table, nothing else. The columns can be shown or hidden and blank columns of
 * one's own added, per copy, remembered in this browser. Save as PDF uses the browser's print
 * window (no PDF library).
 */
type Copy = 'agent' | 'office'
type Passport = AgentGroup['passports'][number]

/** Every data column, in print order. */
const COLUMNS: { key: string; label: string; value: (p: Passport) => string; mono?: boolean }[] = [
  { key: 'code', label: 'Code', value: (p) => String(p.entry_no), mono: true },
  { key: 'name', label: 'Passport name', value: (p) => p.passport_name },
  { key: 'passport', label: 'Passport number', value: (p) => p.passport_number, mono: true },
  { key: 'dob', label: 'DOB', value: (p) => toDisplayDate(p.date_of_birth) },
  { key: 'expiry', label: 'Expiry date', value: (p) => toDisplayDate(p.expiry_date) },
  { key: 'company', label: 'Company', value: (p) => p.company ?? '' },
  { key: 'reference', label: 'Reference', value: (p) => p.reference ?? '' },
  { key: 'received', label: 'Received date', value: (p) => toDisplayDate(p.received_date) },
  { key: 'father', label: "Father's name", value: (p) => p.father_name ?? '' },
  { key: 'mother', label: "Mother's name", value: (p) => p.mother_name ?? '' },
  { key: 'address', label: 'Address', value: (p) => p.address ?? '' },
]

/** The columns each copy starts with (the agent's sheets). */
const DEFAULTS: Record<Copy, string[]> = {
  agent: ['name', 'passport', 'dob', 'expiry', 'company'],
  office: ['code', 'name', 'passport', 'dob', 'expiry', 'company', 'reference'],
}

interface Layout {
  shown: string[]
  /** Blank columns of one's own (headings), after the data columns. */
  extra: string[]
}

const STORAGE_KEY = 'afwan.medicalListColumns'

function loadLayouts(): Record<Copy, Layout> {
  const fresh = (copy: Copy): Layout => ({ shown: [...DEFAULTS[copy]], extra: [] })
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<
      Record<Copy, Layout>
    >
    const valid = (l: Layout | undefined): l is Layout =>
      Boolean(l && Array.isArray(l.shown) && Array.isArray(l.extra))
    return {
      agent: valid(saved.agent) ? saved.agent : fresh('agent'),
      office: valid(saved.office) ? saved.office : fresh('office'),
    }
  } catch {
    return { agent: fresh('agent'), office: fresh('office') }
  }
}

const layouts = ref<Record<Copy, Layout>>(loadLayouts())

watch(
  layouts,
  (value) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    } catch {
      // Only a convenience: the choice is kept for this visit.
    }
  },
  { deep: true },
)

const route = useRoute()
const copy = computed<Copy>(() => (route.query.copy === 'office' ? 'office' : 'agent'))
const layout = computed(() => layouts.value[copy.value])
const columns = computed(() => COLUMNS.filter((c) => layout.value.shown.includes(c.key)))

function toggle(key: string, on: boolean) {
  const shown = layout.value.shown.filter((k) => k !== key)
  layout.value.shown = on ? [...shown, key] : shown
}

const newColumn = ref('')
function addColumn() {
  const heading = newColumn.value.trim().replace(/\s+/g, ' ')
  if (!heading) return
  layout.value.extra = [...layout.value.extra, heading.slice(0, 40)]
  newColumn.value = ''
}

function removeColumn(index: number) {
  layout.value.extra = layout.value.extra.filter((_, i) => i !== index)
}

function resetColumns() {
  layouts.value[copy.value] = { shown: [...DEFAULTS[copy.value]], extra: [] }
}

const panelOpen = ref(false)

/** Untick to print (and save as PDF) without the two title lines. */
const showTitle = ref(true)
const newColumnId = useId()

/* ---------- The group ---------- */

const group = ref<AgentGroup | null>(null)
const loadError = ref<string | null>(null)
const lines = computed(() => (group.value ? medicalListHeading(group.value, copy.value) : null))
const copyLabel = computed(() => (copy.value === 'office' ? 'Office Copy' : 'Agent Copy'))

watch(
  () => Number(route.params.id),
  async (id) => {
    group.value = null
    loadError.value = null
    try {
      group.value = await fetchAgentGroup(id)
    } catch (error) {
      if (errorStatus(error) !== 401)
        loadError.value =
          errorStatus(error) === 404
            ? 'This group was not found.'
            : errorMessage(error, 'Could not load the group. Please try again.')
    }
  },
  { immediate: true },
)

/** The PDF's file name: "<line 2> - <group name>". */
watch([group, lines], () => {
  if (group.value)
    document.title = `${lines.value?.subheading ?? copyLabel.value} - ${group.value.name}`
})

function print() {
  window.print()
}

/** The browser's print window, where "Save as PDF" is the destination. */
const pdfHint = ref(false)
function savePdf() {
  pdfHint.value = true
  window.print()
}

const tabClass = (active: boolean) =>
  active
    ? 'bg-primary-900 text-white'
    : 'bg-white text-primary-800 ring-1 ring-slate-300 hover:bg-primary-50'
const cell = 'border border-slate-800 px-2 py-1'
</script>

<template>
  <main
    id="main-content"
    class="min-h-screen bg-slate-100 py-6 print:min-h-0 print:bg-white print:py-0"
  >
    <!-- print:min-h-0: a full-screen height in print spills onto a blank second page. -->
    <!-- Screen only: the copy, the columns, Save as PDF and Print -->
    <div class="mx-auto mb-4 max-w-5xl space-y-3 px-4 print:hidden">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Copy">
          <RouterLink
            v-for="c in ['agent', 'office'] as const"
            :key="c"
            :to="{ query: c === 'office' ? { copy: 'office' } : {} }"
            replace
            class="rounded-full px-4 py-2 text-sm font-semibold"
            :class="tabClass(copy === c)"
            :aria-current="copy === c ? 'page' : undefined"
            :data-copy="c"
          >
            {{ c === 'office' ? 'Office copy' : 'Agent copy' }}
          </RouterLink>
          <label
            class="ml-2 flex items-center gap-2 text-sm font-semibold text-primary-900"
            data-show-title-label
          >
            <input
              v-model="showTitle"
              type="checkbox"
              class="h-4 w-4 rounded border-slate-300"
              data-show-title
            />
            Print title
          </label>
        </div>
        <div v-if="group" class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-white text-sm"
            :aria-expanded="panelOpen"
            aria-controls="medical-list-columns"
            data-columns-toggle
            @click="panelOpen = !panelOpen"
          >
            Columns
          </button>
          <button type="button" class="btn btn-white text-sm" data-save-pdf @click="savePdf">
            Save as PDF
          </button>
          <button type="button" class="btn btn-primary text-sm" data-print @click="print">
            Print
          </button>
        </div>
      </div>

      <p v-if="pdfHint" class="text-right text-sm text-muted" role="status" data-pdf-hint>
        In the print window, choose <strong>Save as PDF</strong> as the destination, then Save.
      </p>

      <section
        v-if="panelOpen && group"
        id="medical-list-columns"
        class="rounded-lg bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200"
        aria-label="Columns"
        data-columns
      >
        <p class="font-semibold text-ink">Columns of the {{ copyLabel.toLowerCase() }}</p>
        <p class="text-xs text-muted">SL is always first. Saved in this browser.</p>
        <div class="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          <label v-for="c in COLUMNS" :key="c.key" class="flex items-center gap-2">
            <input
              type="checkbox"
              class="h-4 w-4 rounded border-slate-300"
              :checked="layout.shown.includes(c.key)"
              :data-column="c.key"
              @change="toggle(c.key, ($event.target as HTMLInputElement).checked)"
            />
            {{ c.label }}
          </label>
        </div>

        <div v-if="layout.extra.length" class="mt-4">
          <p class="font-medium text-slate-700">Your columns (blank, to fill in by hand)</p>
          <ul class="mt-1 flex flex-wrap gap-2">
            <li
              v-for="(heading, index) in layout.extra"
              :key="`${heading}-${index}`"
              class="flex items-center gap-1 rounded-full bg-slate-100 py-1 pr-1 pl-3"
              data-extra-column
            >
              {{ heading }}
              <button
                type="button"
                class="rounded-full px-2 text-red-700 hover:bg-red-50"
                @click="removeColumn(index)"
              >
                Remove<span class="sr-only"> column {{ heading }}</span>
              </button>
            </li>
          </ul>
        </div>

        <form class="mt-4 flex flex-wrap items-end gap-2" @submit.prevent="addColumn">
          <div>
            <label :for="newColumnId" class="block font-medium text-slate-700">New column</label>
            <input
              :id="newColumnId"
              v-model="newColumn"
              type="text"
              maxlength="40"
              autocomplete="off"
              placeholder="e.g. Remarks"
              class="mt-1 block w-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-primary-600"
              data-new-column
            />
          </div>
          <button type="submit" class="btn btn-primary text-sm" :disabled="!newColumn.trim()">
            Add column
          </button>
          <button
            type="button"
            class="ml-auto rounded-full px-4 py-2 font-semibold text-primary-800 hover:bg-primary-50"
            data-reset-columns
            @click="resetColumns"
          >
            Reset to default
          </button>
        </form>
      </section>
    </div>

    <p
      v-if="loadError"
      role="alert"
      class="mx-auto max-w-5xl rounded-lg bg-white p-6 text-center text-red-700"
      data-error
    >
      {{ loadError }}
    </p>
    <p v-else-if="!group" class="mx-auto max-w-5xl p-6 text-center text-muted">
      Loading the medical list…
    </p>

    <article
      v-else
      class="mx-auto max-w-5xl bg-white p-8 text-slate-900 shadow-md print:max-w-none print:p-0 print:shadow-none"
      data-print-document
    >
      <header v-if="showTitle" class="text-center" data-title-lines>
        <h1 class="text-2xl" data-heading-line>{{ lines?.heading }}</h1>
        <p class="mt-1 text-base" data-subheading-line>{{ lines?.subheading }}</p>
      </header>

      <table
        :class="showTitle ? 'mt-6' : ''"
        class="w-full border-collapse border-2 border-slate-800 text-xs"
        data-passports
      >
        <thead>
          <tr class="bg-primary-900 text-white print:[print-color-adjust:exact]">
            <th scope="col" :class="[cell, 'w-10 text-center font-bold']">SL</th>
            <th
              v-for="c in columns"
              :key="c.key"
              scope="col"
              :class="[cell, 'text-center font-bold']"
              :data-heading="c.key"
            >
              {{ c.label }}
            </th>
            <th
              v-for="(heading, index) in layout.extra"
              :key="`extra-${index}`"
              scope="col"
              :class="[cell, 'min-w-24 text-center font-bold']"
              data-heading="extra"
            >
              {{ heading }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(p, index) in group.passports" :key="p.id" :data-passport="p.id">
            <td :class="[cell, 'text-center tabular-nums']">{{ index + 1 }}</td>
            <td
              v-for="c in columns"
              :key="c.key"
              :class="[
                cell,
                c.key === 'name' || c.key === 'address' ? 'text-left' : 'text-center',
                c.mono ? 'tabular-nums' : '',
              ]"
            >
              {{ c.value(p) }}
            </td>
            <td v-for="(_, i) in layout.extra" :key="`extra-${i}`" :class="cell"></td>
          </tr>
        </tbody>
      </table>
    </article>
  </main>
</template>
