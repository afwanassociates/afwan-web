import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import CashSummaryView from '../CashSummaryView.vue'
import { fetchCashSummary } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { CashSummary } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchCashSummary: vi.fn() }))

const count = (n: number, amount: number) => ({ count: n, amount })

const SUMMARY: CashSummary = {
  from: null,
  to: null,
  receipts: { approved: count(60, 5683065), pending: count(1, 2000), returned: count(0, 0) },
  payments: { approved: count(240, 3258391), pending: count(1, 2000), returned: count(2, 700) },
  transfers: { approved: count(5, 150000), pending: count(0, 0), returned: count(0, 0) },
  payments_breakdown: {
    expenses: 1415591,
    refunds: 14800,
    owner_loans: 0,
    agent_payments: 230000,
    malaysia_agent_payments: 1598000,
  },
  money: {
    opening_balance: 1000,
    opening_date: '2026-10-01',
    today: '2026-10-20',
    opening_today: 1100,
    total_received: 60000,
    total_paid: 8800,
    paid_breakdown: { expenses: 3800, refunds: 0, owner_loans: 5000 },
    total_expenses: 6800,
    cash_in_hand: 1200,
    bank_balance: 50000,
    mobile_banking_balance: -300,
  },
}

let wrapper: VueWrapper
let router: Router

async function open(path = '/') {
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role: 'accounts' })
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: CashSummaryView }],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T06:00:00Z'))
  vi.mocked(fetchCashSummary).mockResolvedValue(SUMMARY)
})
afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('Cash Management › Summary (user, 2026-12-24)', () => {
  it('counts each kind of receipt, approved with its amount, pending and returned', async () => {
    await open()
    expect(fetchCashSummary).toHaveBeenCalledWith({ from: '', to: '' })
    expect(wrapper.get('[data-period]').text()).toBe('All dates')

    const kind = (key: string) => wrapper.get(`[data-kind="${key}"]`)
    expect(kind('receipts').get('h4').text()).toBe('Money Receipts')
    expect(kind('receipts').get('[data-approved-count]').text()).toBe('60')
    expect(kind('receipts').get('[data-approved-amount]').text()).toBe('৳ 56,83,065.00')
    expect(kind('receipts').get('[data-pending] [data-value]').text()).toBe('1 · ৳ 2,000.00')
    expect(kind('payments').get('h4').text()).toBe('Payment Receipts')
    expect(kind('payments').get('[data-approved-count]').text()).toBe('240')
    expect(kind('payments').get('[data-returned] [data-value]').text()).toBe('2 · ৳ 700.00')
    expect(kind('transfers').get('h4').text()).toBe('Deposit / Withdrawal Receipts')
    expect(kind('transfers').get('[data-approved-count]').text()).toBe('5')
  })

  it("shows today's opening cash beside the receipts, and what payments were for", async () => {
    await open()
    // Today's opening cash is a card beside the receipts: no Money today section.
    expect(wrapper.text()).not.toContain('Money today')
    expect(wrapper.findAll('[data-kind]')).toHaveLength(3)
    const opening = wrapper.get('[data-opening-cash]')
    expect(opening.get('[data-opening-today]').text()).toBe('৳ 1,100.00')
    expect(opening.get('[data-opening]').text()).toBe('Starting ৳ 1,000.00 on 01-10-2026')
    // What the period's payments were for, each with its share.
    const parts = wrapper.get('[data-payment-parts]')
    expect(
      parts.findAll('[data-part]').map((d) => `${d.get('dt').text()} ${d.get('dd').text()}`),
    ).toEqual([
      'Expenses ৳ 14,15,591.00',
      'Refunds ৳ 14,800.00',
      'Owner loans ৳ 0.00',
      'Recruitment Agent payments ৳ 2,30,000.00',
      'Malaysia Agent payments ৳ 15,98,000.00',
    ])
    expect(parts.get('[data-part]').text()).toContain('43.4% of payments')
  })

  it('counts the chosen period: Today, This month, Last month or picked dates', async () => {
    await open()
    await wrapper.get('[data-preset="this_month"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ period: 'this_month' })
    expect(fetchCashSummary).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '2026-12-24' })

    await wrapper.get('[data-preset="last_month"]').trigger('click')
    await flushPromises()
    expect(fetchCashSummary).toHaveBeenLastCalledWith({ from: '2026-11-01', to: '2026-11-30' })
    expect(wrapper.get('[data-period]').text()).toBe('01-11-2026 – 30-11-2026')

    await wrapper.get('[data-from]').setValue('2026-10-05')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ from: '2026-10-05', to: '2026-11-30' })
    expect(wrapper.findAll('[data-preset][aria-pressed="true"]')).toHaveLength(0)
  })

  it('shows a load error with Try again', async () => {
    vi.mocked(fetchCashSummary).mockRejectedValueOnce(new Error('down'))
    await open()
    expect(wrapper.get('[data-error]').text()).toContain('Try again')
    await wrapper.get('[data-error] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-kind="receipts"]').exists()).toBe(true)
  })
})
