<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { bulkMedicalSlip } from '@/api/medical'
import { toApiDate } from '@/lib/dates'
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
 * (Bangladesh_One_Final_1, …) and moves them on to Medical → Pending.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ passports: SlipPassport[] }>()
const emit = defineEmits<{
  saved: [result: { group: { id: number; name: string }; count: number }]
}>()

const allId = useId()
const dateForAll = ref('')
const dates = ref<Record<number, string>>({})
const error = ref<string | null>(null)
const isSaving = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  dateForAll.value = ''
  dates.value = Object.fromEntries(props.passports.map((p) => [p.id, '']))
  error.value = null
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
  isSaving.value = true
  error.value = null
  try {
    const result = await bulkMedicalSlip(
      props.passports.map((p) => ({
        passport_id: p.id,
        medical_slip_date: toApiDate(dates.value[p.id])!,
      })),
    )
    emit('saved', result)
    open.value = false
  } catch (e) {
    const status = errorStatus(e)
    if (status === 422) {
      const fields = fieldErrors(e)
      error.value = fields.passport_ids ?? Object.values(fields)[0] ?? errorMessage(e)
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
    <p class="rounded-xl bg-surface p-3 text-sm" data-bulk-slip-count>
      <strong>{{ passports.length }}</strong> ticked passport(s) of one processing agent. They
      become one <strong>final medical group</strong> and move to Medical → Pending.
    </p>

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
          {{ isSaving ? 'Saving…' : 'Save slip & make final group' }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
