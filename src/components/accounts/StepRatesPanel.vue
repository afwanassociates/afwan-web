<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import SlipChargeBox from '@/components/accounts/SlipChargeBox.vue'
import StepRateDialog from '@/components/accounts/StepRateDialog.vue'
import { fetchStepRates } from '@/api/accounts'
import { formatMoney } from '@/lib/accounts'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { StepRate } from '@/types/accounts'

/**
 * Party Rates › Passport step payment (user, 2026-12-10): each reference's step payment, apart
 * from its price, for all its companies or for one company (user, 2026-12-15; used instead for
 * that company). A step done adds its amount to what the
 * reference owes now (Fit, Calling, Visa); Flight is the rest of each passport's price. A
 * reference not listed owes the whole price once fit. Add, change or remove one (the accounts
 * head; the page is theirs).
 */
/** How many there are, for the tab's count. */
const emit = defineEmits<{ count: [n: number] }>()

const list = shallowRef<StepRate[] | null>(null)
const loadError = ref<string | null>(null)

async function load() {
  loadError.value = null
  try {
    list.value = await fetchStepRates()
    emit('count', list.value.length)
  } catch (error) {
    if (errorStatus(error) !== 401)
      loadError.value = errorMessage(
        error,
        'Could not load the passport step payments. Please try again.',
      )
  }
}
load()

const filter = ref('')
const rows = computed(() => {
  const q = filter.value.trim().toLowerCase()
  const all = list.value ?? []
  return q
    ? all.filter(
        (r) =>
          r.reference.name.toLowerCase().includes(q) ||
          (r.reference.code ?? '').toLowerCase().includes(q) ||
          (r.company?.name ?? '').toLowerCase().includes(q),
      )
    : all
})

/** Flight: the rest of its passports' prices after Fit, Calling and Visa. */
function flight(r: StepRate): { text: string; over: boolean } {
  if (r.price_low === null || r.price_high === null) return { text: 'Rest of price', over: false }
  const sum = r.steps.medical + r.steps.calling + r.steps.visa
  if (sum - r.price_low > 0.004) return { text: 'Over a price', over: true }
  return r.price_low === r.price_high
    ? { text: formatMoney(r.price_low - sum), over: false }
    : {
        text: `${formatMoney(r.price_low - sum)} – ${formatMoney(r.price_high - sum)}`,
        over: false,
      }
}

const dialogOpen = ref(false)
const target = ref<StepRate | null>(null)
function add() {
  target.value = null
  dialogOpen.value = true
}
function edit(r: StepRate) {
  target.value = r
  dialogOpen.value = true
}

const th = 'px-3 py-3 text-xs font-semibold tracking-wider whitespace-nowrap uppercase'
const td = 'px-3 py-3'
</script>

<template>
  <div data-step-rates>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-lg font-bold text-primary-900">Passport step payment</h2>
        <p class="text-sm text-muted">
          What a party pays per passport as each step is done: Fit, Calling, Visa; Flight is the
          rest of the price. A company's own amounts are used instead of the party's all-companies
          ones. Parties not listed pay the whole price once a passport is fit.
        </p>
      </div>
      <button
        type="button"
        class="btn btn-primary text-sm"
        :disabled="!list"
        data-add-step-rate
        @click="add"
      >
        <svg
          class="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add passport step payment
      </button>
    </div>

    <SlipChargeBox class="mt-4" />

    <p v-if="loadError" role="alert" class="mt-4 text-sm text-red-700">{{ loadError }}</p>
    <p v-else-if="!list" class="mt-4 animate-pulse text-sm text-muted">Loading…</p>
    <div
      v-else-if="!list.length"
      class="mt-6 rounded-lg border border-dashed border-slate-300 py-10 text-center"
      data-step-empty
    >
      <p class="font-semibold text-ink">No passport step payment yet</p>
      <p class="mt-1 text-sm text-muted">
        Every party pays the whole price once a passport is fit. Add a passport step payment for a
        party that pays as the steps are done.
      </p>
    </div>
    <template v-else>
      <div class="mt-4 w-full sm:w-72">
        <label for="step-rates-filter" class="sr-only">Find a party</label>
        <input
          id="step-rates-filter"
          v-model="filter"
          type="search"
          placeholder="Find a party or company…"
          class="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900"
        />
      </div>
      <div class="mt-4 overflow-x-auto">
        <table class="w-full text-left text-sm" data-step-rates-table>
          <caption class="sr-only">
            Each party's passport step payment.
          </caption>
          <thead class="border-b border-stroke text-muted">
            <tr>
              <th scope="col" :class="th">Reference / party</th>
              <th scope="col" :class="th">Company</th>
              <th scope="col" :class="[th, 'text-right']">Fit</th>
              <th scope="col" :class="[th, 'text-right']">Calling</th>
              <th scope="col" :class="[th, 'text-right']">Visa</th>
              <th scope="col" :class="[th, 'text-right']">Flight (rest)</th>
              <th scope="col" :class="[th, 'text-right']">Passports</th>
              <th scope="col" :class="th"><span class="sr-only">Edit</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stroke">
            <tr
              v-for="r in rows"
              :key="r.id"
              :data-step-rate="r.reference.id"
              :data-step-company="r.company?.id ?? 'all'"
            >
              <th scope="row" :class="[td, 'text-left font-semibold text-ink']">
                {{ r.reference.name }}
                <span v-if="r.reference.code" class="block text-xs font-normal text-muted">{{
                  r.reference.code
                }}</span>
              </th>
              <td :class="td" data-company>
                <span v-if="r.company">{{ r.company.name }}</span>
                <span v-else class="text-muted">All companies</span>
              </td>
              <td :class="[td, 'text-right tabular-nums']" data-step="medical">
                {{ formatMoney(r.steps.medical) }}
              </td>
              <td :class="[td, 'text-right tabular-nums']" data-step="calling">
                {{ formatMoney(r.steps.calling) }}
              </td>
              <td :class="[td, 'text-right tabular-nums']" data-step="visa">
                {{ formatMoney(r.steps.visa) }}
              </td>
              <td
                :class="[
                  td,
                  'text-right whitespace-nowrap tabular-nums',
                  flight(r).over ? 'font-semibold text-red-700' : '',
                ]"
                data-step="flight"
              >
                {{ flight(r).text }}
              </td>
              <td :class="[td, 'text-right tabular-nums']">{{ r.passports }}</td>
              <td :class="[td, 'text-right']">
                <button
                  type="button"
                  class="rounded-md px-2 py-1 text-sm font-semibold text-primary-700 hover:bg-primary-50"
                  data-edit-step-rate
                  @click="edit(r)"
                >
                  Edit
                </button>
              </td>
            </tr>
            <tr v-if="!rows.length">
              <td colspan="8" class="py-6 text-center text-muted">
                No passport step payment matches.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <StepRateDialog
      v-if="list"
      v-model:open="dialogOpen"
      :step-rates="list"
      :rate="target"
      @saved="load"
    />
  </div>
</template>
