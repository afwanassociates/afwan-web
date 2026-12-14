<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import ListPager from '@/components/accounts/ListPager.vue'
import { perPage } from '@/composables/usePerPage'
import { listAgentGroups } from '@/api/agents'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { AgentGroupRow } from '@/types/agents'

/**
 * Medical Groups (the passport team, user 2026-12-14): every send from "Assign processing agent
 * to many passports" is a group named per processing agent (Tania_Group_1, …). This page lists
 * them, newest first. Print view opens the medical list, as the agent copy or the office copy,
 * with its columns and title chosen, printed or saved as a PDF. Nothing is edited here.
 */
const searchId = useId()

const groups = shallowRef<AgentGroupRow[] | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
const search = ref('')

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
  if (!groups.value || !q) return groups.value ?? []
  return groups.value.filter((g) =>
    [g.name, g.agent?.name ?? '', g.agent?.code ?? '', g.assigned_date].some((v) =>
      v.toLowerCase().includes(q),
    ),
  )
})

/* ---------- A page at a time (every group is loaded; rows per page as on every list) ---------- */

const route = useRoute()
const router = useRouter()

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

const pageLink = (page: number) => ({ query: page > 1 ? { page: String(page) } : {} })

/** A new search starts from page 1. */
watch(search, () => {
  if (route.query.page) router.replace({ query: {} })
})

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

    <section class="glass-card mt-6 p-4 sm:p-6" aria-label="Medical groups">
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

      <div class="mt-6 border-t border-stroke pt-2" :aria-busy="isLoading">
        <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center">
          <p class="text-red-700">{{ loadError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
        </div>
        <p v-else-if="!groups" class="py-8 text-center text-muted">Loading groups…</p>
        <div v-else-if="shown.length === 0" class="py-12 text-center" data-empty>
          <p class="font-semibold text-ink">
            {{
              groups.length
                ? 'No groups match this search.'
                : 'No groups yet. Send passports with “Assign processing agent to many” to make one.'
            }}
          </p>
        </div>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Group</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Processing Agent</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Date sent</th>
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
                  <span class="font-mono">{{ g.name }}</span>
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
                <td class="py-3 pr-4 tabular-nums">{{ formatDate(g.assigned_date) }}</td>
                <td class="py-3 pr-4 text-right tabular-nums">{{ g.passports_count }}</td>
                <td class="py-3 pr-4">{{ g.created_by || '—' }}</td>
                <td class="py-3">
                  <div class="flex flex-wrap justify-end gap-1">
                    <RouterLink
                      :to="{ name: 'agent-group-print', params: { id: g.id } }"
                      target="_blank"
                      :class="linkClass"
                      data-print-view
                    >
                      Print view<span class="sr-only"> {{ g.name }}</span>
                    </RouterLink>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ListPager :meta="meta" :page-link="pageLink" noun="groups" data-groups-pager />
      </div>
    </section>
  </div>
</template>
