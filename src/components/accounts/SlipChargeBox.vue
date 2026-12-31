<script setup lang="ts">
import { ref } from 'vue'
import { fetchSlipCharge, saveSlipCharge } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { errorMessage, errorStatus } from '@/lib/errors'

/**
 * Party Rates › the medical slip charge (user, 2026-12-31): one amount every party pays for
 * each medical slip issued, on top of the passport price. A change counts for slips issued
 * from now on; passports that already have a slip keep theirs.
 */
const amount = ref<number | null>(null)
const loadError = ref<string | null>(null)
fetchSlipCharge()
  .then((value) => (amount.value = value))
  .catch((error) => {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the MYGRAM slip charge.')
  })

const editing = ref(false)
const draft = ref<string | number>('')
const saving = ref(false)
const saveError = ref<string | null>(null)
const saved = ref(false)

function edit() {
  draft.value = amount.value !== null ? String(amount.value) : ''
  saveError.value = null
  saved.value = false
  editing.value = true
}

async function save() {
  const value = Number(draft.value)
  if (String(draft.value).trim() === '' || !Number.isFinite(value) || value < 0) {
    saveError.value = 'Enter an amount of 0 or more.'
    return
  }
  saving.value = true
  saveError.value = null
  try {
    amount.value = await saveSlipCharge(value)
    editing.value = false
    saved.value = true
  } catch (error) {
    saveError.value = errorMessage(error, 'Could not save the MYGRAM slip charge.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="rounded-lg border border-stroke bg-slate-50 px-4 py-3" data-slip-charge>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 class="font-semibold text-ink">MYGRAM slip charge</h3>
        <p class="text-sm text-muted">
          Every party pays this for each medical slip issued, on top of the passport price. It is
          still paid if the passport is unfit or returned.
        </p>
      </div>
      <div v-if="!editing" class="flex items-center gap-3">
        <p v-if="loadError" role="alert" class="text-sm text-red-700">{{ loadError }}</p>
        <p v-else-if="amount === null" class="animate-pulse text-sm text-muted">Loading…</p>
        <p v-else class="text-lg font-bold text-primary-900 tabular-nums" data-slip-amount>
          ৳ {{ formatMoney(amount) }} <span class="text-sm font-normal text-muted">per slip</span>
        </p>
        <button
          type="button"
          class="rounded-md px-2 py-1 text-sm font-semibold text-primary-700 hover:bg-primary-50"
          :disabled="amount === null"
          data-change-slip
          @click="edit"
        >
          Change
        </button>
      </div>
      <form v-else class="flex flex-wrap items-center gap-2" @submit.prevent="save">
        <label for="slip-charge-amount" class="text-sm font-semibold text-ink">Amount ৳</label>
        <input
          id="slip-charge-amount"
          v-model="draft"
          type="number"
          min="0"
          step="0.01"
          inputmode="decimal"
          class="w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
          data-slip-input
        />
        <button type="submit" class="btn btn-primary text-sm" :disabled="saving" data-save-slip>
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
        <button
          type="button"
          class="btn btn-white text-sm"
          :disabled="saving"
          @click="editing = false"
        >
          Cancel
        </button>
      </form>
    </div>
    <p v-if="editing" class="mt-2 text-xs text-muted">
      The new amount is for slips issued from now on. Slips already issued keep their amount.
    </p>
    <p v-if="saveError" role="alert" class="mt-2 text-sm text-red-700">{{ saveError }}</p>
    <p v-if="saved" role="status" class="mt-2 text-sm text-emerald-700" data-slip-saved>
      Saved. New slips are charged ৳ {{ formatMoney(amount ?? 0) }}.
    </p>
  </section>
</template>
