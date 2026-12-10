<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import PassportCell from '@/components/PassportCell.vue'
import RowMenu from '@/components/RowMenu.vue'
import { COLUMN_LABELS, type PassportColumn } from '@/lib/passportColumns'
import { businessToday } from '@/lib/dates'
import { STICKY_ACTIONS, TABLE_HEAD } from '@/lib/tableClasses'
import type { PassportEntry } from '@/types/passport'

/**
 * Passport entries as a table on wide screens and as cards on narrow ones.
 * The passport name (linked to its detail page) and number always come first; `columns`
 * picks the rest. The `actions` slot replaces the default ⋯ menu (Edit, Return to owner);
 * `extra-actions` adds buttons before them.
 */
const props = withDefaults(
  defineProps<{
    entries: PassportEntry[]
    /** Id of the logged-in user (kept for callers; "Entered by" shows the real name). */
    currentUserId: number | null
    columns?: PassportColumn[]
    /** Extra classes for a row or card, e.g. to mark unfit passports. */
    rowClass?: (entry: PassportEntry) => string | undefined
    /** Wide screens: "Passport name" and "Passport number" as two columns (default: one cell). */
    splitNameNumber?: boolean
    /** Columns the page draws itself through the `cell` slot (default: none). */
    customColumns?: PassportColumn[]
    /** Show the default Edit / Return buttons when a row has no page actions (default: yes). */
    defaultActions?: boolean
    /** Keep the actions column visible at the right edge when the table scrolls sideways. */
    stickyActions?: boolean
    /** Show the serial number ("No.") first (the Passport Entry List). */
    showEntryNo?: boolean
    /** A wider Passport cell (name over number), so long names keep to fewer lines. */
    widePassport?: boolean
    /**
     * Tick boxes (e.g. to return many passports together): the ticked ids, or null for no
     * tick boxes. Only rows passing `selectable` get one.
     */
    selected?: Set<number> | null
    selectable?: (entry: PassportEntry) => boolean
  }>(),
  {
    columns: () => ['reference', 'company', 'received', 'entered_by'],
    rowClass: undefined,
    splitNameNumber: false,
    customColumns: () => [],
    defaultActions: true,
    stickyActions: false,
    showEntryNo: false,
    widePassport: false,
    selected: null,
    selectable: () => true,
  },
)
const emit = defineEmits<{
  return: [entry: PassportEntry]
  /** The new set of ticked ids. */
  'update:selected': [ids: Set<number>]
}>()
defineSlots<{
  actions?(props: { entry: PassportEntry }): unknown
  'extra-actions'?(props: { entry: PassportEntry }): unknown
  cell?(props: { entry: PassportEntry; column: PassportColumn }): unknown
}>()

const today = businessToday()

/* ---------- Tick boxes ---------- */

const tickable = computed(() => props.entries.filter((e) => props.selectable(e)))
const allTicked = computed(
  () =>
    tickable.value.length > 0 && tickable.value.every((e) => props.selected?.has(e.id) ?? false),
)
const someTicked = computed(() => tickable.value.some((e) => props.selected?.has(e.id) ?? false))

function tick(id: number) {
  const next = new Set(props.selected ?? [])
  if (next.has(id)) next.delete(id)
  else next.add(id)
  emit('update:selected', next)
}

/** Ticks (or unticks) every row on this page; ticks on other pages stay. */
function tickAll() {
  const next = new Set(props.selected ?? [])
  const all = allTicked.value
  for (const e of tickable.value) {
    if (all) next.delete(e.id)
    else next.add(e.id)
  }
  emit('update:selected', next)
}

/** Right-pinned actions column: white background and a soft edge over scrolled cells. */
const STICKY = STICKY_ACTIONS

/** An item of the row's ⋯ menu. */
const menuItemClass = 'block w-full px-4 py-2 text-left text-sm font-semibold hover:bg-slate-50'
</script>

<template>
  <!-- Phones: cards -->
  <ul class="divide-y divide-stroke md:hidden">
    <li v-for="entry in entries" :key="entry.id" class="py-4" :class="rowClass?.(entry)" data-row>
      <label
        v-if="selected && selectable(entry)"
        class="mb-2 inline-flex items-center gap-2 text-sm text-muted"
      >
        <input
          type="checkbox"
          class="h-4 w-4 rounded border-slate-300"
          :checked="selected.has(entry.id)"
          :data-select-row="entry.id"
          @change="tick(entry.id)"
        />
        Tick
      </label>
      <RouterLink
        :to="{ name: 'passport-detail', params: { id: entry.id } }"
        class="block min-w-0 rounded-sm"
      >
        <span
          class="block font-semibold break-words text-primary-900 underline-offset-4 hover:underline"
        >
          {{ entry.passport_name }}
        </span>
        <span class="block font-mono text-sm tracking-wider text-slate-700">
          {{ entry.passport_number }}
        </span>
      </RouterLink>
      <p v-if="showEntryNo" class="mt-1 text-xs text-muted" data-entry-no>
        No. <span class="font-semibold text-ink tabular-nums">{{ entry.entry_no }}</span>
      </p>
      <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
        <template v-for="column in columns" :key="column">
          <dt class="text-muted">{{ COLUMN_LABELS[column] }}</dt>
          <dd class="min-w-0 text-slate-800">
            <slot
              v-if="customColumns.includes(column)"
              name="cell"
              :entry="entry"
              :column="column"
            />
            <PassportCell
              v-else
              :entry="entry"
              :column="column"
              :today="today"
              :current-user-id="currentUserId"
            />
          </dd>
        </template>
      </dl>
      <div class="mt-2 -ml-2 flex flex-wrap items-center gap-1">
        <slot name="extra-actions" :entry="entry" />
        <slot name="actions" :entry="entry">
          <RowMenu
            v-if="defaultActions && (entry.can.update || entry.can.return)"
            :label="`More actions for ${entry.passport_number}`"
          >
            <RouterLink
              v-if="entry.can.update"
              :to="{ name: 'passport-edit', params: { id: entry.id } }"
              role="menuitem"
              :class="[menuItemClass, 'text-primary-800']"
              data-edit-action
            >
              Edit
            </RouterLink>
            <button
              v-if="entry.can.return"
              type="button"
              role="menuitem"
              :class="[menuItemClass, 'text-amber-800']"
              :data-return-action="entry.id"
              @click="$emit('return', entry)"
            >
              Return to owner
            </button>
          </RowMenu>
        </slot>
      </div>
    </li>
  </ul>

  <!-- Tablets and up: table -->
  <div class="hidden overflow-x-auto md:block">
    <table class="w-full text-left text-sm">
      <thead :class="TABLE_HEAD">
        <tr>
          <th v-if="selected" scope="col" class="w-8 py-3 pr-2">
            <input
              type="checkbox"
              class="h-4 w-4 rounded border-slate-300"
              :checked="allTicked"
              :indeterminate="!allTicked && someTicked"
              :disabled="tickable.length === 0"
              aria-label="Tick all on this page"
              data-select-all
              @change="tickAll"
            />
          </th>
          <th v-if="showEntryNo" scope="col" class="py-3 pr-4 text-right font-semibold">No.</th>
          <template v-if="splitNameNumber">
            <th scope="col" class="py-3 pr-4 font-semibold whitespace-nowrap">Passport name</th>
            <th scope="col" class="py-3 pr-4 font-semibold whitespace-nowrap">Passport number</th>
          </template>
          <th
            v-else
            scope="col"
            class="py-3 pr-4 font-semibold"
            :class="{ 'min-w-[14rem] pr-6': widePassport }"
          >
            Passport
          </th>
          <th
            v-for="column in columns"
            :key="column"
            scope="col"
            class="py-3 pr-4 font-semibold whitespace-nowrap"
          >
            {{ COLUMN_LABELS[column] }}
          </th>
          <th scope="col" class="py-3 font-semibold" :class="{ [STICKY]: stickyActions }">
            <span class="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody class="divide-y divide-stroke">
        <tr
          v-for="entry in entries"
          :key="entry.id"
          class="align-middle"
          :class="rowClass?.(entry)"
          data-row
        >
          <td v-if="selected" class="py-3 pr-2">
            <input
              v-if="selectable(entry)"
              type="checkbox"
              class="h-4 w-4 rounded border-slate-300"
              :checked="selected.has(entry.id)"
              :aria-label="`Tick ${entry.passport_name}`"
              :data-select-row="entry.id"
              @change="tick(entry.id)"
            />
          </td>
          <td
            v-if="showEntryNo"
            class="py-3 pr-4 text-right text-slate-700 tabular-nums"
            data-cell="entry_no"
          >
            {{ entry.entry_no }}
          </td>
          <td
            class="py-3 pr-4"
            :class="{ 'min-w-[14rem] pr-6': widePassport && !splitNameNumber }"
            data-cell="passport_name"
          >
            <RouterLink
              :to="{ name: 'passport-detail', params: { id: entry.id } }"
              class="rounded-sm font-semibold text-primary-900 underline-offset-4 hover:underline"
            >
              {{ entry.passport_name }}
            </RouterLink>
            <span
              v-if="!splitNameNumber"
              class="block font-mono text-xs tracking-wider text-slate-600"
            >
              {{ entry.passport_number }}
            </span>
          </td>
          <td
            v-if="splitNameNumber"
            class="py-3 pr-4 font-mono tracking-wider whitespace-nowrap text-slate-800"
            data-cell="passport_number"
          >
            {{ entry.passport_number }}
          </td>
          <td
            v-for="column in columns"
            :key="column"
            class="py-3 pr-4 text-slate-800"
            :data-column="column"
          >
            <slot
              v-if="customColumns.includes(column)"
              name="cell"
              :entry="entry"
              :column="column"
            />
            <PassportCell
              v-else
              :entry="entry"
              :column="column"
              :today="today"
              :current-user-id="currentUserId"
            />
          </td>
          <td class="py-3" :class="{ [STICKY]: stickyActions }" data-actions>
            <div class="flex flex-wrap items-center justify-end gap-1">
              <slot name="extra-actions" :entry="entry" />
              <slot name="actions" :entry="entry">
                <RowMenu
                  v-if="defaultActions && (entry.can.update || entry.can.return)"
                  :label="`More actions for ${entry.passport_number}`"
                >
                  <RouterLink
                    v-if="entry.can.update"
                    :to="{ name: 'passport-edit', params: { id: entry.id } }"
                    role="menuitem"
                    :class="[menuItemClass, 'text-primary-800']"
                    data-edit-action
                  >
                    Edit
                  </RouterLink>
                  <button
                    v-if="entry.can.return"
                    type="button"
                    role="menuitem"
                    :class="[menuItemClass, 'text-amber-800']"
                    :data-return-action="entry.id"
                    @click="$emit('return', entry)"
                  >
                    Return to owner
                  </button>
                </RowMenu>
              </slot>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
