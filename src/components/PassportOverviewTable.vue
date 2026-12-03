<script setup lang="ts">
import { RouterLink } from 'vue-router'
import LatestStatusText from '@/components/LatestStatusText.vue'
import { businessToday, toDisplayDate } from '@/lib/dates'
import type { PassportOverview } from '@/types/passport'

/**
 * Read-only passport overview (All Passports): a table on wide screens, cards on narrow
 * ones. The passport number sits under the name; Agent is the recruitment agent. No actions and no sorting (the API lists newest first). `linked` (default true)
 * links each name to the passport page; off for roles that cannot open it (accounts).
 */
withDefaults(defineProps<{ entries: PassportOverview[]; linked?: boolean }>(), { linked: true })

/** created_at is a timestamp: show its Dhaka calendar date. */
const enteredOn = (createdAt: string) => {
  const date = new Date(createdAt)
  return Number.isNaN(date.getTime()) ? '' : toDisplayDate(businessToday(date))
}

const typeLabel = (type: string) => (type === 'agency' ? 'Agency' : 'Person')

const headers = [
  'No.',
  'Passport name',
  'Latest status',
  'Agent',
  'Reference',
  'Company',
  'Entered by',
]
</script>

<template>
  <!-- Phones: cards, no buttons -->
  <ul class="divide-y divide-stroke md:hidden">
    <li v-for="entry in entries" :key="entry.id" class="py-4" data-row>
      <component
        :is="linked ? RouterLink : 'div'"
        :to="linked ? { name: 'passport-detail', params: { id: entry.id } } : undefined"
        class="block rounded-sm"
      >
        <span
          class="block font-semibold break-words text-primary-900"
          :class="{ 'underline-offset-4 hover:underline': linked }"
        >
          {{ entry.passport_name }}
        </span>
        <span class="block font-mono text-sm tracking-wider text-slate-700">
          {{ entry.passport_number }}
        </span>
      </component>
      <p class="mt-1 text-xs text-muted" data-entry-no>
        No. <span class="font-semibold text-ink tabular-nums">{{ entry.entry_no }}</span>
      </p>
      <div class="mt-2 text-base">
        <LatestStatusText :latest-status="entry.latest_status" />
      </div>
      <dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt class="text-muted">Agent</dt>
        <dd class="text-slate-800">
          <template v-if="entry.agent">
            {{ entry.agent.name }}
            <span v-if="entry.agent.pending" class="text-xs text-muted">(waiting approval)</span>
          </template>
          <template v-else>—</template>
        </dd>
        <dt class="text-muted">Reference</dt>
        <dd class="text-slate-800">
          <template v-if="entry.reference">
            {{ entry.reference.name }}
            <span class="text-xs text-muted">({{ typeLabel(entry.reference.type) }})</span>
          </template>
          <template v-else>—</template>
        </dd>
        <dt class="text-muted">Company</dt>
        <dd class="text-slate-800">
          {{ entry.company.name }}
          <span class="text-xs text-muted">· {{ entry.company.country.name }}</span>
        </dd>
        <dt class="text-muted">Entered by</dt>
        <dd class="text-slate-800">
          {{ entry.entered_by?.name ?? '—' }}
          <span class="text-xs text-muted">{{ enteredOn(entry.created_at) }}</span>
        </dd>
      </dl>
    </li>
  </ul>

  <!-- Tablets and up: table -->
  <div class="hidden overflow-x-auto md:block">
    <table class="w-full text-left text-sm">
      <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
        <tr>
          <th
            v-for="header in headers"
            :key="header"
            scope="col"
            class="py-3 pr-4 font-semibold whitespace-nowrap"
          >
            {{ header }}
          </th>
        </tr>
      </thead>
      <tbody class="divide-y divide-stroke">
        <tr v-for="entry in entries" :key="entry.id" class="align-top" data-row>
          <td class="py-3 pr-4 text-right text-slate-700 tabular-nums" data-cell="entry_no">
            {{ entry.entry_no }}
          </td>
          <td class="py-3 pr-4">
            <RouterLink
              v-if="linked"
              :to="{ name: 'passport-detail', params: { id: entry.id } }"
              class="rounded-sm font-semibold text-primary-900 underline-offset-4 hover:underline"
            >
              {{ entry.passport_name }}
            </RouterLink>
            <span v-else class="font-semibold text-primary-900" data-name>
              {{ entry.passport_name }}
            </span>
            <span
              class="block font-mono text-xs tracking-wider text-slate-600"
              data-passport-number
            >
              {{ entry.passport_number }}
            </span>
          </td>
          <!-- Wraps to two lines instead of one long line (e.g. "Visa issued - BMET and flight pending"). -->
          <td class="max-w-56 min-w-40 py-3 pr-4" data-cell="status">
            <LatestStatusText :latest-status="entry.latest_status" />
          </td>
          <td class="py-3 pr-4 text-slate-800" data-cell="agent">
            <template v-if="entry.agent">
              {{ entry.agent.name }}
              <span class="block text-xs text-muted">
                {{ entry.agent.code
                }}<template v-if="entry.agent.pending"> · waiting approval</template>
              </span>
            </template>
            <template v-else>—</template>
          </td>
          <td class="py-3 pr-4 text-slate-800">
            <template v-if="entry.reference">
              {{ entry.reference.name }}
              <span class="block text-xs text-muted">{{ typeLabel(entry.reference.type) }}</span>
            </template>
            <template v-else>—</template>
          </td>
          <td class="py-3 pr-4 text-slate-800">
            {{ entry.company.name }}
            <span class="block text-xs text-muted">{{ entry.company.country.name }}</span>
          </td>
          <td class="py-3 whitespace-nowrap text-slate-800">
            {{ entry.entered_by?.name ?? '—' }}
            <span class="block text-xs text-muted">{{ enteredOn(entry.created_at) }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
