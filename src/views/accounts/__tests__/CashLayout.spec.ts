import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashLayout from '../CashLayout.vue'
import { pageHeading } from '@/composables/usePageHeading'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'

vi.mock('@/api/accounts', () => ({
  fetchCashSettings: vi.fn(async () => ({
    opening_balance: 0,
    opening_date: null,
    today: '2026-12-03',
    opening_today: 3790750,
    total_received: 4588000,
    total_paid: 797250,
    paid_breakdown: {
      expenses: 429250,
      refunds: 40000,
      owner_loans: 180000,
      agent_payments: 148000,
    },
    total_expenses: 521250,
    cash_in_hand: 953000,
    bank_balance: 2519000,
    mobile_banking_balance: 318750,
  })),
}))

let wrapper: VueWrapper
beforeEach(() => setActivePinia(createPinia()))
afterEach(() => wrapper?.unmount())

async function mountLayout(role: 'accounts_head' | 'accounts') {
  useAuthStore().user = makeUser({ role })
  const page = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/accounts/cash',
        component: CashLayout,
        children: [
          { path: 'summary', name: 'accounts-cash-summary', component: page },
          { path: 'book', name: 'accounts-cash-book', component: page },
          { path: 'receipts', name: 'accounts-cash-receipts', component: page },
          { path: 'payments', name: 'accounts-cash-payments', component: page },
          { path: 'transfers', name: 'accounts-cash-transfers', component: page },
          { path: 'expenses', name: 'accounts-expenses', component: page },
        ],
      },
    ],
  })
  await router.push('/accounts/cash/book')
  wrapper = mount(
    { template: '<RouterView />' },
    { global: { plugins: [router] }, attachTo: document.body },
  )
  await flushPromises()
}

describe('Cash Management layout', () => {
  it('puts the title in the header bar', async () => {
    await mountLayout('accounts_head')
    expect(pageHeading.value?.title).toBe('Cash Management')
    expect(wrapper.get('h1').classes()).toContain('sr-only')
  })

  it('has the Summary tab first and no money bar on top any more (user, 2026-12-24)', async () => {
    for (const role of ['accounts_head', 'accounts'] as const) {
      await mountLayout(role)
      expect(wrapper.findAll('[data-cash-tab]').map((t) => t.text())).toEqual([
        'Summary',
        'Cash Book',
        'Cash Receive',
        'Cash Payment',
        'Deposit / Withdrawal',
        'Expenses',
      ])
      expect(wrapper.find('[data-cash-summary-bar]').exists()).toBe(false)
      expect(wrapper.find('[data-cash-header]').exists()).toBe(false)
      wrapper.unmount()
    }
  })
})
