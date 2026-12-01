<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import SearchSelect from '@/components/SearchSelect.vue'
import QuickAddModal, { type QuickAddValues } from '@/components/QuickAddModal.vue'
import CountrySelect from '@/components/CountrySelect.vue'
import ScanCrop from '@/components/ScanCrop.vue'
import ScanFileInput from '@/components/ScanFileInput.vue'
import { SCAN_TOO_LARGE_FOR_SERVER } from '@/api/passportScan'
import {
  SCAN_FORMAT_HELP,
  ScanReaderUnavailable,
  readPassportScan,
  type ScanFields,
} from '@/lib/passportScanReader'
import { createPassport, getPassport, updatePassport } from '@/api/passports'
import { createReference, searchReferences } from '@/api/references'
import { createCompany, searchCompanies } from '@/api/companies'
import { searchAgents } from '@/api/agents'
import { can } from '@/lib/permissions'
import type { AgentSummary } from '@/types/agents'
import { useToast } from '@/composables/useToast'
import { errorMessage, errorStatus, fieldErrors, firstFieldError } from '@/lib/errors'
import { addDays, addMonthsNoOverflow, toApiDate, toDisplayDate, todayApiDate } from '@/lib/dates'
import { useCountriesStore } from '@/stores/countries'
import { useWorkflowStore } from '@/stores/workflow'
import { useDateRules } from '@/lib/dateRules'
import {
  PARENT_NAME_MAX,
  PASSPORT_NAME_MAX,
  PERMANENT_ADDRESS_MAX,
  latestBirthDate,
  normalizePassportName,
  normalizePassportNameInput,
  normalizePassportNumber,
  validatePassportForm,
  type PassportFormErrors,
  type PassportFormValues,
} from '@/lib/passportRules'
import type {
  Company,
  CompanySummary,
  PassportEntry,
  PassportPayload,
  Reference,
  ReferenceSummary,
} from '@/types/passport'
import type { CountrySummary } from '@/types/country'

/** Used when the default passport country setting gives no usable country. */
const FALLBACK_PASSPORT_COUNTRY: CountrySummary = { code: 'MY', name: 'Malaysia' }

const route = useRoute()
const router = useRouter()

/** Where an edit returns to: ?back= (an internal path, e.g. a company page) or the list. */
const backTarget = computed<RouteLocationRaw>(() => {
  const back = route.query.back
  return typeof back === 'string' && back.startsWith('/') && !back.startsWith('//')
    ? back
    : { name: 'passports' }
})
const backLabel = computed(() =>
  typeof backTarget.value === 'string' && backTarget.value.startsWith('/reports/companies')
    ? 'Company'
    : 'Passport Entry List',
)
const toast = useToast()
const countries = useCountriesStore()
const workflow = useWorkflowStore()

const nameId = useId()
const numberId = useId()
const dateId = useId()
const birthId = useId()
const expiryId = useId()
const fatherId = useId()
const motherId = useId()
const addressId = useId()

const entryId = computed(() => (route.name === 'passport-edit' ? Number(route.params.id) : null))
const isEdit = computed(() => entryId.value !== null)

/**
 * The recruitment agent (adding only, data entry): saved with the passport and sent to the
 * Operations Head for approval. Kept for the next passport of a batch.
 */
const agent = ref<AgentSummary | null>(null)
const canChooseAgent = computed(() => !isEdit.value && can('agents.assign'))
const agentSubtitle = (a: AgentSummary) =>
  a.is_own ? `Own · RL ${a.rl_number}` : `${a.code} · RL ${a.rl_number}`

/* ---------- Form state ---------- */

const today = todayApiDate()
const yesterday = addDays(today, -1)

const passportName = ref('')
const passportNumber = ref('')
const country = ref<CountrySummary | null>(null)
/** Edit mode: the saved country, kept selectable even if it was deactivated since. */
const savedCountry = ref<CountrySummary | null>(null)
/** New entries: the default country is being loaded (the dropdown shows a loading state). */
const isCountryLoading = ref(false)
/** The user picked a country themselves: a late-loading default must not replace it. */
let countryPickedByUser = false
/** Bumped on every reset, so an older, slower default load is ignored. */
let defaultRun = 0

function onCountryPicked(value: CountrySummary | null) {
  countryPickedByUser = true
  country.value = value
}
const dateOfBirth = ref('')
/** The personal data page (optional), filled from the scan copy. */
const fatherName = ref('')
const motherName = ref('')
const permanentAddress = ref('')
const reference = ref<ReferenceSummary | null>(null)
const company = ref<CompanySummary | null>(null)
const receivedDate = ref(today)
const expiryDate = ref('')
/** Settings → Date rules: minimum passport validity and minimum age. */
// The chosen company's country: its own limits apply.
const dateRules = useDateRules(() => company.value?.country?.code)
const dateLimits = computed(() => ({
  minValidityMonths: dateRules.value.passport_min_validity_months,
  minimumAgeYears: dateRules.value.minimum_age_years,
}))
/** The passport must be valid for at least the minimum months after the received date. */
const minExpiryDate = computed(
  () => addMonthsNoOverflow(receivedDate.value, dateLimits.value.minValidityMonths) || undefined,
)
/** Date of birth max: the minimum age before today (yesterday when there is none). */
const maxDateOfBirth = computed(() =>
  dateLimits.value.minimumAgeYears > 0
    ? latestBirthDate(today, dateLimits.value.minimumAgeYears)
    : yesterday,
)

const errors = ref<PassportFormErrors>({})
/** The passport scan copy: required on create, and on edit while the passport has none. */
const scanFile = ref<File | null>(null)
const scanError = ref<string | undefined>(undefined)
/** Upload progress while saving with a file (0–100), else null. */
const uploadProgress = ref<number | null>(null)
const scanRequired = computed(() => !isEdit.value || !entry.value?.has_scan)
const scanInput = useTemplateRef<{ focus: () => void }>('scanInput')

/* ---------- Reading the scan copy ---------- */

const SCAN_FIELD_LABELS: Record<keyof ScanFields, string> = {
  passport_name: 'Passport name',
  passport_number: 'Passport number',
  passport_expiry_date: 'Expiry date',
  date_of_birth: 'Date of birth',
  father_name: "Father's name",
  mother_name: "Mother's name",
  permanent_address: 'Permanent address',
}
/** What the last scan filled in, and which of those could not be verified. */
const scanFilled = ref<(keyof ScanFields)[]>([])
const scanUnsure = ref<(keyof ScanFields)[]>([])
/** The scan could not be read automatically (the OCR engine did not load). */
const scanUnread = ref(false)
/** The scan as an image, and each filled field's part of it, for checking the values. */
const scanPreview = ref<string | null>(null)
const scanCrops = ref<Partial<Record<keyof ScanFields, string>>>({})
/** A filled field's part of the scan, shown under it. */
const scanCropOf = (key: keyof ScanFields) =>
  scanFilled.value.includes(key) ? (scanCrops.value[key] ?? null) : null

/** Read and write each form field the scan can fill. */
const scanFieldSetters: Record<keyof ScanFields, [() => string, (value: string) => void]> = {
  passport_name: [() => passportName.value, (v) => (passportName.value = v)],
  passport_number: [() => passportNumber.value, (v) => (passportNumber.value = v)],
  passport_expiry_date: [() => expiryDate.value, (v) => (expiryDate.value = v)],
  date_of_birth: [() => dateOfBirth.value, (v) => (dateOfBirth.value = v)],
  father_name: [() => fatherName.value, (v) => (fatherName.value = v)],
  mother_name: [() => motherName.value, (v) => (motherName.value = v)],
  permanent_address: [() => permanentAddress.value, (v) => (permanentAddress.value = v)],
}

/**
 * Reads a chosen scan: refuses one in the wrong format, else fills the form from it.
 * Adding: every field read replaces what is there. Editing: only empty fields are filled,
 * so checked details are not overwritten by a replacement scan.
 */
async function checkScan(file: File): Promise<string | null> {
  scanFilled.value = []
  scanUnsure.value = []
  scanUnread.value = false
  scanPreview.value = null
  scanCrops.value = {}
  let result
  try {
    result = await readPassportScan(file)
  } catch (error) {
    // The OCR engine could not be downloaded (offline): keep the file, type by hand.
    if (error instanceof ScanReaderUnavailable) {
      scanUnread.value = true
      return null
    }
    // Anything else (a damaged file, a PDF that cannot be opened): refuse it, so a scan is
    // never uploaded without its format and clarity checks.
    console.error(error)
    return 'This file could not be checked. Please try again, or upload the scan as a JPG image.'
  }
  if (result.formatError) return result.formatError

  const filled: (keyof ScanFields)[] = []
  for (const key of Object.keys(SCAN_FIELD_LABELS) as (keyof ScanFields)[]) {
    const value = result.fields[key]
    const [get, set] = scanFieldSetters[key]
    if (!value || (isEdit.value && get())) continue
    set(value)
    clearError(key)
    filled.push(key)
  }
  scanFilled.value = filled
  scanUnsure.value = result.unsure.filter((key) => filled.includes(key))
  scanPreview.value = result.preview ?? null
  scanCrops.value = result.crops ?? {}
  return null
}

const scanMissing = computed(() =>
  scanFilled.value.length === 0 || isEdit.value
    ? []
    : (Object.keys(SCAN_FIELD_LABELS) as (keyof ScanFields)[]).filter(
        (key) => !scanFilled.value.includes(key),
      ),
)
const labelsOf = (keys: (keyof ScanFields)[]) => keys.map((k) => SCAN_FIELD_LABELS[k]).join(', ')
/** A field filled from the scan that could not be verified: shown with an amber border. */
const isUnsure = (key: keyof ScanFields) => scanUnsure.value.includes(key)

// Removing the scan resets what it filled (in edit mode those fields were empty before)
// and clears its notice, so a wrong scan leaves nothing behind.
watch(scanFile, (file) => {
  if (!file) {
    for (const key of scanFilled.value) {
      scanFieldSetters[key][1]('')
      clearError(key)
    }
    scanFilled.value = []
    scanUnsure.value = []
    scanUnread.value = false
    scanPreview.value = null
    scanCrops.value = {}
  }
})
/** Form-level error: network, server, permission. */
const banner = ref<string | null>(null)
const isSaving = ref(false)

const entry = ref<PassportEntry | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)
/** Edit mode: whether the API says this user may update the entry. */
const canSave = computed(() => !isEdit.value || (entry.value?.can.update ?? false))

const nameInput = useTemplateRef<HTMLInputElement>('nameInput')
const numberInput = useTemplateRef<HTMLInputElement>('numberInput')
const dateInput = useTemplateRef<HTMLInputElement>('dateInput')
const birthInput = useTemplateRef<HTMLInputElement>('birthInput')
const expiryInput = useTemplateRef<HTMLInputElement>('expiryInput')
const fatherInput = useTemplateRef<HTMLInputElement>('fatherInput')
const motherInput = useTemplateRef<HTMLInputElement>('motherInput')
const addressInput = useTemplateRef<HTMLInputElement>('addressInput')
const countrySelect = useTemplateRef<{ focus: () => void }>('countrySelect')
const referenceSelect = useTemplateRef<{ focus: () => void }>('referenceSelect')
const companySelect = useTemplateRef<{ focus: () => void }>('companySelect')

/* ---------- Loading / resetting ---------- */

function clearForm() {
  passportName.value = ''
  passportNumber.value = ''
  country.value = null
  countryPickedByUser = false
  dateOfBirth.value = ''
  expiryDate.value = ''
  fatherName.value = ''
  motherName.value = ''
  permanentAddress.value = ''
  scanFilled.value = []
  scanUnsure.value = []
  scanUnread.value = false
  scanPreview.value = null
  scanCrops.value = {}
  reference.value = null
  company.value = null
  errors.value = {}
  banner.value = null
  scanFile.value = null
  scanError.value = undefined
  uploadProgress.value = null
}

/**
 * New entries only: preselect the default passport country. Waits for BOTH the country
 * list and the settings (fetched again each time the form opens), then sets the value
 * once, matched by code. A missing, empty or inactive setting, or a failed request, falls
 * back to Malaysia. Never replaces a country the user already picked; edits keep theirs.
 */
async function applyPassportCountryDefault() {
  if (isEdit.value) return
  const run = ++defaultRun
  isCountryLoading.value = true
  try {
    const [, settingsLoaded] = await Promise.all([countries.load(), countries.refreshDefaults()])
    if (run !== defaultRun || isEdit.value || countryPickedByUser) return
    const code = settingsLoaded ? countries.defaults?.default_passport_country_code : null
    country.value =
      (code ? countries.byCode(code) : undefined) ??
      countries.byCode(FALLBACK_PASSPORT_COUNTRY.code) ??
      FALLBACK_PASSPORT_COUNTRY
  } finally {
    if (run === defaultRun) isCountryLoading.value = false
  }
}

async function focusName() {
  await nextTick()
  nameInput.value?.focus()
}

/** Adding starts with the scan copy (it fills the rest). */
async function focusScan() {
  await nextTick()
  scanInput.value?.focus()
}

async function init() {
  clearForm()
  entry.value = null
  savedCountry.value = null
  loadError.value = null
  receivedDate.value = today

  const id = entryId.value
  if (id === null) {
    focusScan()
    await applyPassportCountryDefault()
    return
  }
  // The country list is also needed in edit mode (for the dropdowns).
  countries.load()

  isLoading.value = true
  try {
    const loaded = await getPassport(id)
    if (entryId.value !== id) return
    entry.value = loaded
    passportName.value = loaded.passport_name
    passportNumber.value = loaded.passport_number
    country.value = loaded.country
    savedCountry.value = loaded.country
    dateOfBirth.value = loaded.date_of_birth ?? ''
    expiryDate.value = loaded.passport_expiry_date ?? ''
    fatherName.value = loaded.father_name ?? ''
    motherName.value = loaded.mother_name ?? ''
    permanentAddress.value = loaded.permanent_address ?? ''
    // Older entries always have a reference; newer ones may have none.
    reference.value = loaded.reference
    company.value = loaded.company
    receivedDate.value = loaded.passport_received_date
  } catch (error) {
    loadError.value =
      errorStatus(error) === 404
        ? 'This passport entry was not found. It may have been deleted.'
        : errorMessage(error, 'Could not load this passport entry.')
  } finally {
    isLoading.value = false
  }
  if (!loadError.value) focusName()
}

// The same component serves /new and /:id/edit, so re-initialize when the route changes.
watch(() => [route.name, route.params.id], init, { immediate: true })

/* ---------- Typing ---------- */

/** Applies a normalizer while typing and keeps the caret where the user expects it. */
function onNormalizedInput(
  event: Event,
  normalize: (value: string) => string,
  assign: (value: string) => void,
  field: keyof PassportFormErrors,
) {
  const el = event.target as HTMLInputElement
  const raw = el.value
  const next = normalize(raw)
  if (next !== raw) {
    const caret = normalize(raw.slice(0, el.selectionStart ?? raw.length)).length
    el.value = next
    el.setSelectionRange(caret, caret)
  }
  assign(next)
  clearError(field)
}

const setPassportName = (value: string) => (passportName.value = value)
const setPassportNumber = (value: string) => (passportNumber.value = value)
const setFatherName = (value: string) => (fatherName.value = value)
const setMotherName = (value: string) => (motherName.value = value)
const setPermanentAddress = (value: string) => (permanentAddress.value = value)

function clearError(field: keyof PassportFormErrors) {
  if (errors.value[field]) errors.value = { ...errors.value, [field]: undefined }
}

watch(reference, () => clearError('reference_id'))
watch(company, () => clearError('company_id'))
watch(receivedDate, () => clearError('passport_received_date'))
watch(country, () => clearError('country_code'))
watch(dateOfBirth, () => clearError('date_of_birth'))
watch(expiryDate, () => clearError('passport_expiry_date'))

/* ---------- Comboboxes and quick add ---------- */

// One reference list: people and agencies are searched together.
const fetchReferences = (q: string) => searchReferences({ q })
// "Person" / "Agency", plus the phone when the search result has one.
const referenceSubtitle = (item: ReferenceSummary) =>
  [item.type_label, (item as Partial<Reference>).phone].filter(Boolean).join(' · ')
const fetchCompanies = (q: string) => searchCompanies(q)
const companySubtitle = (item: CompanySummary) => item.country?.name

const referenceModalOpen = ref(false)
const companyModalOpen = ref(false)
const quickAddName = ref('')

function openReferenceModal(query: string) {
  quickAddName.value = query
  referenceModalOpen.value = true
}

function openCompanyModal(query: string) {
  quickAddName.value = query
  companyModalOpen.value = true
}

const saveReference = (values: QuickAddValues) =>
  createReference({
    type: values.type ?? 'person',
    name: values.name,
    phone: values.phone,
    rl_number: values.rl_number,
  })

const saveCompany = (values: QuickAddValues) =>
  createCompany({
    name: values.name,
    quota: values.quota ?? undefined,
    country_code: values.country_code ?? '',
  })

const defaultCompanyCountryCode = computed(
  () => countries.defaults?.default_company_country_code ?? null,
)

function onReferenceAdded(item: Reference) {
  reference.value = item
  toast.success(`${item.type_label} “${item.name}” added.`)
}

function onCompanyAdded(item: Company) {
  company.value = item
  toast.success(`Company “${item.name}” (${item.country.name}) added.`)
}

/* ---------- Saving ---------- */

function formValues(): PassportFormValues {
  return {
    passport_name: passportName.value,
    passport_number: passportNumber.value,
    country_code: country.value?.code ?? null,
    date_of_birth: dateOfBirth.value,
    reference_id: reference.value?.id ?? null,
    company_id: company.value?.id ?? null,
    passport_received_date: receivedDate.value,
    passport_expiry_date: expiryDate.value,
    father_name: fatherName.value,
    mother_name: motherName.value,
    permanent_address: permanentAddress.value,
  }
}

/** The form's field order (also the order errors are focused in). */
const FIELD_ORDER: (keyof PassportFormErrors)[] = [
  'passport_name',
  'passport_number',
  'passport_expiry_date',
  'date_of_birth',
  'father_name',
  'mother_name',
  'permanent_address',
  'reference_id',
  'passport_received_date',
  'country_code',
  'company_id',
]

async function focusFirstError() {
  await nextTick()
  const first = FIELD_ORDER.find((field) => errors.value[field])
  const targets: Record<keyof PassportFormErrors, (() => void) | undefined> = {
    passport_name: () => nameInput.value?.focus(),
    passport_number: () => numberInput.value?.focus(),
    country_code: () => countrySelect.value?.focus(),
    date_of_birth: () => birthInput.value?.focus(),
    passport_expiry_date: () => expiryInput.value?.focus(),
    father_name: () => fatherInput.value?.focus(),
    mother_name: () => motherInput.value?.focus(),
    permanent_address: () => addressInput.value?.focus(),
    reference_id: () => referenceSelect.value?.focus(),
    company_id: () => companySelect.value?.focus(),
    passport_received_date: () => dateInput.value?.focus(),
  }
  // The scan is the first field.
  if (scanError.value) scanInput.value?.focus()
  else if (first) targets[first]?.()
}

/** Puts a 422 response's messages under their fields; anything else goes to the banner. */
function applyServerErrors(error: unknown) {
  const server = fieldErrors(error)
  const mapped: PassportFormErrors = {}
  const other: string[] = []
  for (const [field, message] of Object.entries(server)) {
    if (field === 'scan') scanError.value = firstFieldError(error, 'scan') ?? message
    else if ((FIELD_ORDER as string[]).includes(field))
      mapped[field as keyof PassportFormErrors] = message
    else other.push(message)
  }
  errors.value = mapped
  if (other.length > 0) banner.value = other.join(' ')
  else if (Object.keys(mapped).length === 0 && !server.scan) banner.value = errorMessage(error)
}

type SaveAction = 'save' | 'another'

async function onSubmit(event: SubmitEvent) {
  const submitter = event.submitter as HTMLButtonElement | null
  const action: SaveAction = submitter?.dataset.action === 'another' ? 'another' : 'save'
  await save(action)
}

async function save(action: SaveAction) {
  if (isSaving.value || !canSave.value) return
  banner.value = null

  const values = formValues()
  errors.value = validatePassportForm(values, today, dateLimits.value)
  scanError.value =
    scanRequired.value && !scanFile.value ? 'Please upload the passport scan copy.' : undefined
  if (Object.values(errors.value).some(Boolean) || scanError.value) {
    focusFirstError()
    return
  }

  const payload: PassportPayload = {
    passport_name: normalizePassportName(values.passport_name),
    passport_number: normalizePassportNumber(values.passport_number),
    country_code: values.country_code,
    date_of_birth: toApiDate(values.date_of_birth),
    reference_id: values.reference_id,
    company_id: values.company_id as number,
    passport_received_date: toApiDate(values.passport_received_date),
    passport_expiry_date: toApiDate(values.passport_expiry_date),
    father_name: normalizePassportName(values.father_name ?? '') || null,
    mother_name: normalizePassportName(values.mother_name ?? '') || null,
    permanent_address: normalizePassportName(values.permanent_address ?? '') || null,
    ...(canChooseAgent.value && agent.value ? { recruitment_agent_id: agent.value.id } : {}),
  }

  isSaving.value = true
  const file = scanFile.value
  uploadProgress.value = file ? 0 : null
  const onProgress = (percent: number) => (uploadProgress.value = percent)
  try {
    if (entryId.value !== null) {
      // With a file: multipart POST + _method=PATCH; without: JSON PATCH (no scan field).
      const saved = await updatePassport(entryId.value, payload, file, onProgress)
      toast.success(`Passport ${saved.passport_number} updated.`)
      workflow.refresh()
      router.push(backTarget.value)
    } else {
      const saved = await createPassport(payload, file!, onProgress)
      toast.success(`Passport ${saved.passport_number} saved.`)
      workflow.refresh()
      if (action === 'save') {
        router.push({ name: 'passports' })
      } else {
        // Keep the received date and reference type for the next passport of the batch.
        clearForm()
        focusScan()
        applyPassportCountryDefault()
      }
    }
  } catch (error) {
    const status = errorStatus(error)
    if (status === 422) {
      applyServerErrors(error)
      focusFirstError()
    } else if (status === 413) {
      // The web server refused the body (the scan) before the API saw it.
      scanError.value = SCAN_TOO_LARGE_FOR_SERVER
      focusFirstError()
    } else if (status === 403) {
      banner.value = isEdit.value
        ? 'You can only edit entries you created.'
        : errorMessage(error, 'You are not allowed to add passport entries.')
    } else if (status !== 401) {
      // 401 is handled globally (redirect to login).
      banner.value = errorMessage(error, 'Could not save the passport entry. Please try again.')
    }
  } finally {
    isSaving.value = false
    uploadProgress.value = null
  }
}

const inputClass =
  'mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-slate-900 shadow-[inset_0_1px_2px_rgb(0_0_0/0.06)] focus:border-primary-600 disabled:bg-slate-100'
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <RouterLink
      :to="backTarget"
      class="inline-flex items-center gap-1 rounded-sm text-sm font-semibold text-primary-700 hover:underline"
      data-back
    >
      <span aria-hidden="true">←</span> {{ backLabel }}
    </RouterLink>
    <h1 class="mt-2 text-2xl font-bold text-primary-900 sm:text-3xl">
      {{ isEdit ? 'Edit passport' : 'Add passport' }}
    </h1>

    <section class="glass-card mt-6 p-5 sm:p-8">
      <p v-if="isLoading" class="text-muted" role="status">Loading the passport entry…</p>

      <div v-else-if="loadError" role="alert" class="space-y-4">
        <p class="text-red-700">{{ loadError }}</p>
        <RouterLink :to="{ name: 'passports' }" class="btn btn-primary text-sm">
          Back to the list
        </RouterLink>
      </div>

      <template v-else>
        <p
          v-if="isEdit && !canSave"
          role="status"
          class="mb-6 rounded-lg border border-accent-300 bg-accent-50 px-3 py-2.5 text-sm text-accent-800"
        >
          {{
            entry?.medical_slip_date || entry?.medical_slip?.date
              ? 'This passport is in Medical (or later): only the Operations Head can edit it now.'
              : 'You can only edit entries you created.'
          }}
        </p>
        <p
          v-if="banner"
          role="alert"
          class="mb-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
        >
          {{ banner }}
        </p>

        <form class="space-y-6" novalidate @submit.prevent="onSubmit">
          <!--
            One grid in reading order: the DOM order (and so the Tab order) is the visual
            order. One column on phones, two on wider screens; Reference and Company span both.
          -->
          <div class="grid gap-6 sm:grid-cols-2" data-fields>
            <!-- 0. Passport scan copy: first, it fills the fields below -->
            <div class="sm:col-span-2">
              <ScanFileInput
                ref="scanInput"
                v-model="scanFile"
                :required="scanRequired"
                :current-name="
                  isEdit && entry?.has_scan ? (entry.scan_original_name ?? 'scan') : null
                "
                :error="scanError"
                :progress="uploadProgress"
                :disabled="isSaving"
                :check="checkScan"
                :preview="scanPreview"
                checking-label="Reading the scan… this takes a few seconds."
                :hint="`JPG, PNG or PDF, up to 5 MB. ${SCAN_FORMAT_HELP} Blurry or unclear scans are refused.`"
                @clear-error="scanError = undefined"
              />
              <div
                v-if="scanFilled.length > 0"
                class="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
                role="status"
                data-scan-filled
              >
                <p>
                  Filled from the scan: {{ labelsOf(scanFilled) }}. Check each one against the part
                  of the scan shown under it.
                </p>
                <p v-if="scanUnsure.length > 0" class="mt-1 font-semibold text-amber-800">
                  Could not be verified, check carefully: {{ labelsOf(scanUnsure) }}.
                </p>
                <p v-if="scanMissing.length > 0" class="mt-1 text-slate-700">
                  Not found in the scan, type them: {{ labelsOf(scanMissing) }}.
                </p>
              </div>
              <p
                v-else-if="scanUnread"
                class="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
                role="status"
                data-scan-unread
              >
                The scan could not be read automatically. Please type the details.
              </p>
            </div>
            <!-- 1. Passport name -->
            <div data-field="passport_name">
              <label :for="nameId" class="block text-sm font-medium text-slate-700">
                Passport name<span class="text-red-700" aria-hidden="true"> *</span>
              </label>
              <input
                :id="nameId"
                ref="nameInput"
                type="text"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                required
                :maxlength="PASSPORT_NAME_MAX"
                :value="passportName"
                :class="[
                  inputClass,
                  errors.passport_name
                    ? 'border-red-500'
                    : isUnsure('passport_name')
                      ? 'border-amber-500'
                      : 'border-slate-300',
                ]"
                :aria-invalid="errors.passport_name ? 'true' : undefined"
                :aria-describedby="errors.passport_name ? `${nameId}-error` : undefined"
                @input="
                  onNormalizedInput(
                    $event,
                    normalizePassportNameInput,
                    setPassportName,
                    'passport_name',
                  )
                "
              />
              <p
                v-if="errors.passport_name"
                :id="`${nameId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.passport_name }}
              </p>
              <ScanCrop
                v-if="scanCropOf('passport_name')"
                :src="scanCropOf('passport_name')!"
                :label="SCAN_FIELD_LABELS.passport_name"
                big
              />
            </div>
            <!-- 2. Passport number -->
            <div data-field="passport_number">
              <label :for="numberId" class="block text-sm font-medium text-slate-700">
                Passport number<span class="text-red-700" aria-hidden="true"> *</span>
              </label>
              <input
                :id="numberId"
                ref="numberInput"
                type="text"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                required
                maxlength="30"
                :value="passportNumber"
                :class="[
                  inputClass,
                  'font-mono tracking-wider',
                  errors.passport_number
                    ? 'border-red-500'
                    : isUnsure('passport_number')
                      ? 'border-amber-500'
                      : 'border-slate-300',
                ]"
                :aria-invalid="errors.passport_number ? 'true' : undefined"
                :aria-describedby="`${numberId}-hint${errors.passport_number ? ` ${numberId}-error` : ''}`"
                @input="
                  onNormalizedInput(
                    $event,
                    normalizePassportNumber,
                    setPassportNumber,
                    'passport_number',
                  )
                "
              />
              <p :id="`${numberId}-hint`" class="mt-1 text-xs text-muted">
                6 to 20 letters and digits, no spaces.
              </p>
              <p
                v-if="errors.passport_number"
                :id="`${numberId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.passport_number }}
              </p>
              <ScanCrop
                v-if="scanCropOf('passport_number')"
                :src="scanCropOf('passport_number')!"
                :label="SCAN_FIELD_LABELS.passport_number"
              />
            </div>
            <!-- 3. Passport expiry date -->
            <div data-field="passport_expiry_date">
              <label :for="expiryId" class="block text-sm font-medium text-slate-700">
                Passport expiry date<span class="text-red-700" aria-hidden="true"> *</span>
              </label>
              <input
                :id="expiryId"
                ref="expiryInput"
                v-model="expiryDate"
                type="date"
                required
                :min="minExpiryDate"
                :class="[
                  inputClass,
                  errors.passport_expiry_date
                    ? 'border-red-500'
                    : isUnsure('passport_expiry_date')
                      ? 'border-amber-500'
                      : 'border-slate-300',
                ]"
                :aria-invalid="errors.passport_expiry_date ? 'true' : undefined"
                :aria-describedby="`${expiryId}-hint${errors.passport_expiry_date ? ` ${expiryId}-error` : ''}`"
              />
              <p :id="`${expiryId}-hint`" class="mt-1 text-xs text-muted">
                {{ toDisplayDate(expiryDate) || 'DD-MM-YYYY' }} · valid
                {{ dateLimits.minValidityMonths }}+ months after the received date
              </p>
              <p
                v-if="errors.passport_expiry_date"
                :id="`${expiryId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.passport_expiry_date }}
              </p>
              <ScanCrop
                v-if="scanCropOf('passport_expiry_date')"
                :src="scanCropOf('passport_expiry_date')!"
                :label="SCAN_FIELD_LABELS.passport_expiry_date"
              />
            </div>
            <!-- 4. Date of birth -->
            <div data-field="date_of_birth">
              <label :for="birthId" class="block text-sm font-medium text-slate-700">
                Date of birth<span class="text-red-700" aria-hidden="true"> *</span>
              </label>
              <input
                :id="birthId"
                ref="birthInput"
                v-model="dateOfBirth"
                type="date"
                required
                :max="maxDateOfBirth"
                :class="[
                  inputClass,
                  errors.date_of_birth
                    ? 'border-red-500'
                    : isUnsure('date_of_birth')
                      ? 'border-amber-500'
                      : 'border-slate-300',
                ]"
                :aria-invalid="errors.date_of_birth ? 'true' : undefined"
                :aria-describedby="`${birthId}-hint${errors.date_of_birth ? ` ${birthId}-error` : ''}`"
              />
              <p :id="`${birthId}-hint`" class="mt-1 text-xs text-muted">
                {{ toDisplayDate(dateOfBirth) || 'DD-MM-YYYY' }} · must be at least 18 years old
              </p>
              <p
                v-if="errors.date_of_birth"
                :id="`${birthId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.date_of_birth }}
              </p>
              <ScanCrop
                v-if="scanCropOf('date_of_birth')"
                :src="scanCropOf('date_of_birth')!"
                :label="SCAN_FIELD_LABELS.date_of_birth"
              />
            </div>
            <!-- 4a. Father's name (personal data page) -->
            <div data-field="father_name">
              <label :for="fatherId" class="block text-sm font-medium text-slate-700">
                Father's name<span class="font-normal text-muted"> (optional)</span>
              </label>
              <input
                :id="fatherId"
                ref="fatherInput"
                type="text"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                :maxlength="PARENT_NAME_MAX"
                :value="fatherName"
                :class="[inputClass, errors.father_name ? 'border-red-500' : 'border-slate-300']"
                :aria-invalid="errors.father_name ? 'true' : undefined"
                :aria-describedby="errors.father_name ? `${fatherId}-error` : undefined"
                @input="
                  onNormalizedInput(
                    $event,
                    normalizePassportNameInput,
                    setFatherName,
                    'father_name',
                  )
                "
              />
              <p
                v-if="errors.father_name"
                :id="`${fatherId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.father_name }}
              </p>
              <ScanCrop
                v-if="scanCropOf('father_name')"
                :src="scanCropOf('father_name')!"
                :label="SCAN_FIELD_LABELS.father_name"
                big
              />
            </div>
            <!-- 4b. Mother's name -->
            <div data-field="mother_name">
              <label :for="motherId" class="block text-sm font-medium text-slate-700">
                Mother's name<span class="font-normal text-muted"> (optional)</span>
              </label>
              <input
                :id="motherId"
                ref="motherInput"
                type="text"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                :maxlength="PARENT_NAME_MAX"
                :value="motherName"
                :class="[inputClass, errors.mother_name ? 'border-red-500' : 'border-slate-300']"
                :aria-invalid="errors.mother_name ? 'true' : undefined"
                :aria-describedby="errors.mother_name ? `${motherId}-error` : undefined"
                @input="
                  onNormalizedInput(
                    $event,
                    normalizePassportNameInput,
                    setMotherName,
                    'mother_name',
                  )
                "
              />
              <p
                v-if="errors.mother_name"
                :id="`${motherId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.mother_name }}
              </p>
              <ScanCrop
                v-if="scanCropOf('mother_name')"
                :src="scanCropOf('mother_name')!"
                :label="SCAN_FIELD_LABELS.mother_name"
                big
              />
            </div>
            <!-- 4c. Permanent address: full width -->
            <div class="sm:col-span-2" data-field="permanent_address">
              <label :for="addressId" class="block text-sm font-medium text-slate-700">
                Permanent address<span class="font-normal text-muted"> (optional)</span>
              </label>
              <input
                :id="addressId"
                ref="addressInput"
                type="text"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                :maxlength="PERMANENT_ADDRESS_MAX"
                :value="permanentAddress"
                :class="[
                  inputClass,
                  errors.permanent_address ? 'border-red-500' : 'border-slate-300',
                ]"
                :aria-invalid="errors.permanent_address ? 'true' : undefined"
                :aria-describedby="errors.permanent_address ? `${addressId}-error` : undefined"
                @input="
                  onNormalizedInput(
                    $event,
                    normalizePassportNameInput,
                    setPermanentAddress,
                    'permanent_address',
                  )
                "
              />
              <p
                v-if="errors.permanent_address"
                :id="`${addressId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.permanent_address }}
              </p>
              <ScanCrop
                v-if="scanCropOf('permanent_address')"
                :src="scanCropOf('permanent_address')!"
                :label="SCAN_FIELD_LABELS.permanent_address"
                tall
              />
            </div>
            <!-- 5. Reference (required): one search for every reference; full width -->
            <div class="sm:col-span-2" data-field="reference">
              <SearchSelect
                ref="referenceSelect"
                v-model="reference"
                :fetch="fetchReferences"
                :subtitle-of="referenceSubtitle"
                label="Reference"
                placeholder="Search reference…"
                add-label="Add new reference"
                :error="errors.reference_id"
                required
                @add="openReferenceModal"
              />
            </div>
            <!-- 5b. Recruitment agent (adding, data entry): waits for the Operations Head -->
            <div v-if="canChooseAgent" class="sm:col-span-2" data-field="recruitment_agent">
              <SearchSelect
                v-model="agent"
                :fetch="searchAgents"
                :subtitle-of="agentSubtitle"
                label="Recruitment Agent"
                placeholder="Search agent (Own or a partner)…"
              />
              <p class="mt-1 text-sm text-muted">
                The Operations Head approves it. The passport can't move to the next step without an
                approved agent.
              </p>
            </div>
            <!-- 6. Passport received date -->
            <div data-field="passport_received_date">
              <label :for="dateId" class="block text-sm font-medium text-slate-700">
                Passport received date<span class="text-red-700" aria-hidden="true"> *</span>
              </label>
              <input
                :id="dateId"
                ref="dateInput"
                v-model="receivedDate"
                type="date"
                required
                :max="today"
                :class="[
                  inputClass,
                  errors.passport_received_date ? 'border-red-500' : 'border-slate-300',
                ]"
                :aria-invalid="errors.passport_received_date ? 'true' : undefined"
                :aria-describedby="`${dateId}-hint${errors.passport_received_date ? ` ${dateId}-error` : ''}`"
              />
              <p :id="`${dateId}-hint`" class="mt-1 text-xs text-muted">
                {{ toDisplayDate(receivedDate) || 'DD-MM-YYYY' }} · cannot be in the future
              </p>
              <p
                v-if="errors.passport_received_date"
                :id="`${dateId}-error`"
                class="mt-1 text-sm text-red-700"
              >
                {{ errors.passport_received_date }}
              </p>
            </div>
            <!-- 7. Country (the passport's): preselected from the settings, else Malaysia -->
            <CountrySelect
              ref="countrySelect"
              :model-value="country"
              label="Country"
              :placeholder="isCountryLoading ? 'Loading countries…' : undefined"
              :disabled="isCountryLoading"
              :keep="savedCountry ?? country"
              :error="errors.country_code"
              required
              data-field="country"
              :aria-busy="isCountryLoading ? 'true' : undefined"
              @update:model-value="onCountryPicked"
            />
            <!-- 8. Company: full width -->
            <SearchSelect
              ref="companySelect"
              class="sm:col-span-2"
              data-field="company"
              v-model="company"
              :fetch="fetchCompanies"
              :subtitle-of="companySubtitle"
              label="Company name"
              placeholder="Search company…"
              add-label="Add new company"
              :error="errors.company_id"
              required
              @add="openCompanyModal"
            />
          </div>

          <div class="flex flex-col gap-3 border-t border-stroke pt-6 sm:flex-row sm:justify-end">
            <!-- The first submit button is the one Enter triggers. -->
            <template v-if="!isEdit">
              <button
                type="submit"
                data-action="another"
                class="btn btn-accent"
                :disabled="isSaving"
              >
                {{ isSaving ? 'Saving…' : 'Save and add another' }}
              </button>
              <button type="submit" data-action="save" class="btn btn-white" :disabled="isSaving">
                Save
              </button>
            </template>
            <button
              v-else
              type="submit"
              data-action="save"
              class="btn btn-accent"
              :disabled="isSaving || !canSave"
            >
              {{ isSaving ? 'Saving…' : 'Save changes' }}
            </button>
          </div>
        </form>
      </template>
    </section>

    <!-- Outside the form: a dialog has its own form, and forms cannot be nested. -->
    <QuickAddModal
      v-model:open="referenceModalOpen"
      title="Add new reference"
      name-label="Reference name"
      :initial-name="quickAddName"
      :save="saveReference"
      with-phone
      with-reference-type
      @saved="onReferenceAdded"
    />
    <QuickAddModal
      v-model:open="companyModalOpen"
      title="Add new company"
      name-label="Company name"
      :initial-name="quickAddName"
      :save="saveCompany"
      with-quota
      with-country
      :default-country-code="defaultCompanyCountryCode"
      @saved="onCompanyAdded"
    />
  </div>
</template>
