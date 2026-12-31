<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { bulkMedicalSlip, fetchSlipFinalGroups, type SlipFinalGroup } from '@/api/medical'
import { toApiDate, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'

/** A ticked passport, as far as this page knows it (ticks on other pages: only the id). */
export interface SlipPassport {
  id: number
  /** Our own passport number (the list's No.). */
  entry_no?: number
  passport_name?: string
  passport_number?: string
}

/**
 * "Add medical slip" for the passports ticked on Ready for Medical (user, 2026-12-27): a slip
 * date per passport. Picking "date for all" fills every row; any row can then get its own date. One
 * processing agent's passports only. Saving makes them one new final medical group
 * (Bangladesh_One_Final_1, …), or adds them to an existing final group of that agent (user,
 * 2026-12-31: slips of the same submission come days apart), and moves them on to Medical →
 * Pending.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ passports: SlipPassport[] }>()
const emit = defineEmits<{
  saved: [
    result: { group: { id: number; name: string }; count: number; added_to_existing?: boolean },
  ]
}>()

const allId = useId()
const dateForAll = ref('')
const dates = ref<Record<number, string>>({})
const error = ref<string | null>(null)
const isSaving = ref(false)

/** New final group, or an existing one of the same agent (user, 2026-12-31). */
const groupChoice = ref<'new' | 'existing'>('new')
const finalGroups = ref<SlipFinalGroup[]>([])
const finalGroupId = ref<number | null>(null)
const groupsLoading = ref(false)
const groupSelectId = useId()
const groupLabelId = useId()
const choiceClass =
  'rounded-lg px-3 py-2.5 text-sm font-semibold ring-1 transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary-600'
const choiceOn = 'bg-primary-900 text-white ring-primary-900'
const choiceOff = 'bg-white text-primary-900 ring-slate-300 hover:bg-primary-50'

async function loadFinalGroups() {
  finalGroups.value = []
  groupsLoading.value = true
  try {
    finalGroups.value = await fetchSlipFinalGroups(props.passports.map((p) => p.id))
  } catch {
    finalGroups.value = []
  } finally {
    groupsLoading.value = false
  }
}

function groupText(g: SlipFinalGroup): string {
  const from = g.slip_date_from ? toDisplayDate(g.slip_date_from) : null
  const to = g.slip_date_to ? toDisplayDate(g.slip_date_to) : null
  const dates = from ? (to && to !== from ? `${from} – ${to}` : from) : 'no slip now'
  return `${g.name} · ${g.passports_count} passport(s) · slip ${dates}`
}

watch(open, (isOpen) => {
  if (!isOpen) return
  dateForAll.value = ''
  dates.value = Object.fromEntries(props.passports.map((p) => [p.id, '']))
  error.value = null
  groupChoice.value = 'new'
  finalGroupId.value = null
  loadFinalGroups()
})

function applyToAll() {
  if (!dateForAll.value) return
  dates.value = Object.fromEntries(props.passports.map((p) => [p.id, dateForAll.value]))
}

const missing = computed(() => props.passports.filter((p) => !toApiDate(dates.value[p.id])).length)

async function save() {
  if (isSaving.value) return
  if (missing.value) {
    error.value = `Enter the medical slip date of every passport (${missing.value} missing).`
    return
  }
  if (groupChoice.value === 'existing' && finalGroupId.value === null) {
    error.value = 'Pick the final group to add them to.'
    return
  }
  isSaving.value = true
  error.value = null
  try {
    const result = await bulkMedicalSlip(
      props.passports.map((p) => ({
        passport_id: p.id,
        medical_slip_date: toApiDate(dates.value[p.id])!,
      })),
      groupChoice.value === 'existing' ? finalGroupId.value : null,
    )
    emit('saved', result)
    open.value = false
  } catch (e) {
    const status = errorStatus(e)
    if (status === 422) {
      const fields = fieldErrors(e)
      error.value =
        fields.passport_ids ?? fields.final_group_id ?? Object.values(fields)[0] ?? errorMessage(e)
    } else if (status !== 401) {
      error.value = errorMessage(e, 'Could not save the medical slips. Please try again.')
    }
  } finally {
    isSaving.value = false
  }
}

const inputClass =
  'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-primary-600'
</script>

<template>
  <BaseDialog v-model:open="open" title="Add medical slip" :busy="isSaving">
    <p
      v-if="error"
      role="alert"
      class="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
      data-bulk-slip-error
    >
      {{ error }}
    </p>

    <form class="mt-5 space-y-4" novalidate @submit.prevent="save">
      <div>
        <label :for="allId" class="block text-sm font-medium text-slate-700">
          Medical slip date for all (MYGRAM)
        </label>
        <div class="mt-1 flex gap-2">
          <input
            :id="allId"
            v-model="dateForAll"
            type="date"
            :class="inputClass"
            data-bulk-slip-date
            @change="applyToAll"
          />
        </div>
      </div>

      <!-- New or existing final group: two buttons (user, 2026-12-31). -->
      <div data-slip-group-choice>
        <p :id="groupLabelId" class="block text-sm font-medium text-slate-700">Final group</p>
        <div class="mt-1 grid grid-cols-2 gap-2" role="radiogroup" :aria-labelledby="groupLabelId">
          <button
            type="button"
            role="radio"
            :aria-checked="groupChoice === 'new'"
            :class="[choiceClass, groupChoice === 'new' ? choiceOn : choiceOff]"
            data-slip-group-new
            @click="groupChoice = 'new'"
          >
            New group
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="groupChoice === 'existing'"
            :disabled="!finalGroups.length"
            :class="[choiceClass, groupChoice === 'existing' ? choiceOn : choiceOff]"
            data-slip-group-existing
            @click="groupChoice = 'existing'"
          >
            Existing group
          </button>
        </div>
        <p v-if="groupsLoading" class="mt-1 text-xs text-muted">Loading this agent's groups…</p>
        <p v-else-if="!finalGroups.length" class="mt-1 text-xs text-muted">
          This agent has no final group yet.
        </p>
        <div v-if="groupChoice === 'existing'" class="mt-2">
          <label :for="groupSelectId" class="sr-only">Final group to add them to</label>
          <select
            :id="groupSelectId"
            v-model="finalGroupId"
            :class="inputClass"
            data-slip-group-select
          >
            <option :value="null" disabled>Pick a final group…</option>
            <option v-for="g in finalGroups" :key="g.id" :value="g.id">{{ groupText(g) }}</option>
          </select>
        </div>
      </div>

      <p class="text-sm font-medium text-slate-700" data-bulk-slip-count>
        {{ passports.length }} {{ passports.length === 1 ? 'passport' : 'passports' }}
      </p>
      <ul class="max-h-80 space-y-1 overflow-y-auto rounded-xl bg-surface p-1" data-slip-rows>
        <li
          v-for="p in passports"
          :key="p.id"
          class="flex items-center justify-between gap-3 px-3 py-2"
          :data-slip-row="p.id"
        >
          <!-- Full name; our No. and the passport number on the next line (user, 2026-12-27). -->
          <span class="min-w-0 text-sm">
            <span class="block font-semibold break-words text-ink">{{
              p.passport_name ?? `Passport #${p.id}`
            }}</span>
            <span class="block text-xs text-slate-600" data-slip-row-numbers>
              <strong v-if="p.entry_no" class="font-bold text-tone-flame" data-slip-row-entry>{{
                p.entry_no
              }}</strong>
              <template v-if="p.entry_no && p.passport_number"> · </template>
              <span v-if="p.passport_number" class="font-mono">{{ p.passport_number }}</span>
            </span>
          </span>
          <span class="flex shrink-0 items-center">
            <input
              v-model="dates[p.id]"
              type="date"
              :class="[inputClass, 'w-44']"
              :aria-label="`Medical slip date of ${p.passport_number ?? p.id}`"
              data-slip-row-date
            />
          </span>
        </li>
      </ul>

      <div
        class="flex flex-col-reverse gap-3 border-t border-stroke pt-4 sm:flex-row sm:justify-end"
      >
        <button
          type="button"
          class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
          :disabled="isSaving"
          @click="open = false"
        >
          Cancel
        </button>
        <button type="submit" class="btn btn-accent" :disabled="isSaving" data-bulk-slip-save>
          {{
            isSaving
              ? 'Saving…'
              : groupChoice === 'existing'
                ? 'Save slip & add to final group'
                : 'Save slip & make final group'
          }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
