<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import { createExpenseType, updateExpenseType } from '@/api/expenseTypes'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'
import type { ExpenseType } from '@/types/expenseTypes'

/** Add an expense type, or rename one (the accounts head). Renaming changes it on old entries too. */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ type: ExpenseType | null }>()
const emit = defineEmits<{ saved: [type: ExpenseType, created: boolean] }>()

const id = useId()
const label = ref('')
const error = ref<string | null>(null)
const banner = ref<string | null>(null)
const isSaving = ref(false)

const title = computed(() => (props.type ? 'Rename expense type' : 'New expense type'))

watch(open, (isOpen) => {
  if (!isOpen) return
  label.value = props.type?.label ?? ''
  error.value = null
  banner.value = null
})

async function save() {
  if (isSaving.value) return
  banner.value = null
  const name = label.value.trim().replace(/\s+/g, ' ')
  error.value = name ? null : 'Enter the expense type name.'
  if (error.value) return

  isSaving.value = true
  try {
    const saved = props.type
      ? await updateExpenseType(props.type.id, { label: name })
      : await createExpenseType({ label: name })
    emit('saved', saved, !props.type)
    open.value = false
  } catch (e) {
    const status = errorStatus(e)
    if (status === 422) {
      error.value = fieldErrors(e).label ?? null
      if (!error.value) banner.value = errorMessage(e)
    } else if (status === 403) {
      banner.value = 'Only the accounts head keeps the expense types.'
    } else if (status !== 401) {
      banner.value = errorMessage(e, 'Could not save the expense type. Please try again.')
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
    <p
      v-if="banner"
      role="alert"
      class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
    >
      {{ banner }}
    </p>
    <form class="space-y-4" novalidate @submit.prevent="save">
      <div data-field="label">
        <label :for="`${id}-label`" class="block text-sm font-medium text-slate-700">
          Name<span class="text-red-700" aria-hidden="true"> *</span>
        </label>
        <input
          :id="`${id}-label`"
          v-model="label"
          type="text"
          maxlength="100"
          autocomplete="off"
          :class="[inputClass, error ? 'border-red-500' : 'border-slate-300']"
          :aria-invalid="error ? 'true' : undefined"
        />
        <p v-if="error" class="mt-1 text-sm text-red-700">{{ error }}</p>
        <p v-else-if="type" class="mt-1 text-xs text-muted">
          Old entries with this type show the new name too.
        </p>
      </div>
      <div class="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
          :disabled="isSaving"
          @click="open = false"
        >
          Cancel
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSaving" data-action="save">
          {{ isSaving ? 'Saving…' : type ? 'Save changes' : 'Add type' }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>
