<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { updateMedicalSlip } from '@/api/medical'
import { useToast } from '@/composables/useToast'
import { toApiDate, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'
import { useWorkflowStore } from '@/stores/workflow'
import type { PassportEntry } from '@/types/passport'

/**
 * Adds or edits a passport's medical slip ("MYGRAM"): only the slip date (required). Saving
 * it moves a "not started" passport into Medical → Pending. The medical date and centre are
 * entered later, in step 1 of "Mark as FIT"; editing the slip leaves them as they are.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  passport: PassportEntry | null
  /** Replaces the default success toast (e.g. "Moved to Medical Pending"). */
  successMessage?: string
}>()
const emit = defineEmits<{ saved: [passport: PassportEntry] }>()

const toast = useToast()
const workflow = useWorkflowStore()

const dateId = useId()

const slipDate = ref('')
const errors = ref<Record<string, string>>({})
const banner = ref<string | null>(null)
const isSaving = ref(false)

const isEdit = computed(() => Boolean(props.passport?.medical_slip?.date))
const title = computed(() => (isEdit.value ? 'Edit medical slip' : 'Add medical slip'))

/**
 * A new slip needs the passport's recruitment agent approved by the Operations Head (the API
 * refuses it too). Editing an existing slip is not blocked.
 */
const agentBlock = computed(() => {
  const status = props.passport?.agent_status
  if (isEdit.value || !status || status === 'approved') return null
  return status === 'pending'
    ? 'Recruitment agent not approved yet. The Operations Head must approve it before the medical slip.'
    : 'Assign a recruitment agent first. The Operations Head must approve it before the medical slip.'
})

watch(open, (isOpen) => {
  if (!isOpen) return
  const slip = props.passport?.medical_slip
  slipDate.value = slip?.date ?? ''
  errors.value = {}
  banner.value = null
})

watch(slipDate, () => delete errors.value.medical_slip_date)

/* ---------- Saving ---------- */

function validate(): boolean {
  const e: Record<string, string> = {}
  if (!slipDate.value) e.medical_slip_date = 'Enter the medical slip date.'
  else if (!toApiDate(slipDate.value)) e.medical_slip_date = 'Enter a valid date.'
  errors.value = e
  return Object.keys(e).length === 0
}

async function save() {
  const passport = props.passport
  if (!passport || isSaving.value) return
  banner.value = null
  if (!validate()) return
  isSaving.value = true
  try {
    const updated = await updateMedicalSlip(passport.id, {
      medical_slip_date: toApiDate(slipDate.value),
    })
    toast.success(
      props.successMessage ??
        (passport.medical_status === 'not_started'
          ? `${passport.passport_number}: medical slip saved. It is now in Medical → Pending.`
          : `${passport.passport_number}: medical slip updated.`),
    )
    workflow.refresh()
    emit('saved', updated)
    open.value = false
  } catch (error) {
    const status = errorStatus(error)
    if (status === 422) {
      errors.value = fieldErrors(error)
      if (!errors.value.medical_slip_date) banner.value = errorMessage(error)
    } else if (status === 403) {
      banner.value = errorMessage(error, 'You are not allowed to change this medical slip.')
    } else if (status !== 401) {
      banner.value = errorMessage(error, 'Could not save the medical slip. Please try again.')
    }
  } finally {
    isSaving.value = false
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 focus:border-primary-600'
</script>

<template>
  <BaseDialog v-model:open="open" :title="title" :busy="isSaving">
    <p v-if="passport" class="rounded-xl bg-surface p-3 text-sm" data-slip-passport>
      <span class="font-semibold text-ink">{{ passport.passport_name }}</span>
      <span class="ml-2 font-mono tracking-wider text-slate-700">{{
        passport.passport_number
      }}</span>
    </p>

    <p
      v-if="banner"
      role="alert"
      class="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
    >
      {{ banner }}
    </p>

    <p
      v-if="agentBlock"
      role="alert"
      class="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900"
      data-agent-block
    >
      {{ agentBlock }}
    </p>

    <form class="mt-5 space-y-5" novalidate @submit.prevent="save">
      <div data-field="medical_slip_date">
        <label :for="dateId" class="block text-sm font-medium text-slate-700">
          Medical slip date (MYGRAM)<span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="dateId"
          v-model="slipDate"
          type="date"
          required
          :class="[inputClass, errors.medical_slip_date ? 'border-red-500' : 'border-slate-300']"
          :aria-invalid="errors.medical_slip_date ? 'true' : undefined"
          :aria-describedby="`${dateId}-hint${errors.medical_slip_date ? ` ${dateId}-error` : ''}`"
        />
        <p :id="`${dateId}-hint`" class="mt-1 text-xs text-muted">
          {{ toDisplayDate(toApiDate(slipDate)) || 'DD-MM-YYYY' }}
        </p>
        <p
          v-if="errors.medical_slip_date"
          :id="`${dateId}-error`"
          class="mt-1 text-sm text-red-700"
        >
          {{ errors.medical_slip_date }}
        </p>
      </div>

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
        <button
          type="submit"
          class="btn btn-accent"
          :disabled="isSaving || Boolean(agentBlock)"
          data-action="save"
        >
          {{ isSaving ? 'Saving…' : 'Save slip' }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
