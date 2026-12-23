import { describe, it, expect, afterEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import AreaDashboardView from '../AreaDashboardView.vue'
import {
  fetchExpensesByType,
  fetchFinanceSummary,
  fetchMonthlyMoney,
  fetchPaymentReport,
} from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import type { Role } from '@/types/auth'
import type { SummaryCounts } from '@/types/report'
import { makeUser } from '@/test/helpers'
import { businessToday } from '@/lib/dates'

const SUMMARY: SummaryCounts = {
  total: 3,
  not_started: 0,
  ready_for_medical: 0,
  medical_pending: 0,
  medical_fit: 3,
  medical_unfit: 0,
  calling_done: 3,
  visa_done: 3,
  bmet_done: 3,
  flight_done: 3,
  in_process: 0,
  returned: 0,
}

vi.mock('@/api/reports', () => ({ fetchReportSummary: vi.fn(async () => SUMMARY) }))
vi.mock('@/api/accounts', () => ({
  fetchMonthlyMoney: vi.fn(async () =>
    Array.from({ length: 12 }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, '0')}`,
      in: i === 10 ? 4368200 : 0,
      out: i === 10 ? 3074051 : 0,
      balance: i >= 10 ? 1745674 : 451525,
    })),
  ),
  fetchExpensesByType: vi.fn(async () => ({
    from: '2026-12-01',
    to: '2026-12-21',
    amount: 500000,
    by_category: [
      { category: 'office_rent', label: 'Office rent', count: 1, amount: 300000 },
      { category: 'salary', label: 'Salary', count: 2, amount: 200000 },
    ],
  })),
  fetchPaymentReport: vi.fn(async () => ({
    data: [
      { reference: { id: 1, code: 'PT-0001', name: 'Small Due' }, due_now: 1000, advance_held: 0 },
      {
        reference: { id: 2, code: 'PT-0002', name: 'Advance Only' },
        due_now: 0,
        advance_held: 900000,
      },
      { reference: { id: 3, code: 'PT-0003', name: 'Nothing' }, due_now: 0, advance_held: 0 },
      { reference: { id: 4, code: null, name: 'Big Due' }, due_now: 1280000, advance_held: 0 },
    ],
    summary: { due_now: 1281000, advance_held: 900000 },
  })),
  fetchFinanceSummary: vi.fn(async () => ({
    opening_balance: 100000,
    opening_date: '2026-10-01',
    today: '2026-11-01',
    opening_today: 1100,
    total_received: 1900000,
    total_paid: 260000,
    paid_breakdown: { expenses: 110000, refunds: 0, owner_loans: 150000 },
    total_expenses: 165000,
    cash_in_hand: 1000000,
    bank_balance: 450000,
    mobile_banking_balance: 190000,
  })),
}))

let wrapper: VueWrapper

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

async function mountDashboard(role?: Role) {
  setActivePinia(createPinia())
  if (role) useAuthStore().user = makeUser({ role })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/staff/accounts', component: AreaDashboardView, meta: { area: 'accounts' } },
      {
        path: '/payment-report/passports',
        name: 'payment-report-passports',
        component: { template: '<div />' },
      },
    ],
  })
  await router.push('/staff/accounts')
  wrapper = mount(AreaDashboardView, { global: { plugins: [router] } })
  await flushPromises()
}

describe('AreaDashboardView', () => {
  it.each([
    'admin',
    'super_admin',
    'accounts_head',
    'accounts',
    'data_entry',
    'operation_head',
  ] as const)(
    'shows %s no summary cards, money or passport (user, 2026-12-21: removed for every role)',
    async (role) => {
      await mountDashboard(role)

      expect(wrapper.find('[data-finance]').exists()).toBe(false)
      expect(wrapper.find('[data-summary]').exists()).toBe(false)
      expect(wrapper.find('[data-card]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Accounts summary')
      expect(wrapper.text()).not.toContain('Passport summary')
      // The pipeline chart stays for everyone.
      expect(wrapper.find('[data-chart="pipeline"]').exists()).toBe(true)
    },
  )

  it('shows where the money went, step by step, down to the money left', async () => {
    await mountDashboard('accounts_head')

    expect(fetchFinanceSummary).toHaveBeenCalledOnce()
    const rows = wrapper.findAll('[data-chart="flow"] [data-flow]')
    // Biggest payment first; the stairs add up: 1,00,000 opening + 19,00,000 received − 2,60,000 paid.
    expect(rows.map((r) => [r.attributes('data-flow'), r.get('[data-amount]').text()])).toEqual([
      ['opening', '৳ 1,00,000.00'],
      ['received', '৳ 19,00,000.00'],
      ['owner_loans', '−৳ 1,50,000.00 58%'],
      ['expenses', '−৳ 1,10,000.00 42%'],
      // Zero ones still show (an older API sends no agent payments: 0).
      ['malaysia_agent_payments', '−৳ 0.00 0%'],
      ['agent_payments', '−৳ 0.00 0%'],
      ['refunds', '−৳ 0.00 0%'],
      ['left', '৳ 17,40,000.00'],
    ])
    expect(wrapper.get('[data-paid-total]').text()).toBe('৳ 2,60,000.00')
  })

  it('shows where the money is now, the same total as the money left', async () => {
    await mountDashboard('accounts_head')

    const chart = wrapper.get('[data-chart="places"]')
    expect(chart.get('[data-places-total]').text()).toBe('৳ 16,40,000.00')
    expect(
      chart.findAll('[data-place]').map((r) => [r.attributes('data-place'), r.text()]),
    ).toEqual([
      ['cash', expect.stringMatching(/Cash in hand\s*61%\s*৳ 10,00,000.00/)],
      ['bank', expect.stringMatching(/Bank\s*27%\s*৳ 4,50,000.00/)],
      ['mobile_banking', expect.stringMatching(/Mobile banking\s*12%\s*৳ 1,90,000.00/)],
    ])
  })

  it('asks no money summary for who may not see the money charts', async () => {
    await mountDashboard('data_entry')
    expect(fetchFinanceSummary).not.toHaveBeenCalled()
    expect(wrapper.find('[data-chart="flow"]').exists()).toBe(false)
    expect(wrapper.find('[data-chart="places"]').exists()).toBe(false)
  })

  it('shows the money charts to who sees the accounts summary, and the dues chart with the Payment Report', async () => {
    await mountDashboard('accounts_head')

    expect(wrapper.findAll('[data-chart]').map((c) => c.attributes('data-chart'))).toEqual([
      // Rows (user, 2026-12-21): flow and places, dues and expenses; then monthly.
      'flow',
      'places',
      'dues',
      'expenses',
      'monthly',
      'pipeline',
    ])
    const row = (name: string) =>
      wrapper
        .findAll(`[data-chart-row="${name}"] [data-chart]`)
        .map((c) => c.attributes('data-chart'))
    expect(row('money')).toEqual(['flow', 'places'])
    expect(row('dues')).toEqual(['dues', 'expenses'])
    // Chart 1: 12 months, the totals and the money left now.
    expect(wrapper.findAll('[data-month]')).toHaveLength(12)
    expect(wrapper.get('[data-total="in"]').text()).toBe('৳ 43,68,200.00')
    expect(wrapper.get('[data-total="out"]').text()).toBe('৳ 30,74,051.00')
    expect(wrapper.get('[data-total="left"]').text()).toBe('৳ 17,45,674.00')
    expect(wrapper.findAll('[data-month-row]')[10]!.text()).toMatch(
      /Nov 26\s*43,68,200.00\s*30,74,051.00\s*17,45,674.00/,
    )

    // Chart 3: all time by default (user, 2026-12-21), biggest first, with each type's share.
    expect(fetchExpensesByType).toHaveBeenCalledWith({})
    expect(wrapper.get('[data-period="all"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-expense-total]').text()).toBe('৳ 5,00,000.00')
    expect(wrapper.findAll('[data-expense-type]').map((r) => r.text())).toEqual([
      expect.stringMatching(/Office rent\s*৳ 3,00,000.00\s*60%/),
      expect.stringMatching(/Salary\s*৳ 2,00,000.00\s*40%/),
    ])
    await wrapper.get('[data-period="this_month"]').trigger('click')
    await flushPromises()
    const today = businessToday()
    expect(fetchExpensesByType).toHaveBeenLastCalledWith({
      from: `${today.slice(0, 8)}01`,
      to: today,
    })
    expect(wrapper.get('[data-period="this_month"]').attributes('aria-pressed')).toBe('true')

    // Chart 4: the brief report, references owing most first, then advances; none with nothing.
    expect(fetchPaymentReport).toHaveBeenCalledWith({ per_page: 300, brief: true })
    expect(wrapper.get('[data-due-total]').text()).toBe('৳ 12,81,000.00')
    expect(wrapper.get('[data-advance-total]').text()).toBe('৳ 9,00,000.00')
    const rows = wrapper.findAll('[data-due-row]')
    expect(rows.map((r) => r.get('a').text())).toEqual([
      '1. Big Due',
      '2. Small Due (PT-0001)',
      '3. Advance Only (PT-0002)',
    ])
    expect(rows[2]!.get('[data-advance]').text()).toBe('৳ 9,00,000.00 held')
    expect(rows[0]!.get('a').attributes('href')).toBe('/payment-report/passports?reference_id=4')
  })

  it('lists the 15 references owing the most, then says how many more there are', async () => {
    vi.mocked(fetchPaymentReport).mockResolvedValueOnce({
      data: Array.from({ length: 17 }, (_, i) => ({
        reference: { id: i + 1, code: null, name: `Reference ${i + 1}` },
        due_now: (i + 1) * 1000,
        advance_held: 0,
      })),
      summary: { due_now: 153000, advance_held: 0 },
    } as never)
    await mountDashboard('accounts_head')

    expect(wrapper.get('[data-chart="dues"] h3').text()).toBe('Top 15 references by due now')
    const rows = wrapper.findAll('[data-due-row]')
    expect(rows).toHaveLength(15)
    expect(rows[0]!.get('a').text()).toBe('1. Reference 17')
    expect(rows[14]!.get('a').text()).toBe('15. Reference 3')
    expect(wrapper.get('[data-chart="dues"]').text()).toContain('2 more references owe money')
  })

  it.each([
    ['accounts', ['flow', 'places', 'expenses', 'monthly', 'pipeline'], 1],
    ['data_entry', ['pipeline'], 0],
    ['operation_head', ['pipeline'], 0],
  ] as const)('shows %s only the charts it may see', async (role, charts, monthlyCalls) => {
    await mountDashboard(role)
    expect(wrapper.findAll('[data-chart]').map((c) => c.attributes('data-chart'))).toEqual(charts)
    expect(fetchPaymentReport).not.toHaveBeenCalled()
    expect(fetchMonthlyMoney).toHaveBeenCalledTimes(monthlyCalls)
  })

  it('shows the passport pipeline: total, left over, the steps, returned and the total with returned', async () => {
    const { fetchReportSummary } = await import('@/api/reports')
    vi.mocked(fetchReportSummary).mockResolvedValueOnce({
      ...SUMMARY,
      total: 1143,
      left_over: 355,
      ready_for_medical: 130,
      medical_pending: 22,
      medical_fit: 72,
      calling_done: 20,
      visa_done: 0,
      bmet_done: 0,
      flight_done: 0,
      returned: 564,
    })
    await mountDashboard()

    const rows = () =>
      wrapper
        .findAll('[data-chart="pipeline"] [data-step]')
        .map((r) => [r.attributes('data-step'), r.get('[data-count]').text()])
    expect(rows()).toEqual([
      ['total', '579'],
      ['left_over', '355'],
      ['ready_for_medical', '130'],
      ['medical_pending', '22'],
      ['medical_fit', '72'],
      ['calling_done', '20'],
      ['visa_done', '0'],
      ['bmet_done', '0'],
      ['flight_done', '0'],
      ['returned', '564'],
      ['with_returned', '1,143'],
    ])
  })

  it('leaves Left over out of the pipeline when an older API does not send it', async () => {
    await mountDashboard()
    const keys = wrapper
      .findAll('[data-chart="pipeline"] [data-step]')
      .map((r) => r.attributes('data-step'))
    expect(keys).not.toContain('left_over')
    expect(keys[0]).toBe('total')
  })

  it('leaves returned passports out of the total, and groups large counts with commas', async () => {
    const { fetchReportSummary } = await import('@/api/reports')
    vi.mocked(fetchReportSummary).mockResolvedValueOnce({
      ...SUMMARY,
      total: 165000,
      returned: 100000,
    })
    await mountDashboard()

    const count = (key: string) =>
      wrapper.get(`[data-chart="pipeline"] [data-step="${key}"] [data-count]`).text()
    expect(count('total')).toBe('65,000')
    expect(count('returned')).toBe('1,00,000')
    expect(count('with_returned')).toBe('1,65,000')
  })

  it('shows an error with a retry when the summary cannot load', async () => {
    const { fetchReportSummary } = await import('@/api/reports')
    vi.mocked(fetchReportSummary).mockRejectedValueOnce(new Error('boom'))
    await mountDashboard()

    expect(wrapper.text()).toContain('Try again')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Try again')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-chart="pipeline"] [data-step="total"] [data-count]').text()).toBe('3')
  })
})
