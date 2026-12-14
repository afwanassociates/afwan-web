<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import { RouterLink } from 'vue-router'
import BankAccountFormDialog from '@/components/bankAccounts/BankAccountFormDialog.vue'
import { listBankAccounts, listOutsideBanks, updateBankAccount } from '@/api/bankAccounts'
import { formatMoney } from '@/lib/accounts'
import { toDisplayDate } from '@/lib/dates'
import { useToast } from '@/composables/useToast'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { CompanyBankAccount, OutsideBankAccount } from '@/types/bankAccounts'

/**
 * Bank Accounts (the accounts head, user 2026-12-14): our company's bank accounts. A bank
 * payment picks the one the money left from, a bank receipt the one it came into. Add, edit,
 * (de)activate; never deleted.
 */
const toast = useToast()

const accounts = shallowRef<CompanyBankAccount[] | null>(null)
const isLoading = ref(false)
const loadError = ref<string | null>(null)

async function load() {
  isLoading.value = true
  loadError.value = null
  try {
    accounts.value = await listBankAccounts()
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(error, 'Could not load the bank accounts. Please try again.')
  } finally {
    isLoading.value = false
  }
}
load()

/* ---------- Other banks: outside accounts we dealt with (user, 2026-12-14), read-only ---------- */

const outside = shallowRef<OutsideBankAccount[] | null>(null)
const outsideError = ref<string | null>(null)

async function loadOutside() {
  outsideError.value = null
  try {
    outside.value = await listOutsideBanks()
  } catch (error) {
    if (errorStatus(error) !== 401)
      outsideError.value = errorMessage(error, 'Could not load the other banks. Please try again.')
  }
}
loadOutside()

const outsideSearch = ref('')
const outsideShown = computed(() => {
  const q = outsideSearch.value.trim().toLowerCase()
  if (!outside.value || !q) return outside.value ?? []
  return outside.value.filter((b) =>
    [b.account_number, b.bank_name ?? '', b.branch ?? '', b.account_name ?? '', ...b.names].some(
      (v) => v.toLowerCase().includes(q),
    ),
  )
})
const money = (value: number) => (value ? `৳ ${formatMoney(value)}` : '—')

const activeCount = computed(() => (accounts.value ?? []).filter((a) => a.is_active).length)

const formOpen = ref(false)
const editing = ref<CompanyBankAccount | null>(null)

async function openForm(account: CompanyBankAccount | null) {
  editing.value = account
  await nextTick()
  formOpen.value = true
}

function onSaved(account: CompanyBankAccount, created: boolean) {
  toast.success(created ? `Bank account ${account.account_number} added.` : 'Bank account saved.')
  load()
}

const busyId = ref<number | null>(null)
async function setActive(account: CompanyBankAccount, active: boolean) {
  busyId.value = account.id
  try {
    await updateBankAccount(account.id, { is_active: active })
    toast.success(
      active
        ? `Bank account ${account.account_number} activated.`
        : `Bank account ${account.account_number} deactivated.`,
    )
    load()
  } catch (error) {
    toast.error(errorMessage(error, 'Could not change the bank account. Please try again.'))
  } finally {
    busyId.value = null
  }
}

const actionClass =
  'rounded-md px-2 py-1.5 text-sm font-semibold whitespace-nowrap hover:bg-primary-50 disabled:opacity-50'
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <section class="glass-card p-4 sm:p-6" aria-label="Bank accounts" :aria-busy="isLoading">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-primary-900 sm:text-3xl">Bank Accounts</h1>
          <p class="mt-1 text-sm text-muted">
            Our company's accounts for bank payments and receipts.
          </p>
        </div>
        <button type="button" class="btn btn-accent" data-create @click="openForm(null)">
          New bank account
        </button>
      </div>
      <div v-if="loadError" role="alert" class="space-y-4 py-10 text-center">
        <p class="text-red-700">{{ loadError }}</p>
        <button type="button" class="btn btn-primary text-sm" @click="load">Try again</button>
      </div>
      <p v-else-if="!accounts" class="py-8 text-center text-muted">Loading bank accounts…</p>
      <div v-else-if="accounts.length === 0" class="py-12 text-center" data-empty>
        <p class="font-semibold text-ink">No bank accounts yet.</p>
        <p class="mt-1 text-sm text-muted">Add one so bank payments and receipts can use it.</p>
        <button type="button" class="btn btn-accent mt-5 text-sm" @click="openForm(null)">
          New bank account
        </button>
      </div>
      <template v-else>
        <p class="mb-2 text-sm text-muted">{{ activeCount }} active of {{ accounts.length }}.</p>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Bank</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Branch</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Account name</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Account number</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Held by</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Status</th>
                <th scope="col" class="py-3 font-semibold"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr v-for="a in accounts" :key="a.id" class="align-top" :data-account="a.id">
                <th scope="row" class="py-3 pr-4 text-left font-semibold text-ink">
                  {{ a.bank_name }}
                  <span v-if="a.notes" class="block text-xs font-normal text-muted">{{
                    a.notes
                  }}</span>
                </th>
                <td class="py-3 pr-4">{{ a.branch }}</td>
                <td class="py-3 pr-4">{{ a.account_name }}</td>
                <td class="py-3 pr-4 font-mono">{{ a.account_number }}</td>
                <td class="py-3 pr-4" data-held-by>
                  <span v-if="a.held_by">{{ a.held_by }}</span>
                  <span v-else class="text-muted">Company</span>
                </td>
                <td class="py-3 pr-4">
                  <span
                    class="rounded-full px-2 py-0.5 text-xs font-semibold ring-1"
                    :class="
                      a.is_active
                        ? 'bg-green-50 text-green-800 ring-green-300'
                        : 'bg-slate-100 text-slate-700 ring-slate-300'
                    "
                  >
                    {{ a.is_active ? 'Active' : 'Inactive' }}
                  </span>
                </td>
                <td class="py-3">
                  <div class="flex flex-wrap justify-end gap-1">
                    <RouterLink
                      :to="{ name: 'accounts-bank-account-ledger', params: { id: a.id } }"
                      :class="[actionClass, 'text-primary-700']"
                      data-details
                    >
                      Details<span class="sr-only"> {{ a.account_number }}</span>
                    </RouterLink>
                    <button
                      type="button"
                      :class="[actionClass, 'text-primary-700']"
                      @click="openForm(a)"
                    >
                      Edit<span class="sr-only"> {{ a.account_number }}</span>
                    </button>
                    <button
                      type="button"
                      :class="[actionClass, a.is_active ? 'text-amber-800' : 'text-green-800']"
                      :disabled="busyId === a.id"
                      @click="setActive(a, !a.is_active)"
                    >
                      {{ a.is_active ? 'Deactivate' : 'Activate'
                      }}<span class="sr-only"> {{ a.account_number }}</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <section
      class="glass-card mt-8 p-4 sm:p-6"
      aria-labelledby="other-banks-heading"
      data-other-banks
    >
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="other-banks-heading" class="text-lg font-bold text-primary-900">Other banks</h2>
          <p class="mt-1 text-sm text-muted">
            Not our accounts: the banks money came from (a party's bank on a receipt) or was sent to
            (a payee's bank on a payment). Built from approved bank entries.
          </p>
        </div>
        <div class="w-full sm:w-72" role="search">
          <label for="other-banks-search" class="block text-sm font-medium text-slate-700"
            >Search</label
          >
          <input
            id="other-banks-search"
            v-model="outsideSearch"
            type="search"
            autocomplete="off"
            placeholder="Bank, account, name"
            class="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:border-primary-600"
          />
        </div>
      </div>

      <div class="mt-4 border-t border-stroke pt-2">
        <div v-if="outsideError" role="alert" class="space-y-4 py-8 text-center">
          <p class="text-red-700">{{ outsideError }}</p>
          <button type="button" class="btn btn-primary text-sm" @click="loadOutside">
            Try again
          </button>
        </div>
        <p v-else-if="!outside" class="py-8 text-center text-muted">Loading other banks…</p>
        <p v-else-if="outsideShown.length === 0" class="py-10 text-center text-muted" data-empty>
          {{
            outside.length
              ? 'No bank matches this search.'
              : 'No approved bank entries with another bank yet.'
          }}
        </p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-stroke text-xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" class="py-3 pr-4 font-semibold">Bank</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Account</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Party / payee</th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">Entries</th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">Received from</th>
                <th scope="col" class="py-3 pr-4 text-right font-semibold">Paid to</th>
                <th scope="col" class="py-3 pr-4 font-semibold">Last</th>
                <th scope="col" class="py-3 font-semibold"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stroke">
              <tr
                v-for="b in outsideShown"
                :key="b.account_number"
                class="align-top"
                :data-outside="b.account_number"
              >
                <th scope="row" class="py-3 pr-4 text-left font-semibold text-ink">
                  {{ b.bank_name || '—' }}
                  <span v-if="b.branch" class="block text-xs font-normal text-muted">{{
                    b.branch
                  }}</span>
                </th>
                <td class="py-3 pr-4">
                  {{ b.account_name || '—' }}
                  <span class="block font-mono text-xs text-muted">{{ b.account_number }}</span>
                </td>
                <td class="py-3 pr-4">{{ b.names.join(', ') || '—' }}</td>
                <td class="py-3 pr-4 text-right tabular-nums">{{ b.entries }}</td>
                <td class="py-3 pr-4 text-right text-green-800 tabular-nums">
                  {{ money(b.money_in) }}
                </td>
                <td class="py-3 pr-4 text-right text-red-800 tabular-nums">
                  {{ money(b.money_out) }}
                </td>
                <td class="py-3 pr-4 whitespace-nowrap tabular-nums">
                  {{ toDisplayDate(b.last_date) }}
                </td>
                <td class="py-3 text-right">
                  <RouterLink
                    :to="{
                      name: 'accounts-outside-bank-ledger',
                      params: { number: b.account_number },
                    }"
                    :class="[actionClass, 'text-primary-700']"
                    data-outside-details
                  >
                    Details<span class="sr-only"> {{ b.account_number }}</span>
                  </RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <BankAccountFormDialog v-model:open="formOpen" :account="editing" @saved="onSaved" />
  </div>
</template>
