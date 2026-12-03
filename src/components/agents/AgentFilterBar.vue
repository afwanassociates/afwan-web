<script setup lang="ts">
import { computed } from 'vue'
import SearchSelect from '@/components/SearchSelect.vue'
import type { AgentTabCounts } from '@/types/agents'

/**
 * The agent-wise cards of a step page (Medical, Calling, Visa, BMET, Flight): All agents, then
 * each recruitment agent with its passports (the Own agent first), and "No agent" while some
 * passports have no approved agent yet (they can't move forward until one is approved).
 *
 * v-model: null (all agents), an agent id, or 'none'.
 *
 * `compact`: one slim bar instead of a card per agent: All agents, a one-line chip for each
 * agent that has passports here (and the chosen one), and a search box to pick any agent.
 */
const model = defineModel<number | 'none' | null>({ required: true })
const props = defineProps<{ counts: AgentTabCounts | null; compact?: boolean }>()

type AgentOption = AgentTabCounts['agents'][number]

const total = computed(() => (props.counts ? props.counts.none + props.counts.approved : null))

/** Compact: the chosen agent in the dropdown (null for All agents or No agent). */
const pickedAgent = computed<AgentOption | null>({
  get: () => {
    if (typeof model.value !== 'number') return null
    // An agent not in this list (e.g. inactive, or the counts still loading) still shows, so its
    // × can always go back to All agents.
    return (
      props.counts?.agents.find((a) => a.id === model.value) ?? {
        id: model.value,
        code: '',
        name: 'Chosen agent',
        rl_number: '',
        is_active: false,
        count: 0,
      }
    )
  },
  set: (agent) => (model.value = agent ? agent.id : null),
})

/** Compact: agents with passports here first (most first), then the rest; filtered as you type. */
async function findAgents(query: string): Promise<AgentOption[]> {
  const q = query.trim().toLowerCase()
  const agents = [...(props.counts?.agents ?? [])].sort((x, y) => y.count - x.count)
  return q
    ? agents.filter((a) => [a.name, a.code, a.rl_number].some((v) => v?.toLowerCase().includes(q)))
    : agents
}
const agentSubtitle = (a: AgentOption) =>
  `${a.rl_number} · ${a.count ? `${a.count} passport${a.count === 1 ? '' : 's'}` : 'no passports here'}`

/** Compact: what is shown now, under the heading. */
const showing = computed(() => {
  const withPassports = (props.counts?.agents ?? []).filter((a) => a.count > 0).length
  if (model.value === 'none')
    return { label: 'No agent', count: props.counts?.none ?? null, after: '' }
  const agent = pickedAgent.value
  if (agent)
    return {
      label: agent.rl_number ? `${agent.name} · ${agent.rl_number}` : agent.name,
      count: agent.count,
      after: '',
    }
  return {
    label: 'All agents',
    count: total.value,
    after:
      total.value === null ? '' : ` with ${withPassports} agent${withPassports === 1 ? '' : 's'}`,
  }
})
const plural = (n: number) => `${n} passport${n === 1 ? '' : 's'}`

const chip = (active: boolean) =>
  active
    ? 'bg-primary-900 text-white'
    : 'bg-white text-primary-900 ring-1 ring-slate-300 hover:bg-primary-50'
const sub = (active: boolean) => (active ? 'text-white/80' : 'text-muted')
</script>

<template>
  <!-- Compact: one slim toolbar: the heading with what is shown, and one agent dropdown -->
  <div
    v-if="compact"
    class="flex flex-col gap-3 rounded-xl border border-stroke bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    role="group"
    aria-label="Recruitment agent"
    data-agent-filter
    data-compact
  >
    <div class="min-w-0">
      <p class="text-sm font-semibold text-ink">Recruitment agent</p>
      <p class="truncate text-xs text-muted" data-agent-showing>
        {{ showing.label }}
        <template v-if="showing.count !== null">
          ·
          <!-- The count stands out: blue with passports, amber with none. -->
          <span
            class="rounded px-1.5 py-0.5 font-semibold tabular-nums"
            :class="
              showing.count > 0 ? 'bg-primary-50 text-primary-800' : 'bg-amber-100 text-amber-800'
            "
            :data-agent-count="showing.count"
            >{{ plural(showing.count) }}</span
          >{{ showing.after }}
        </template>
      </p>
    </div>
    <div class="flex w-full items-center gap-2 sm:w-auto">
      <button
        v-if="counts && (counts.none > 0 || model === 'none')"
        type="button"
        class="shrink-0 rounded-lg px-3 py-2.5 text-sm font-semibold"
        :class="
          model === 'none'
            ? 'bg-amber-700 text-white'
            : 'bg-white text-amber-900 ring-1 ring-amber-300 hover:bg-amber-50'
        "
        :aria-pressed="model === 'none'"
        title="Blocked until an agent is approved"
        data-agent="none"
        @click="model = model === 'none' ? null : 'none'"
      >
        No agent ({{ counts.none }})
      </button>
      <SearchSelect
        v-model="pickedAgent"
        class="w-full sm:w-72"
        :fetch="findAgents"
        :subtitle-of="agentSubtitle"
        :debounce="0"
        label="Recruitment agent"
        label-hidden
        :placeholder="total === null ? 'All agents' : `All agents (${total})`"
        :none-label="total === null ? 'All agents' : `All agents (${total})`"
        clearable
        data-agent-search
      />
    </div>
  </div>

  <div
    v-else
    class="flex flex-wrap gap-2 rounded-xl bg-surface p-3"
    role="group"
    aria-label="Recruitment agent"
    data-agent-filter
  >
    <button
      type="button"
      class="rounded-lg px-3 py-2 text-left text-sm text-primary-900"
      :class="
        model === null ? 'ring-2 ring-primary-900' : 'ring-1 ring-slate-300 hover:ring-primary-400'
      "
      :aria-pressed="model === null"
      data-agent="all"
      @click="model = null"
    >
      <span class="font-semibold">All agents</span>
      <span v-if="total !== null" class="ml-1 tabular-nums">({{ total }})</span>
      <span class="block text-xs text-muted">Every passport</span>
    </button>
    <button
      v-for="a in counts?.agents ?? []"
      :key="a.id"
      type="button"
      class="rounded-lg px-3 py-2 text-left text-sm"
      :class="chip(model === a.id)"
      :aria-pressed="model === a.id"
      :data-agent="a.id"
      @click="model = a.id"
    >
      <span class="font-semibold">{{ a.name }}</span>
      <span
        v-if="a.is_own"
        class="ml-1 rounded-full px-1.5 text-xs font-semibold ring-1"
        :class="model === a.id ? 'ring-white/60' : 'text-primary-800 ring-primary-200'"
        >Own</span
      >
      <span class="ml-1 tabular-nums">({{ a.count }})</span>
      <span class="block text-xs" :class="sub(model === a.id)">{{ a.rl_number }}</span>
    </button>
    <button
      v-if="counts && (counts.none > 0 || model === 'none')"
      type="button"
      class="rounded-lg px-3 py-2 text-left text-sm"
      :class="
        model === 'none'
          ? 'bg-amber-700 text-white'
          : 'bg-white text-amber-900 ring-1 ring-amber-300 hover:bg-amber-50'
      "
      :aria-pressed="model === 'none'"
      data-agent="none"
      @click="model = 'none'"
    >
      <span class="font-semibold">No agent</span>
      <span class="ml-1 tabular-nums">({{ counts.none }})</span>
      <span class="block text-xs" :class="model === 'none' ? 'text-white/80' : 'text-amber-800'"
        >Blocked until an agent is approved</span
      >
    </button>
  </div>
</template>
