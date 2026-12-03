<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import ListPager from '@/components/accounts/ListPager.vue'
import { perPage } from '@/composables/usePerPage'
import { AGENT_STATUS_LABELS, BUCKET_LABELS } from '@/lib/agents'
import { toDisplayDate } from '@/lib/dates'
import type { AgentBucket, AgentReportPassport } from '@/types/agents'

/**
 * The passports behind one count of the Recruitment Agent Report, opened right under the agent's
 * row. Every passport is loaded at once, so the pages are cut here (?page=N, rows per page as on
 * every list). Close (or a click elsewhere on the page) hides it.
 */
const props = defineProps<{
  agent: number | 'none'
  bucket: AgentBucket | null
  agentName: string | null
  passports: AgentReportPassport[] | null
  error: string | null
}>()

const emit = defineEmits<{ close: []; showAllStages: [] }>()

const route = useRoute()

/** current (the agent's passports now) or all (previous ones too). */
const scope = ref<'current' | 'all'>('current')
watch(
  () => props.agent,
  () => (scope.value = 'current'),
)

const shown = computed(() =>
  (props.passports ?? []).filter(
    (p) =>
      (!props.bucket || p.bucket === props.bucket) &&
      (props.agent === 'none' || scope.value === 'all' || p.assignment?.is_current),
  ),
)

const meta = computed(() => {
  const total = shown.value.length
  const last_page = Math.max(1, Math.ceil(total / perPage.value))
  const asked = Number(route.query.page)
  const current_page = Number.isInteger(asked) && asked > 1 ? Math.min(asked, last_page) : 1
  return { current_page, last_page, per_page: perPage.value, total }
})

const pageRows = computed(() => {
  const start = (meta.value.current_page - 1) * meta.value.per_page
  return shown.value.slice(start, start + meta.value.per_page)
})

const pageLink = (page: number) => ({
  query: { ...route.query, page: page > 1 ? String(page) : undefined },
})

const title = computed(() =>
  props.agent === 'none' ? 'Passports without an agent' : (props.agentName ?? 'Passports'),
)
</script>

<template>
  <div
    class="rounded-xl border border-primary-200 bg-white p-4 shadow-md"
    role="region"
    :aria-label="title"
    data-agent-passports
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-base font-semibold text-ink">
        {{ title }}
        <span v-if="bucket" class="text-sm font-normal text-muted">
          · {{ BUCKET_LABELS[bucket] }}</span
        >
      </h2>
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <label v-if="agent !== 'none'" class="flex items-center gap-2">
          <input
            type="checkbox"
            :checked="scope === 'all'"
            @change="scope = scope === 'all' ? 'current' : 'all'"
          />
          Include passports moved to another agent
        </label>
        <button
          v-if="bucket"
          type="button"
          class="font-semibold text-primary-700 hover:underline"
          @click="emit('showAllStages')"
        >
          Show all stages
        </button>
        <button
          type="button"
          class="btn btn-white text-sm"
          data-hide-passports
          @click="emit('close')"
        >
          Hide
        </button>
      </div>
    </div>

    <p v-if="error" class="mt-4 text-red-700">{{ error }}</p>
    <p v-else-if="!passports" class="mt-4 text-muted">Loading…</p>
    <p v-else-if="shown.length === 0" class="mt-4 text-muted">No passports.</p>
    <template v-else>
      <div class="mt-4 overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
            <tr>
              <th scope="col" class="py-2 pr-3 text-right font-semibold">No.</th>
              <th scope="col" class="py-2 pr-3 font-semibold">Passport</th>
              <th scope="col" class="py-2 pr-3 font-semibold">Reference</th>
              <th scope="col" class="py-2 pr-3 font-semibold">Company</th>
              <th scope="col" class="py-2 pr-3 font-semibold">Stage</th>
              <template v-if="agent !== 'none'">
                <th scope="col" class="py-2 pr-3 font-semibold">From</th>
                <th scope="col" class="py-2 font-semibold">To</th>
              </template>
              <th v-else scope="col" class="py-2 font-semibold">Agent</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr v-for="p in pageRows" :key="`${p.id}-${p.assignment?.id ?? 0}`">
              <td class="py-2 pr-3 text-right tabular-nums">{{ p.entry_no }}</td>
              <td class="py-2 pr-3">
                <RouterLink
                  :to="{ name: 'passport-detail', params: { id: p.id } }"
                  class="font-semibold text-primary-900 hover:underline"
                  >{{ p.passport_name }}</RouterLink
                >
                <span class="block font-mono text-xs text-slate-600">{{ p.passport_number }}</span>
              </td>
              <td class="py-2 pr-3">{{ p.reference ?? '—' }}</td>
              <td class="py-2 pr-3">{{ p.company ?? '—' }}</td>
              <td class="py-2 pr-3 whitespace-nowrap">{{ BUCKET_LABELS[p.bucket] }}</td>
              <template v-if="agent !== 'none'">
                <td class="py-2 pr-3 whitespace-nowrap">
                  {{ toDisplayDate(p.assignment?.assigned_date) }}
                </td>
                <td class="py-2 whitespace-nowrap">
                  {{
                    p.assignment?.status === 'pending'
                      ? 'Waiting approval'
                      : p.assignment?.is_current
                        ? '(current)'
                        : toDisplayDate(p.assignment?.ended_date)
                  }}
                </td>
              </template>
              <td v-else class="py-2">
                {{ p.agent_status ? AGENT_STATUS_LABELS[p.agent_status] : '—' }}
                <span v-if="p.pending_agent" class="block text-xs text-muted">{{
                  p.pending_agent
                }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <ListPager :meta="meta" :page-link="pageLink" noun="passports" />
    </template>
  </div>
</template>
