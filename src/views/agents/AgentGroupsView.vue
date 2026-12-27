<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import ListPager from '@/components/accounts/ListPager.vue'
import { perPage } from '@/composables/usePerPage'
import { deleteAgentGroup, listAgentGroups } from '@/api/agents'
import { useToast } from '@/composables/useToast'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { AgentGroupRow } from '@/types/agents'

/**
 * Medical Groups (the passport team, user 2026-12-14): every send from "Assign processing agent
 * to many passports" is a group named per processing agent (Tania_Group_1, …). This page lists
 * them, newest first. Print view opens the medical list, as the agent copy or the office copy,
 * with its columns and title chosen, printed or saved as a PDF. Nothing is edited here.
 * Each row says where its passports are now (user, 2026-12-26); the group name opens the group
 * page, where the ones the agent gave back are ticked and sent back to the office.
 */
const searchId = useId()

const groups = shallowRef<AgentGroupRow[] | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
const search = ref('')

/**
 * Groups made when passports go to the agent, or final groups: made when their medical slip
 * date is saved, never deleted (user, 2026-12-27). ?tab=final.
 */
const route = useRoute()
const router = useRouter()
const tab = computed<'sent' | 'final'>(() => (route.query.tab === 'final' ? 'final' : 'sent'))
const tabLink = (t: 'sent' | 'final') => ({ query: t === 'final' ? { tab: 'final' } : {} })

async function load() {
  isLoading.value = true
  loadError.value = null
  try {
    groups.value = await listAgentGroups()
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the medical groups. Please try again.')
  } finally {
    isLoading.value = false
  }
}
load()

const shown = computed(() => {
  const q = search.value
    .trim()
    .toLowerCase()
    .replace(/^group\s*/, '')
  const listed = (groups.value ?? []).filter((g) => Boolean(g.is_final) === (tab.value === 'final'))
  if (!q) return listed
  return listed.filter((g) =>
    [g.name, g.agent?.name ?? '', g.agent?.code ?? '', g.assigned_date].some((v) =>
      v.toLowerCase().includes(q),
    ),
  )
})

/* ---------- A page at a time (every group is loaded; rows per page as on every list) ---------- */

const meta = computed(() => {
  const total = shown.value.length
  const last_page = Math.max(1, Math.ceil(total / perPage.value))
  const asked = Number(route.query.page)
  const current_page = Number.isInteger(asked) && asked > 1 ? Math.min(asked, last_page) : 1
  return { current_page, last_page, per_page: perPage.value, total }
})

const pageGroups = computed(() => {
  const start = (meta.value.current_page - 1) * meta.value.per_page
  return shown.value.slice(start, start + meta.value.per_page)
})

const pageLink = (page: number) => ({
  query: {
    ...(tab.value === 'final' ? { tab: 'final' } : {}),
    ...(page > 1 ? { page: String(page) } : {}),
  },
})

/** A new search starts from page 1. */
watch(search, () => {
  if (route.query.page) router.replace(tabLink(tab.value))
})

/* ---------- Delete a not-final group with nothing left with the agent (user, 2026-12-27) ---------- */

const toast = useToast()
const deleteTarget = ref<AgentGroupRow | null>(null)
const deleteOpen = ref(false)
const deleteBusy = ref(false)
const deleteError = ref<string | null>(null)

function askDelete(group: AgentGroupRow) {
  deleteTarget.value = group
  deleteError.value = null
  deleteOpen.value = true
}

async function confirmDelete() {
  const group = deleteTarget.value
  if (!group || deleteBusy.value) return
  deleteBusy.value = true
  deleteError.value = null
  try {
    await deleteAgentGroup(group.id)
    deleteOpen.value = false
    toast.success(`${group.name} deleted.`)
    load()
  } catch (error) {
    if (errorStatus(error) !== 401)
      deleteError.value = errorMessage(error, 'Could not delete the group. Please try again.')
  } finally {
    deleteBusy.value = false
  }
}

function formatDate(date: string): string {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:border-primary-600'
const linkClass =
  'rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap text-primary-700 hover:bg-primary-50'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <div>
      <h1 class="text-2xl font-bold text-primary-900 sm:text-3xl">Medical Groups</h1>
      <p class="mt-1 text-sm text-muted">
        Each send of passports to a processing agent is one group. Open its print view to print or
        save it as a PDF, as the agent copy or the office copy.
        <RouterLink
          :to="{ name: 'passports' }"
          class="font-semibold text-primary-700 underline underline-offset-2"
          >Passport Entry List</RouterLink
        >
      </p>
    </div>

    <nav class="mt-6 flex gap-2" aria-label="Group kind">
      <RouterLink
        v-for="t in [
          { key: 'sent', label: 'Groups' },
          { key: 'final', label: 'Final groups' },
        ] as const"
        :key="t.key"
        :to="tabLink(t.key)"
        class="rounded-full px-4 py-2 text-sm font-semibold"
        :class="
          tab === t.key
            ? 'bg-primary-900 text-white'
            : 'bg-white text-primary-800 ring-1 ring-stroke hover:bg-primary-50'
        "
        :aria-current="tab === t.key ? 'page' : undefined"
        :data-tab="t.key"
        >{{ t.label }}</RouterLink
      >
    </nav>
    <p class="mt-2 text-xs text-muted">
      {{
        tab === 'final'
          ? 'Made when the medical slip date of ticked passports is saved on Ready for Medical. Never deleted.'
          : 'Made when passports are sent to an agent. A group goes once nothing of it is with the agent.'
      }}
    </p>

    <section class="glass-card mt-4 p-4 sm:p-6" aria-label="Medical groups">
      <div class="flex flex-wrap gap-4">
        <div class="w-full sm:w-72" role="search">
          <label :for="searchId" class="block text-sm font-medium text-slate-700">Search</label>
          <input
            :id="searchId"
            v-model="search"
            type="search"
            autocomplete="off"
            placeholder="Group name, agent or date"
            :class="inputClass"
          />
        </div>
      </div>

      <div class="mt-6 border-t border-stroke pt-2" :aria-busy="isLoading">
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center">
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>
        <p v-else-if="!groups" class="py-8 text-center text-muted">Loading groups…</p>
        <div v-else-if="shown.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{
              !groups.length
                ? 'No groups yet. Send passports with “Assign processing agent to many” to make one.'
                : search.trim()
                  ? 'No groups match this search.'
                  : tab === 'final'
                    ? 'No final groups yet.'
                    : 'No groups with passports at the agent now.'
            }}
          </p>
        </div>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Group</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Processing Agent</th>
                <th scope="col" class="py-3 pr-4 font-semibold">
                  {{ tab === 'final' ? 'Slip date' : 'Date sent' }}
                </th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">Passports</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Sent by</th>
                <th scope="col" class="py-3 font-semibold">
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr v-for="g in pageGroups" :key="g.id" class="align-top" :data-group="g.id">
                <th scope="row" class="py-3 pr-4 text-left font-semibold text-ink">
                  <RouterLink
                    :to="{ name: 'agent-group', params: { id: g.id } }"
                    class="font-mono text-primary-700 hover:underline"
                    data-group-link
                    >{{ g.name }}</RouterLink
                  >
                </th>
                <td class="py-3 pr-4">
                  <template v-if="g.agent">
                    {{ g.agent.name }}
                    <span class="block text-xs text-muted">
                      {{ g.agent.code }} · RL {{ g.agent.rl_number }}
                    </span>
                  </template>
                  <template v-else>—</template>
                </td>
                <td class="py-3 pr-4 tabular-nums" data-group-date>
                  <!-- A final group's slips may be on different days: first – last (user, 2026-12-27). -->
                  <template
                    v-if="
                      g.is_final &&
                      g.slip_date_from &&
                      g.slip_date_to &&
                      g.slip_date_from !== g.slip_date_to
                    "
                    >{{ formatDate(g.slip_date_from) }} – {{ formatDate(g.slip_date_to) }}</template
                  >
                  <template v-else>{{ formatDate(g.assigned_date) }}</template>
                </td>
                <td class="py-3 pr-4 text-right tabular-nums">
                  <!-- Sent; where they are now, Returned to owner in semibold (user, 2026-12-27). -->
                  <span data-sent class="font-bold text-ink">{{
                    g.sent_count ?? g.passports_count
                  }}</span>
                  <span
                    v-if="g.breakdown?.length"
                    class="mt-0.5 block text-xs whitespace-nowrap text-muted"
                    data-breakdown
                  >
                    <span
                      v-for="b in g.breakdown"
                      :key="b.status"
                      class="block"
                      :class="{ 'font-semibold text-ink': b.status === 'returned' }"
                      >{{ b.label }}: <span class="tabular-nums">{{ b.count }}</span></span
                    >
                  </span>
                </td>
                <td class="py-3 pr-4">{{ g.created_by || '—' }}</td>
                <td class="py-3">
                  <div class="flex flex-wrap justify-end gap-1">
                    <!-- Nothing to print once no passport is with the agent (user, 2026-12-26). -->
                    <RouterLink
                      v-if="g.passports_count > 0"
                      :to="{ name: 'agent-group-print', params: { id: g.id } }"
                      target="_blank"
                      :class="linkClass"
                      data-print-view
                    >
                      Print view<span class="sr-only"> {{ g.name }}</span>
                    </RouterLink>
                    <button
                      v-if="!g.is_final && g.passports_count === 0"
                      type="button"
                      :class="[linkClass, 'text-red-700 hover:bg-red-50']"
                      data-delete-group
                      @click="askDelete(g)"
                    >
                      Delete<span class="sr-only"> {{ g.name }}</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ListPager :meta="meta" :page-link="pageLink" noun="groups" data-groups-pager />
      </div>
    </section>

    <ConfirmDialog
      v-model:open="deleteOpen"
      title="Delete group"
      confirm-label="Delete"
      danger
      :busy="deleteBusy"
      :error="deleteError"
      @confirm="confirmDelete"
    >
      <p v-if="deleteTarget">
        Delete <strong>{{ deleteTarget.name }}</strong
        >? No passport of it is with the agent now. Its passports and their history stay.
      </p>
    </ConfirmDialog>
  </div>
</template>
