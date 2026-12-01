<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import QuickAddModal, { type QuickAddValues } from '@/components/QuickAddModal.vue'
import SearchSelect from '@/components/SearchSelect.vue'
import { recordMedicalResult, updateMedicalDate } from '@/api/medical'
import { createMedicalCenter, searchMedicalCenters } from '@/api/medicalCenters'
import { useToast } from '@/composables/useToast'
import { addDays, businessToday, toApiDate, toDisplayDate } from '@/lib/dates'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'
import { PASSPORT_ROLES } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth'
import { useCountriesStore } from '@/stores/countries'
import { useDateRules } from '@/lib/dateRules'
import type { MedicalCenterSummary, MedicalSaveResponse } from '@/types/medical'
import type { PassportEntry } from '@/types/passport'

/**
 * "Mark NAME as FIT?" in two steps, each saved on its own.
 *
 * Step 1, medical details: the medical date (today or earlier) and the medical centre, both
 * required. "Save & continue" saves them to the passport (PATCH /medical-date); the passport
 * stays in Medical → Pending, and closing the dialog after this keeps them.
 *
 * Step 2, the fit certificate: issue date (required, not in the future) and expiry date
 * (required, after the issue date), prefilled with the issue date plus the standard validity
 * from the settings. Shown only once step 1 is saved; Confirm records the fit result and the
 * passport moves to Medical → Fit (it is not in Calling until it is marked Online).
 *
 * A passport whose medical date and centre are already saved opens on step 2, with a link
 * back to step 1 to change them.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ passport: PassportEntry | null }>()
const emit = defineEmits<{
  saved: [response: MedicalSaveResponse]
  /** Step 1 was saved: the list should show the new medical date and centre. */
  detailsSaved: [passport: PassportEntry]
}>()

const toast = useToast()
const auth = useAuthStore()

const medicalDateId = useId()
const issueId = useId()
const expiryId = useId()

const step = ref<1 | 2>(1)
const today = ref(businessToday())

/* ---------- Step 1: medical date and centre ---------- */

/** What is saved on the passport (step 1 is complete when both are set). */
const savedDate = ref<string | null>(null)
const savedCenter = ref<MedicalCenterSummary | null>(null)
const step1Done = computed(() => Boolean(savedDate.value && savedCenter.value))

const medicalDate = ref('')
const center = ref<MedicalCenterSummary | null>(null)

const fetchCenters = (q: string) => searchMedicalCenters(q)
/** Data entry and the operations head add a centre here; only the head manages the list. */
const canAddCenter = computed(() => !!auth.user && PASSPORT_ROLES.includes(auth.user.role))
const centerModalOpen = ref(false)
const centerQuery = ref('')

function openCenterModal(query: string) {
  centerQuery.value = query
  centerModalOpen.value = true
}

const saveCenter = (values: QuickAddValues) => createMedicalCenter(values.name)

function onCenterAdded(item: MedicalCenterSummary) {
  center.value = item
  toast.success(`Medical center “${item.name}” added.`)
}

/* ---------- Step 2: the fit certificate ---------- */

const issueDate = ref('')
const expiryDate = ref('')
/** The user typed their own expiry: changing the issue date no longer moves it. */
const expiryEdited = ref(false)

const countries = useCountriesStore()
const dateRules = useDateRules(() => props.passport?.company?.country?.code)
/** Settings → Date rules: Fit result validity (90 days until changed). */
const validityDays = computed(() => dateRules.value.medical_validity_days)

const standardExpiry = computed(() => {
  const issue = toApiDate(issueDate.value)
  return issue ? addDays(issue, validityDays.value) : ''
})

/* ---------- Shared state ---------- */

const errors = ref<Record<string, string>>({})
const banner = ref<string | null>(null)
const isSaving = ref(false)

/** Step 2 starts from the saved medical date (when not in the future). */
function startStep2() {
  const date = savedDate.value ?? ''
  issueDate.value = date && date <= today.value ? date : today.value
  expiryEdited.value = false
  expiryDate.value = standardExpiry.value
  errors.value = {}
  banner.value = null
  step.value = 2
}

function startStep1() {
  medicalDate.value = savedDate.value ?? ''
  center.value = savedCenter.value
  errors.value = {}
  banner.value = null
  step.value = 1
}

watch(open, async (isOpen) => {
  if (!isOpen) return
  const passport = props.passport
  today.value = businessToday()
  savedDate.value = passport?.medical_date ?? null
  savedCenter.value = passport?.medical_center ?? passport?.medical_slip?.medical_center ?? null
  medicalDate.value = savedDate.value ?? ''
  center.value = savedCenter.value
  issueDate.value = ''
  expiryDate.value = ''
  expiryEdited.value = false
  errors.value = {}
  banner.value = null
  step.value = 1
  // A changed setting applies without reloading the app; on failure the last values stay.
  await countries.refreshDefaults()
  if (!open.value) return
  if (step1Done.value) startStep2()
})

watch(medicalDate, () => delete errors.value.medical_date)
watch(center, () => delete errors.value.medical_center_id)

watch(issueDate, () => {
  delete errors.value.issue_date
  if (!expiryEdited.value) expiryDate.value = standardExpiry.value
})

function onExpiryInput(value: string) {
  expiryDate.value = value
  expiryEdited.value = true
  delete errors.value.expiry_date
}

/** Shown when the expiry is not the standard validity. */
const validityHint = computed(() => {
  const expiry = toApiDate(expiryDate.value)
  if (!standardExpiry.value || !expiry || expiry === standardExpiry.value) return null
  return `The standard validity is ${validityDays.value} days (${toDisplayDate(standardExpiry.value)}). This expiry date is different.`
})

/** Puts a failed save's errors on the step's fields; anything else goes in the banner. */
function showError(error: unknown, known: string[], fallback: string) {
  const status = errorStatus(error)
  if (status === 422) {
    errors.value = fieldErrors(error)
    const other = Object.entries(errors.value).filter(([k]) => !known.includes(k))
    if (other.length > 0 || Object.keys(errors.value).length === 0)
      banner.value = other.map(([, m]) => m).join(' ') || errorMessage(error)
  } else if (status === 403) {
    banner.value = errorMessage(error, 'You are not allowed to do this.')
  } else if (status !== 401) {
    banner.value = errorMessage(error, fallback)
  }
}

/** Step 1: saves the medical date and centre, then moves on to step 2. */
async function saveDetails() {
  const passport = props.passport
  if (!passport || isSaving.value) return
  banner.value = null
  const date = toApiDate(medicalDate.value)
  const e: Record<string, string> = {}
  if (!medicalDate.value) e.medical_date = 'Enter the medical date.'
  else if (!date) e.medical_date = 'Enter a valid date.'
  else if (date > today.value) e.medical_date = 'The medical date cannot be in the future.'
  if (!center.value) e.medical_center_id = 'Choose the medical center.'
  errors.value = e
  if (Object.keys(e).length > 0 || !center.value) return

  // Nothing changed: no need to save again.
  if (date === savedDate.value && center.value.id === savedCenter.value?.id) {
    startStep2()
    return
  }

  isSaving.value = true
  try {
    const updated = await updateMedicalDate(passport.id, date, center.value.id)
    savedDate.value = updated.medical_date ?? date
    savedCenter.value =
      updated.medical_center ?? updated.medical_slip?.medical_center ?? center.value
    toast.success(`${passport.passport_number}: medical date and center saved.`)
    emit('detailsSaved', updated)
    startStep2()
  } catch (error) {
    showError(
      error,
      ['medical_date', 'medical_center_id'],
      'Could not save the medical details. Please try again.',
    )
  } finally {
    isSaving.value = false
  }
}

/** Step 2: records the fit result. */
async function saveFit() {
  const passport = props.passport
  if (!passport || isSaving.value || !step1Done.value) return
  banner.value = null
  const issue = toApiDate(issueDate.value)
  const expiry = toApiDate(expiryDate.value)
  const e: Record<string, string> = {}
  if (!issueDate.value) e.issue_date = 'Enter the medical issue date.'
  else if (!issue) e.issue_date = 'Enter a valid date.'
  else if (issue > today.value) e.issue_date = 'The issue date cannot be in the future.'
  if (!expiryDate.value) e.expiry_date = 'Enter the expiry date.'
  else if (!expiry) e.expiry_date = 'Enter a valid date.'
  else if (issue && expiry <= issue) e.expiry_date = 'The expiry date must be after the issue date.'
  errors.value = e
  if (Object.keys(e).length > 0) return

  isSaving.value = true
  try {
    const response = await recordMedicalResult(passport.id, 'fit', {
      issue_date: issue,
      expiry_date: expiry,
    })
    emit('saved', response)
    open.value = false
  } catch (error) {
    showError(error, ['issue_date', 'expiry_date'], 'Could not save the result. Please try again.')
  } finally {
    isSaving.value = false
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 focus:border-primary-600'
</script>

<template>
  <BaseDialog
    v-model:open="open"
    :title="passport ? `Mark ${passport.passport_name} as FIT?` : 'Mark as FIT?'"
    :busy="isSaving"
  >
    <p class="mb-4 text-xs font-semibold tracking-wide text-primary-800 uppercase" data-fit-step>
      Step {{ step }} of 2 · {{ step === 1 ? 'Medical details' : 'Fit certificate' }}
    </p>

    <p
      v-if="banner"
      role="alert"
      class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
      data-fit-banner
    >
      {{ banner }}
    </p>

    <!-- Step 1: medical date and centre, saved on their own. -->
    <form
      v-if="step === 1"
      class="space-y-4"
      novalidate
      data-fit-step1
      @submit.prevent="saveDetails"
    >
      <div data-fit-field="medical_date">
        <label :for="medicalDateId" class="block text-sm font-medium text-slate-700">
          Medical date<span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="medicalDateId"
          v-model="medicalDate"
          type="date"
          :max="today"
          required
          :class="[inputClass, errors.medical_date ? 'border-red-500' : 'border-slate-300']"
          :aria-invalid="errors.medical_date ? 'true' : undefined"
          :aria-describedby="
            errors.medical_date ? `${medicalDateId}-error` : `${medicalDateId}-hint`
          "
        />
        <p
          v-if="!errors.medical_date"
          :id="`${medicalDateId}-hint`"
          class="mt-1 text-xs text-muted"
        >
          {{ toDisplayDate(toApiDate(medicalDate)) || 'DD-MM-YYYY' }} · The day of the medical
          (today or earlier).
        </p>
        <p v-else :id="`${medicalDateId}-error`" class="mt-1 text-sm text-red-700">
          {{ errors.medical_date }}
        </p>
      </div>

      <SearchSelect
        v-model="center"
        :fetch="fetchCenters"
        label="Medical center"
        required
        placeholder="Search medical center…"
        :add-label="canAddCenter ? 'Add new medical center' : undefined"
        :error="errors.medical_center_id"
        clearable
        data-fit-field="medical_center"
        @add="openCenterModal"
      />

      <p class="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
        Saved on its own: the passport stays in Pending until the fit certificate is entered in step
        2.
      </p>

      <div class="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <button
          v-if="step1Done"
          type="button"
          class="rounded-full px-5 py-2 font-semibold text-primary-800 hover:bg-primary-50"
          :disabled="isSaving"
          data-fit-back
          @click="startStep2"
        >
          Back to step 2
        </button>
        <button
          v-else
          type="button"
          class="rounded-full px-5 py-2 font-semibold text-primary-800 hover:bg-primary-50"
          :disabled="isSaving"
          @click="open = false"
        >
          Cancel
        </button>
        <button
          type="submit"
          class="btn btn-primary text-sm"
          :disabled="isSaving"
          data-fit-save-details
        >
          {{ isSaving ? 'Saving…' : 'Save & continue' }}
        </button>
      </div>
    </form>

    <!-- Step 2: the fit certificate (only once step 1 is saved). -->
    <form
      v-else-if="step1Done"
      class="space-y-4"
      novalidate
      data-fit-dialog
      @submit.prevent="saveFit"
    >
      <div
        class="flex items-start justify-between gap-3 rounded-lg bg-surface px-3 py-2 text-sm"
        data-fit-details
      >
        <p>
          <span class="text-muted">Medical:</span>
          <span class="font-medium text-ink">{{ toDisplayDate(savedDate ?? '') }}</span>
          <span class="text-muted"> · </span>
          <span class="font-medium text-ink">{{ savedCenter?.name }}</span>
        </p>
        <button
          type="button"
          class="shrink-0 font-semibold text-primary-800 underline-offset-2 hover:underline"
          :disabled="isSaving"
          data-fit-change-details
          @click="startStep1"
        >
          Change
        </button>
      </div>

      <div data-fit-field="issue_date">
        <label :for="issueId" class="block text-sm font-medium text-slate-700">
          Medical issue date<span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="issueId"
          v-model="issueDate"
          type="date"
          required
          :max="today"
          :class="[inputClass, errors.issue_date ? 'border-red-500' : 'border-slate-300']"
          :aria-invalid="errors.issue_date ? 'true' : undefined"
          :aria-describedby="errors.issue_date ? `${issueId}-error` : `${issueId}-hint`"
        />
        <p v-if="!errors.issue_date" :id="`${issueId}-hint`" class="mt-1 text-xs text-muted">
          {{ toDisplayDate(toApiDate(issueDate)) || 'DD-MM-YYYY' }} · today or earlier
        </p>
        <p v-else :id="`${issueId}-error`" class="mt-1 text-sm text-red-700">
          {{ errors.issue_date }}
        </p>
      </div>

      <div data-fit-field="expiry_date">
        <label :for="expiryId" class="block text-sm font-medium text-slate-700">
          Expiry date<span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="expiryId"
          :value="expiryDate"
          type="date"
          required
          :class="[inputClass, errors.expiry_date ? 'border-red-500' : 'border-slate-300']"
          :aria-invalid="errors.expiry_date ? 'true' : undefined"
          :aria-describedby="errors.expiry_date ? `${expiryId}-error` : `${expiryId}-hint`"
          @input="onExpiryInput(($event.target as HTMLInputElement).value)"
        />
        <p v-if="!errors.expiry_date" :id="`${expiryId}-hint`" class="mt-1 text-xs text-muted">
          {{ toDisplayDate(toApiDate(expiryDate)) || 'DD-MM-YYYY' }} · after the issue date ·
          standard {{ validityDays }} days
        </p>
        <p v-else :id="`${expiryId}-error`" class="mt-1 text-sm text-red-700">
          {{ errors.expiry_date }}
        </p>
        <p
          v-if="validityHint"
          class="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"
          role="status"
          data-validity-hint
        >
          {{ validityHint }}
        </p>
      </div>

      <p class="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
        The passport moves to the Fit tab. Mark it Online there to send it to Calling / Work Permit.
      </p>

      <div class="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <button
          type="button"
          class="rounded-full px-5 py-2 font-semibold text-primary-800 hover:bg-primary-50"
          :disabled="isSaving"
          @click="open = false"
        >
          Cancel
        </button>
        <button type="submit" class="btn btn-primary text-sm" :disabled="isSaving" data-fit-confirm>
          {{ isSaving ? 'Saving…' : 'Confirm' }}
        </button>
      </div>
    </form>
  </BaseDialog>

  <!-- Outside the dialog's forms: forms cannot be nested. -->
  <QuickAddModal
    v-model:open="centerModalOpen"
    title="Add new medical center"
    name-label="Medical center name"
    :initial-name="centerQuery"
    :save="saveCenter"
    @saved="onCenterAdded"
  />
</template>
