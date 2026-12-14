<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import ExpenseTypeFormDialog from '@/components/expenseTypes/ExpenseTypeFormDialog.vue'
import { listExpenseTypes, updateExpenseType } from '@/api/expenseTypes'
import { useToast } from '@/composables/useToast'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { ExpenseType } from '@/types/expenseTypes'

/**
 * Expense Types (the accounts head, user 2026-12-14): what an expense payment or an owner loan
 * bill was spent on. Add, rename, (de)activate; never deleted, so old entries keep their type.
 */
const toast = useToast()

const types = shallowRef<ExpenseType[] | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)

async function load() {
  isLoading.value = true
  loadError.value = null
  try {
    types.value = await listExpenseTypes()
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the expense types. Please try again.')
  } finally {
    isLoading.value = false
  }
}
load()

const activeCount = computed(() => (types.value ?? []).filter((t) => t.is_active).length)

const formOpen = ref(false)
const editing = ref<ExpenseType | null>(null)

async function openForm(type: ExpenseType | null) {
  editing.value = type
  await nextTick()
  formOpen.value = true
}

function onSaved(type: ExpenseType, created: boolean) {
  toast.success(created ? `Expense type "${type.label}" added.` : 'Expense type saved.')
  load()
}

const busyId = ref<number | null>(null)
async function setActive(type: ExpenseType, active: boolean) {
  busyId.value = type.id
  try {
    await updateExpenseType(type.id, { is_active: active })
    toast.success(active ? `"${type.label}" activated.` : `"${type.label}" deactivated.`)
    load()
  } catch (error) {
    toast.error(errorMessage(error, 'Could not change the expense type. Please try again.'))
  } finally {
    busyId.value = null
  }
}

const actionClass =
  'rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap hover:bg-primary-50 disabled:opacity-50'
</script>

<template>
  <div class="mx-auto max-w-4xl">
    <section class="glass-card p-4 sm:p-6" aria-label="Expense types" :aria-busy="isLoading">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-primary-900 sm:text-3xl">Expense Types</h1>
          <p class="mt-1 text-sm text-muted">What expense payments and loan bills are spent on.</p>
        </div>
        <button type="button" class="btn btn-accent" data-create @click="openForm(null)">
          New expense type
        </button>
      </div>
      <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center">
        <p class="text-red-700">{{ loadError }}</p>
        <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
      </div>
      <p v-else-if="!types" class="py-8 text-center text-muted">Loading expense types…</p>
      <p v-else-if="types.length === 0" class="py-12 text-center font-semibold text-ink" data-empty>
        No expense types yet.
      </p>
      <template v-else>
        <p class="mb-2 text-sm text-muted">{{ activeCount }} active of {{ types.length }}.</p>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Name</th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">Entries</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Status</th>
                <th scope="col" class="py-3 font-semibold"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr v-for="t in types" :key="t.id" :data-type="t.key">
                <th scope="row" class="py-3 pr-4 text-left font-semibold text-ink">
                  {{ t.label }}
                </th>
                <td class="py-3 pr-4 text-right tabular-nums">{{ t.entries_count ?? 0 }}</td>
                <td class="py-3 pr-4">
                  <span
                    class="rounded-full px-2 py-0.5 text-xs font-semibold ring-1"
                    :class="
                      t.is_active
                        ? 'bg-green-50 text-green-800 ring-green-300'
                        : 'bg-slate-100 text-slate-700 ring-slate-300'
                    "
                  >
                    {{ t.is_active ? 'Active' : 'Inactive' }}
                  </span>
                </td>
                <td class="py-3">
                  <div class="flex flex-wrap justify-end gap-1">
                    <button
                      type="button"
                      :class="[actionClass, 'text-primary-700']"
                      @click="openForm(t)"
                    >
                      Rename<span class="sr-only"> {{ t.label }}</span>
                    </button>
                    <button
                      type="button"
                      :class="[actionClass, t.is_active ? 'text-amber-800' : 'text-green-800']"
                      :disabled="busyId === t.id"
                      @click="setActive(t, !t.is_active)"
                    >
                      {{ t.is_active ? 'Deactivate' : 'Activate'
                      }}<span class="sr-only"> {{ t.label }}</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <ExpenseTypeFormDialog v-model:open="formOpen" :type="editing" @saved="onSaved" />
  </div>
</template>
