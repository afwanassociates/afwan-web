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

  it('folds the money cards into one bar that opens and closes them', async () => {
    await mountLayout('accounts_head')

    const bar = wrapper.get('[data-cash-summary-bar]')
    expect(bar.get('[data-bar="total"]').text()).toContain('৳ 37,90,750.00')
    expect(bar.get('[data-bar="cash"]').text()).toContain('৳ 9,53,000.00')
    const cards = wrapper.get('[data-cash-header]')
    expect(cards.isVisible()).toBe(false)
    expect(bar.attributes('aria-expanded')).toBe('false')

    await bar.trigger('click')
    expect(cards.isVisible()).toBe(true)
    expect(bar.attributes('aria-expanded')).toBe('true')

    await bar.trigger('click')
    expect(cards.isVisible()).toBe(false)
  })

  it('shows no money summary to accounts users', async () => {
    await mountLayout('accounts')
    expect(wrapper.find('[data-cash-summary-bar]').exists()).toBe(false)
    expect(wrapper.find('[data-cash-header]').exists()).toBe(false)
  })
})
