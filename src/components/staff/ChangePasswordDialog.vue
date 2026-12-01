<script setup lang="ts">
import { ref, watch } from 'vue'
import BaseDialog from '@/components/staff/BaseDialog.vue'
import TextField from '@/components/staff/TextField.vue'
import { changeOwnPassword } from '@/lib/users'
import { errorMessage, errorStatus, fieldErrors } from '@/lib/errors'

/**
 * The signed-in user changes their own password: the current one, then the new one twice.
 * Data entry, the operations head, the accounts head, accounts and admin (the super admin's
 * password is reset with the existing feature). Other sessions are signed out.
 */
const MIN_LENGTH = 8

const open = defineModel<boolean>('open', { required: true })

const current = ref('')
const password = ref('')
const confirmation = ref('')
const errors = ref<Record<string, string>>({})
const formError = ref<string | null>(null)
const isSaving = ref(false)
const isDone = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  current.value = ''
  password.value = ''
  confirmation.value = ''
  errors.value = {}
  formError.value = null
  isDone.value = false
})

async function onSubmit() {
  formError.value = null
  const e: Record<string, string> = {}
  if (!current.value) e.current_password = 'Enter your current password.'
  if (password.value.length < MIN_LENGTH)
    e.password = `The new password must be at least ${MIN_LENGTH} characters.`
  else if (password.value === current.value)
    e.password = 'The new password must be different from the current one.'
  if (!e.password && confirmation.value !== password.value)
    e.password_confirmation = 'The new passwords do not match.'
  errors.value = e
  if (Object.keys(e).length) return

  isSaving.value = true
  try {
    await changeOwnPassword({
      current_password: current.value,
      password: password.value,
      password_confirmation: confirmation.value,
    })
    current.value = ''
    password.value = ''
    confirmation.value = ''
    isDone.value = true
  } catch (error) {
    const fields = fieldErrors(error)
    if (Object.keys(fields).length) errors.value = fields
    else
      formError.value =
        errorStatus(error) === 403
          ? errorMessage(error, 'You cannot change your password here.')
          : errorMessage(error, 'Could not change the password. Please try again.')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <BaseDialog v-model:open="open" title="Change password" :busy="isSaving">
    <div v-if="isDone" class="space-y-4" data-password-changed>
      <p
        role="status"
        class="rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-sm text-green-800"
      >
        Your password has been changed. Use the new password next time you log in. You stay signed
        in here; your other devices have been signed out.
      </p>
      <div class="flex justify-end">
        <button type="button" class="btn btn-primary" @click="open = false">Done</button>
      </div>
    </div>

    <template v-else>
      <p
        v-if="formError"
        role="alert"
        class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800"
      >
        {{ formError }}
      </p>
      <form class="space-y-4" novalidate data-change-password @submit.prevent="onSubmit">
        <TextField
          v-model="current"
          label="Current password"
          type="password"
          autocomplete="current-password"
          required
          :error="errors.current_password"
        />
        <TextField
          v-model="password"
          label="New password"
          type="password"
          autocomplete="new-password"
          required
          :hint="`At least ${MIN_LENGTH} characters.`"
          :error="errors.password"
        />
        <TextField
          v-model="confirmation"
          label="Confirm new password"
          type="password"
          autocomplete="new-password"
          required
          :error="errors.password_confirmation"
        />
        <div class="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            class="rounded-full px-5 py-2.5 font-semibold text-primary-800 hover:bg-primary-50"
            :disabled="isSaving"
            @click="open = false"
          >
            Cancel
          </button>
          <button type="submit" class="btn btn-accent" :disabled="isSaving" data-action="save">
            {{ isSaving ? 'Saving…' : 'Change password' }}
          </button>
        </div>
      </form>
    </template>
  </BaseDialog>
</template>
