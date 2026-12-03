<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import {
  fetchPermissions,
  resetPermissions,
  savePermissions,
  type PermissionsData,
} from '@/api/permissions'
import { useToast } from '@/composables/useToast'
import { errorMessage, errorStatus } from '@/lib/errors'
import { useAuthStore } from '@/stores/auth'

/**
 * Settings → Permissions (the super admin only): which role may open which page. Tick a box
 * to give a role the page, untick to take it away, then Save. "Changed" marks access that is
 * not the default; Reset to defaults puts every role back. The super admin is a column too;
 * this page itself is always theirs. The server enforces the same, and every change is logged.
 */
const toast = useToast()
const auth = useAuthStore()

const data = shallowRef<PermissionsData | null>(null)
const loadError = ref<string | null>(null)
/** The ticks as shown: key `${role}|${page}` → allowed. */
const ticks = ref<Record<string, boolean>>({})
const isSaving = ref(false)
const resetOpen = ref(false)
const resetBusy = ref(false)
const resetError = ref<string | null>(null)

const cell = (role: string, page: string) => `${role}|${page}`

function show(next: PermissionsData) {
  data.value = next
  const t: Record<string, boolean> = {}
  for (const page of next.pages)
    for (const [role, access] of Object.entries(page.roles))
      t[cell(role, page.key)] = access.allowed
  ticks.value = t
}

async function load() {
  loadError.value = null
  try {
    show(await fetchPermissions())
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the permissions.')
  }
}
load()

/** The pages and actions by group (Reports, …, Passport actions, Export), in order. */
type Page = PermissionsData['pages'][number]
/** A row of the grid: a page, an action under it, or a small label above shared actions. */
type Row = { type: 'entry'; entry: Page } | { type: 'label'; key: string; text: string }

/**
 * The grid by group, in the API's order: each page followed by its own actions; the actions
 * of every step page under an "On every step page" label, a group's shared actions (CSV
 * exports) under "All reports".
 */
const groups = computed(() => {
  const out: { name: string; rows: Row[] }[] = []
  for (const entry of data.value?.pages ?? []) {
    let group = out.find((g) => g.name === entry.group)
    if (!group) out.push((group = { name: entry.group, rows: [] }))
    const last = group.rows[group.rows.length - 1]
    const lastParent = last?.type === 'entry' ? last.entry.parent : undefined
    if (entry.kind === 'action' && entry.parent === 'flow.steps' && lastParent !== 'flow.steps')
      group.rows.push({ type: 'label', key: `${entry.key}-label`, text: 'On every step page' })
    if (entry.kind === 'action' && entry.parent === null && lastParent !== null)
      group.rows.push({
        type: 'label',
        key: `${entry.key}-label`,
        text: `All ${entry.group.toLowerCase()}`,
      })
    group.rows.push({ type: 'entry', entry })
  }
  return out
})

/** The ticks that differ from what is saved: { role: { page: allowed } }. */
const pending = computed(() => {
  const changes: Record<string, Record<string, boolean>> = {}
  for (const page of data.value?.pages ?? [])
    for (const [role, access] of Object.entries(page.roles)) {
      const now = ticks.value[cell(role, page.key)]
      if (now !== undefined && now !== access.allowed) (changes[role] ??= {})[page.key] = now
    }
  return changes
})
const pendingCount = computed(() =>
  Object.values(pending.value).reduce((n, pages) => n + Object.keys(pages).length, 0),
)

/** Not the default (saved or about to be). */
const isChanged = (role: string, page: PermissionsData['pages'][number]) =>
  ticks.value[cell(role, page.key)] !== page.roles[role]?.default

async function save() {
  if (!pendingCount.value || isSaving.value) return
  isSaving.value = true
  try {
    show(await savePermissions(pending.value))
    toast.success('Permissions saved. Each user sees the change the next time a page loads.')
    // The super admin's own menu does not change, but refresh the signed-in user anyway.
    auth.fetchUser().catch(() => {})
  } catch (error) {
    toast.error(errorMessage(error, 'Could not save the permissions. Please try again.'))
  } finally {
    isSaving.value = false
  }
}

function undoEdits() {
  if (data.value) show(data.value)
}

async function confirmReset() {
  resetBusy.value = true
  resetError.value = null
  try {
    show(await resetPermissions())
    resetOpen.value = false
    toast.success('Every role is back to its default access.')
  } catch (error) {
    resetError.value = errorMessage(error, 'Could not reset the permissions. Please try again.')
  } finally {
    resetBusy.value = false
  }
}

const roleLabel = (value: string) =>
  data.value?.roles.find((r) => r.value === value)?.label ?? value
const when = (iso: string) =>
  new Date(iso.replace(' ', 'T') + (iso.includes('Z') ? '' : 'Z')).toLocaleString()
</script>

<template>
  <section aria-labelledby="permissions-heading">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="permissions-heading" class="text-lg font-semibold text-ink">Permissions</h2>
        <p class="mt-1 max-w-2xl text-sm text-muted">
          Which role may open which page and use which action. Tick to give it to a role, untick to
          take it away, then Save. "—" means the role does not reach that screen. The server checks
          the same rules.
        </p>
      </div>
      <button
        type="button"
        class="btn btn-white text-sm"
        :disabled="!data || isSaving"
        data-permissions-reset
        @click="((resetError = null), (resetOpen = true))"
      >
        Reset to defaults
      </button>
    </div>

    <div v-if="loadError" role="alert" class="mt-6 space-y-4 py-8 text-center">
      <p class="text-red-700">{{ loadError }}</p>
      <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!data" class="mt-6 py-8 text-center text-muted">Loading…</p>

    <template v-else>
      <div class="mt-6 overflow-x-auto rounded-xl border border-stroke">
        <table class="w-full min-w-[44rem] text-left text-sm" data-permissions-table>
          <thead
            class="border-b border-stroke bg-slate-50 text-xs tracking-wider text-muted uppercase"
          >
            <tr>
              <th scope="col" class="px-4 py-3 font-semibold">Page</th>
              <th
                v-for="role in data.roles"
                :key="role.value"
                scope="col"
                class="px-3 py-3 text-center font-semibold"
              >
                {{ role.label }}
              </th>
            </tr>
          </thead>
          <tbody v-for="group in groups" :key="group.name" class="divide-y divide-stroke">
            <tr class="bg-primary-50/60">
              <th
                scope="colgroup"
                :colspan="data.roles.length + 1"
                class="px-4 py-2 text-left text-xs font-semibold tracking-wide text-primary-900 uppercase"
              >
                {{ group.name }}
              </th>
            </tr>
            <template
              v-for="row in group.rows"
              :key="row.type === 'label' ? row.key : row.entry.key"
            >
              <tr v-if="row.type === 'label'" data-permission-label>
                <td
                  :colspan="data.roles.length + 1"
                  class="pt-3 pb-1 pl-6 text-xs font-semibold tracking-wide text-muted uppercase"
                >
                  {{ row.text }}
                </td>
              </tr>
              <tr
                v-else
                :class="row.entry.kind === 'action' ? 'bg-white' : 'bg-slate-50/60'"
                :data-permission-row="row.entry.key"
                :data-permission-kind="row.entry.kind ?? 'page'"
              >
                <th
                  scope="row"
                  class="py-2.5 pr-4"
                  :class="
                    row.entry.kind === 'action'
                      ? 'pl-10 text-sm font-normal text-slate-700'
                      : 'px-4 font-semibold text-ink'
                  "
                >
                  <span
                    v-if="row.entry.kind === 'action'"
                    class="mr-1 text-slate-400"
                    aria-hidden="true"
                    >↳</span
                  >{{ row.entry.label }}
                </th>
                <td v-for="role in data.roles" :key="role.value" class="px-3 py-2.5 text-center">
                  <span
                    v-if="row.entry.roles[role.value]?.available === false"
                    class="text-slate-300"
                    :title="`${role.label} does not reach this screen`"
                    :data-permission-unavailable="cell(role.value, row.entry.key)"
                    >—<span class="sr-only">{{ role.label }} cannot be given this</span></span
                  >
                  <label v-else class="inline-flex flex-col items-center gap-0.5">
                    <input
                      v-model="ticks[cell(role.value, row.entry.key)]"
                      type="checkbox"
                      class="size-4 rounded border-slate-300"
                      :aria-label="`${role.label} can open ${row.entry.label}`"
                      :data-permission-cell="cell(role.value, row.entry.key)"
                    />
                    <span
                      v-if="isChanged(role.value, row.entry)"
                      class="text-[10px] font-semibold text-amber-700"
                      data-permission-changed
                      >Changed</span
                    >
                  </label>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div class="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p class="text-sm text-muted">
          <template v-if="pendingCount">{{ pendingCount }} unsaved change(s).</template>
          <template v-else>No unsaved changes.</template>
        </p>
        <div class="flex gap-3">
          <button
            type="button"
            class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
            :disabled="!pendingCount || isSaving"
            @click="undoEdits"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!pendingCount || isSaving"
            data-permissions-save
            @click="save"
          >
            {{ isSaving ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>

      <section class="mt-8" aria-labelledby="permission-changes-heading">
        <h3 id="permission-changes-heading" class="text-sm font-semibold text-ink">
          Recent changes
        </h3>
        <p v-if="!data.changes.length" class="mt-2 text-sm text-muted">
          No changes yet: every role has its default access.
        </p>
        <ul v-else class="mt-2 divide-y divide-stroke text-sm" data-permission-changes>
          <li v-for="(c, i) in data.changes" :key="i" class="py-2">
            <span class="font-medium text-ink">{{ roleLabel(c.role) }}</span>
            ·
            {{ c.label }}:
            <span
              :class="
                c.allowed === null
                  ? 'text-muted'
                  : c.allowed
                    ? 'font-semibold text-green-800'
                    : 'font-semibold text-red-700'
              "
              >{{
                c.allowed === null ? 'back to default' : c.allowed ? 'can open' : 'cannot open'
              }}</span
            >
            <span class="block text-xs text-muted"
              >{{ c.user ?? 'Someone' }} · {{ when(c.created_at) }}</span
            >
          </li>
        </ul>
      </section>
    </template>

    <ConfirmDialog
      v-model:open="resetOpen"
      title="Reset to defaults"
      confirm-label="Reset"
      :busy="resetBusy"
      :error="resetError"
      @confirm="confirmReset"
    >
      <p>
        Put every role back to its default access? Every change made here is undone. The reset is
        logged.
      </p>
    </ConfirmDialog>
  </section>
</template>
