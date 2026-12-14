<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import SearchSelect from '@/components/SearchSelect.vue'
import { bulkAssignAgent, searchAgents } from '@/api/agents'
import { listPassports } from '@/api/passports'
import { useDebounce } from '@/composables/useDebounce'
import { useToast } from '@/composables/useToast'
import { businessToday, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'
import type { AgentSummary, BulkAgentResult } from '@/types/agents'
import type { PassportEntry } from '@/types/passport'

/**
 * Data entry: one recruitment agent and date for many passports at once (e.g. the passports that
 * went to agents before this feature). Lists passports with no agent and none waiting, at any
 * stage, grouped by reference: a reference's tick box ticks all its passports, and any number
 * of references (or single passports) can be ticked together. Each goes to the Operations
 * Head for approval; passports that cannot be assigned are listed with the reason.
 *
 * Search, tick, search again, tick again: ticks are kept across searches and every ticked
 * passport is listed under "Ticked passports" (with ✕ to remove it), even when the current
 * search hides it. Enter in the search box ticks the only passport found and clears the
 * search for the next one, so a big reference's passports can be picked one by one.
 * No remark: the agent and the date only.
 */
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()

const toast = useToast()
const searchId = useId()
const dateId = useId()
const today = businessToday()

/** The API's most per page: every reference's passports are listed together. */
const PER_PAGE = 300

const search = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const passports = ref<PassportEntry[]>([])
const total = ref(0)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
const selected = ref<Set<number>>(new Set())
/** Every passport listed since the dialog opened: ticks stay while a search hides them. */
const known = ref(new Map<number, PassportEntry>())

const agent = ref<AgentSummary | null>(null)
const date = ref(today)
const errors = ref<Record<string, string>>({})
const banner = ref<string | null>(null)
const isSaving = ref(false)
const result = ref<BulkAgentResult | null>(null)

let requestId = 0
async function load() {
  const id = ++requestId
  isLoading.value = true
  loadError.value = null
  try {
    const page = await listPassports({
      q: search.value.trim() || undefined,
      agent_status: 'none',
      medical_status: 'all',
      sort: 'passport_received_date',
      direction: 'asc',
      per_page: PER_PAGE,
    })
    if (id !== requestId) return
    passports.value = page.data
    total.value = page.meta.total
    known.value = new Map([...known.value, ...page.data.map((p) => [p.id, p] as const)])
  } catch (error) {
    if (id === requestId && errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the passports.')
  } finally {
    if (id === requestId) isLoading.value = false
  }
}
const debounced = useDebounce(load, 300)

/**
 * Enter in the search box: when the search finds exactly one passport, tick it and clear the
 * search for the next one. Never submits the form.
 */
async function onSearchEnter() {
  if (!search.value.trim()) return
  debounced.cancel()
  await load()
  if (passports.value.length !== 1) return
  const only = passports.value[0]!
  if (!selected.value.has(only.id)) selected.value = new Set([...selected.value, only.id])
  toast.success(`${only.passport_number} ticked.`)
  search.value = ''
  searchInput.value?.focus()
  load()
}

watch(open, (isOpen) => {
  if (!isOpen) return
  search.value = ''
  selected.value = new Set()
  known.value = new Map()
  agent.value = null
  date.value = today
  errors.value = {}
  banner.value = null
  result.value = null
  load()
})

/* ---------- Grouped by reference ---------- */

interface ReferenceGroup {
  key: string
  name: string
  passports: PassportEntry[]
}

const referenceKey = (p: PassportEntry) => (p.reference ? String(p.reference.id) : 'none')

/** The listed passports by reference, A to Z; passports without one last. */
const groups = computed<ReferenceGroup[]>(() => {
  const byKey = new Map<string, ReferenceGroup>()
  for (const p of passports.value) {
    const key = referenceKey(p)
    let group = byKey.get(key)
    if (!group) {
      group = { key, name: p.reference?.name ?? 'No reference', passports: [] }
      byKey.set(key, group)
    }
    group.passports.push(p)
  }
  return [...byKey.values()].sort((a, b) =>
    a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.name.localeCompare(b.name),
  )
})

const tickedIn = (group: ReferenceGroup) =>
  group.passports.filter((p) => selected.value.has(p.id)).length

/** A reference's tick box: ticks all its passports, or unticks them when all are ticked. */
function toggleGroup(group: ReferenceGroup) {
  const all = tickedIn(group) === group.passports.length
  const next = new Set(selected.value)
  for (const p of group.passports) {
    if (all) next.delete(p.id)
    else next.add(p.id)
  }
  selected.value = next
}

/** The references the ticked passports come from: "Shamim Ahmed 2/2", hidden ones too. */
const coverage = computed(() => {
  const ticked = new Map<string, { name: string; ticked: number; of: number }>()
  for (const p of known.value.values()) {
    const key = referenceKey(p)
    const row = ticked.get(key) ?? { name: p.reference?.name ?? 'No reference', ticked: 0, of: 0 }
    row.of++
    if (selected.value.has(p.id)) row.ticked++
    ticked.set(key, row)
  }
  return [...ticked.values()]
    .filter((row) => row.ticked > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
})

/** Every ticked passport, in the order ticked (hidden ones too). */
const tickedPassports = computed(() =>
  [...selected.value]
    .map((id) => known.value.get(id))
    .filter((p): p is PassportEntry => p !== undefined),
)

function clearTicks() {
  selected.value = new Set()
}

const allSelected = computed(
  () => passports.value.length > 0 && passports.value.every((p) => selected.value.has(p.id)),
)

function toggle(id: number) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

/** Ticks (or unticks) every listed passport; ticks hidden by a search stay. */
function toggleAll() {
  const next = new Set(selected.value)
  for (const p of passports.value) {
    if (allSelected.value) next.delete(p.id)
    else next.add(p.id)
  }
  selected.value = next
}

const subtitle = (a: AgentSummary) => `${a.code} · RL ${a.rl_number}`

async function save() {
  if (isSaving.value) return
  banner.value = null
  const e: Record<string, string> = {}
  if (!selected.value.size) e.passport_ids = 'Tick at least one passport.'
  if (!agent.value) e.recruitment_agent_id = 'Choose the processing agent.'
  if (!date.value) e.assigned_date = 'Enter the date the passports went to the agent.'
  else if (date.value > today) e.assigned_date = 'The date cannot be in the future.'
  errors.value = e
  if (Object.keys(e).length) return

  isSaving.value = true
  try {
    const done = await bulkAssignAgent([...selected.value], {
      recruitment_agent_id: agent.value!.id,
      assigned_date: date.value,
      remark: null,
    })
    result.value = done
    if (done.updated.length)
      toast.success(
        `${done.group ? `${done.group.name}: ` : ''}${done.updated.length} passport(s) sent to the Operations Head for approval.`,
      )
    emit('saved')
    selected.value = new Set()
    known.value = new Map()
    load()
  } catch (error) {
    const status = errorStatus(error)
    if (status === 422) {
      errors.value = fieldErrors(error)
      if (Object.keys(errors.value).length === 0) banner.value = errorMessage(error)
    } else if (status === 403) {
      banner.value = 'Only the data entry team assigns processing agents.'
    } else if (status !== 401) {
      banner.value = errorMessage(error, 'Could not assign the agent. Please try again.')
    }
  } finally {
    isSaving.value = false
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 focus:border-primary-600'
const border = (field: string) => (errors.value[field] ? 'border-red-500' : 'border-slate-300')
</script>

<template>
  <BaseDialog
    v-model:open="open"
    title="Assign processing agent to many passports"
    :busy="isSaving"
    wide
  >
    <p
      v-if="banner"
      role="alert"
      class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
    >
      {{ banner }}
    </p>

    <div
      v-if="result"
      class="mb-4 rounded-lg border border-stroke bg-surface px-3 py-2.5 text-sm"
      role="status"
      data-bulk-result
    >
      <p class="font-semibold text-ink">
        <template v-if="result.group">{{ result.group.name }}: </template>
        {{ result.updated.length }} sent for approval · {{ result.skipped.length }} skipped
      </p>
      <!-- The group's medical list, agent copy or office copy (new tab). -->
      <p v-if="result.group" class="mt-1 flex flex-wrap gap-x-4 gap-y-1" data-group-links>
        <RouterLink
          :to="{ name: 'agent-group-print', params: { id: result.group.id } }"
          target="_blank"
          class="font-semibold text-primary-700 underline underline-offset-2"
          data-print-with-agent
          >Print medical list (agent copy)</RouterLink
        >
        <RouterLink
          :to="{
            name: 'agent-group-print',
            params: { id: result.group.id },
            query: { copy: 'office' },
          }"
          target="_blank"
          class="font-semibold text-primary-700 underline underline-offset-2"
          data-print-without-agent
          >Print medical list (office copy)</RouterLink
        >
      </p>
      <ul v-if="result.skipped.length" class="mt-1 list-disc space-y-0.5 pl-5 text-red-800">
        <li v-for="row in result.skipped" :key="row.id">
          {{ row.passport_number ?? `#${row.id}` }}: {{ row.reason }}
        </li>
      </ul>
    </div>

    <form novalidate @submit.prevent="save">
      <!-- 1. The agent and the date -->
      <section aria-labelledby="bulk-agent-heading">
        <h3 id="bulk-agent-heading" class="text-sm font-semibold tracking-wide text-ink uppercase">
          1. Processing agent and date
        </h3>
        <div class="mt-3 grid gap-4 sm:grid-cols-2">
          <div data-field="recruitment_agent_id">
            <SearchSelect
              v-model="agent"
              :fetch="searchAgents"
              :subtitle-of="subtitle"
              label="Processing Agent"
              placeholder="Search name, ID or RL number"
              :error="errors.recruitment_agent_id"
              required
            />
          </div>
          <div data-field="assigned_date">
            <label :for="dateId" class="block text-sm font-medium text-slate-700">
              Date sent to the agent<span class="text-red-700" aria-hidden="true"> *</span>
            </label>
            <input
              :id="dateId"
              v-model="date"
              type="date"
              :max="today"
              :class="[inputClass, border('assigned_date')]"
            />
            <p v-if="errors.assigned_date" class="mt-1 text-sm text-red-700">
              {{ errors.assigned_date }}
            </p>
          </div>
        </div>
      </section>

      <!-- 2. The passports: search, tick, search again -->
      <section class="mt-6 border-t border-stroke pt-5" aria-labelledby="bulk-passports-heading">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3
            id="bulk-passports-heading"
            class="text-sm font-semibold tracking-wide text-ink uppercase"
          >
            2. Passports
          </h3>
          <p class="text-sm text-muted" data-bulk-counts>
            <span class="font-semibold text-primary-900">{{ selected.size }} ticked</span>
            · {{ total }} without an agent
            <template v-if="total > passports.length"
              >(first {{ passports.length }} shown)</template
            >
          </p>
        </div>

        <div class="relative mt-3">
          <label :for="searchId" class="sr-only">Search passports without an agent</label>
          <svg
            class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            :id="searchId"
            ref="searchInput"
            v-model="search"
            type="search"
            autocomplete="off"
            placeholder="Search passports without an agent: SL, name, passport number or reference"
            class="block w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-slate-900 focus:border-primary-600"
            data-bulk-search
            @input="debounced.run()"
            @keydown.enter.prevent="onSearchEnter"
          />
        </div>

        <div
          v-if="tickedPassports.length"
          class="mt-3 rounded-lg border border-primary-200 bg-primary-50 p-3"
          data-bulk-ticked
        >
          <div class="flex items-center justify-between gap-3">
            <p class="text-sm font-semibold text-primary-900">
              Ticked passports ({{ tickedPassports.length }})
            </p>
            <button
              type="button"
              class="text-sm font-semibold text-primary-800 underline-offset-2 hover:underline"
              data-bulk-clear
              @click="clearTicks"
            >
              Clear all
            </button>
          </div>
          <ul class="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            <li
              v-for="p in tickedPassports"
              :key="p.id"
              class="inline-flex items-center gap-1 rounded-full border border-primary-200 bg-white py-0.5 pr-1 pl-2.5 text-xs"
              :data-bulk-ticked-passport="p.id"
            >
              <span class="font-medium text-ink">{{ p.passport_name }}</span>
              <span class="font-mono text-slate-600">{{ p.passport_number }}</span>
              <button
                type="button"
                class="ml-0.5 rounded-full px-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                :aria-label="`Untick ${p.passport_number}`"
                @click="toggle(p.id)"
              >
                ✕
              </button>
            </li>
          </ul>
          <p
            v-if="coverage.length"
            class="mt-2 border-t border-primary-200 pt-2 text-xs text-primary-900"
            data-bulk-coverage
          >
            <span class="font-semibold">From {{ coverage.length }} reference(s):</span>
            {{ coverage.map((row) => `${row.name} ${row.ticked}/${row.of}`).join(' · ') }}
          </p>
        </div>

        <p v-if="errors.passport_ids" class="mt-2 text-sm text-red-700">
          {{ errors.passport_ids }}
        </p>
        <p v-if="loadError" class="mt-3 text-sm text-red-700">{{ loadError }}</p>
        <p
          v-else-if="!isLoading && passports.length === 0"
          class="mt-3 rounded-lg border border-dashed border-stroke py-8 text-center text-sm text-muted"
        >
          <template v-if="search.trim()"
            >No passport without an agent matches “{{ search.trim() }}”.</template
          >
          <template v-else>Every passport has an agent (or one waiting for approval).</template>
        </p>
        <div v-else class="mt-3 max-h-80 overflow-y-auto rounded-lg border border-stroke">
          <table class="w-full text-left text-sm" :aria-busy="isLoading">
            <thead
              class="sticky top-0 z-10 border-b border-stroke bg-slate-50 text-xs tracking-wider text-muted uppercase"
            >
              <tr>
                <th scope="col" class="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    :checked="allSelected"
                    aria-label="Tick all shown passports"
                    data-select-all
                    @change="toggleAll"
                  />
                </th>
                <th scope="col" class="py-2.5 pr-3 font-semibold">No.</th>
                <th scope="col" class="py-2.5 pr-3 font-semibold">Passport</th>
                <th scope="col" class="py-2.5 pr-3 font-semibold">Received</th>
                <th scope="col" class="py-2.5 pr-3 font-semibold">Medical slip</th>
              </tr>
            </thead>
            <tbody
              v-for="group in groups"
              :key="group.key"
              class="divide-y divide-stroke border-t border-stroke"
              :data-bulk-reference="group.key"
            >
              <tr class="bg-primary-50/50">
                <td class="px-3 py-2">
                  <input
                    :id="`${searchId}-ref-${group.key}`"
                    type="checkbox"
                    :checked="tickedIn(group) === group.passports.length"
                    :indeterminate="tickedIn(group) > 0 && tickedIn(group) < group.passports.length"
                    data-bulk-reference-tick
                    @change="toggleGroup(group)"
                  />
                </td>
                <td colspan="4" class="py-2 pr-3">
                  <label :for="`${searchId}-ref-${group.key}`" class="cursor-pointer">
                    <span class="font-semibold text-ink">{{ group.name }}</span>
                    <span class="text-muted">
                      · {{ tickedIn(group) }}/{{ group.passports.length }} ticked</span
                    >
                  </label>
                </td>
              </tr>
              <tr
                v-for="p in group.passports"
                :key="p.id"
                class="hover:bg-slate-50"
                :class="{ 'bg-primary-50/40': selected.has(p.id) }"
                :data-bulk-passport="p.id"
              >
                <td class="px-3 py-2 pl-6">
                  <input
                    type="checkbox"
                    :checked="selected.has(p.id)"
                    :aria-label="`Tick ${p.passport_number}`"
                    @change="toggle(p.id)"
                  />
                </td>
                <td class="py-2 pr-3 text-muted tabular-nums">{{ p.entry_no }}</td>
                <td class="py-2 pr-3">
                  <span class="font-medium text-ink">{{ p.passport_name }}</span>
                  <span class="block font-mono text-xs text-slate-600">{{
                    p.passport_number
                  }}</span>
                </td>
                <td class="py-2 pr-3 whitespace-nowrap">
                  {{ toDisplayDate(p.passport_received_date) }}
                </td>
                <td class="py-2 pr-3 whitespace-nowrap">
                  {{ toDisplayDate(p.medical_slip?.date ?? p.medical_slip_date) || '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div
        class="mt-6 flex flex-col-reverse gap-3 border-t border-stroke pt-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <p class="text-sm text-muted">Each passport goes to the Operations Head for approval.</p>
        <div class="flex flex-col-reverse gap-3 sm:flex-row">
          <button
            type="button"
            class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
            :disabled="isSaving"
            @click="open = false"
          >
            Close
          </button>
          <button type="submit" class="btn btn-primary" :disabled="isSaving" data-action="save">
            {{ isSaving ? 'Sending…' : `Send ${selected.size || ''} for approval` }}
          </button>
        </div>
      </div>
    </form>
  </BaseDialog>
</template>
