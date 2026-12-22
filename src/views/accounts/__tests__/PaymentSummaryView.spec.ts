import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import ReportTabsLayout from '@/views/ReportTabsLayout.vue'
import PaymentSummaryView from '../PaymentSummaryView.vue'
import { fetchPaymentSummary } from '@/api/accounts'
import { PAYMENT_TABS } from '@/lib/reportTabs'
import { useAuthStore } from '@/stores/auth'
import { httpError, makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'

vi.mock('@/api/accounts', () => ({ fetchPaymentSummary: vi.fn() }))

const SUMMARY = {
  from: null,
  to: null,
  cash: { opening: 6000, received: 4000, paid: 300, transfers: -1500, remaining: 8200 },
  bank: { opening: 0, received: 9000, paid: 1100, transfers: 1500, remaining: 9400 },
  mobile_banking: { opening: 0, received: 800, paid: 0, transfers: 0, remaining: 800 },
  total: { opening: 6000, received: 13800, paid: 1400, transfers: 0, remaining: 18400 },
}
let wrapper: VueWrapper
let router: Router

async function open(role: Role = 'accounts_head', path = '/') {
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role, name: 'Rahim Uddin' })
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: ReportTabsLayout,
        props: { label: 'Payment report', tabs: PAYMENT_TABS },
        children: PAYMENT_TABS.map((tab, i) => ({
          path: i ? tab.name : '',
          name: tab.name,
          component: i ? { template: '<div />' } : PaymentSummaryView,
        })),
      },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

beforeEach(() => vi.mocked(fetchPaymentSummary).mockResolvedValue(SUMMARY))
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
  vi.clearAllMocks()
})

const tabs = () => wrapper.findAll('[data-report-tab]').map((t) => t.text())

describe('Payment Report summary', () => {
  it('shows the boxes of the sheet with mobile banking apart, without its heading and signatures', async () => {
    await open()
    expect(wrapper.findAll('[data-box]').map((b) => b.get('dt').text())).toEqual([
      '01 | Total cash received',
      '02 | Total bank received',
      '03 | Total mobile banking received',
      '04 | Total received amount',
      '05 | Paid from cash',
      '06 | Paid from bank',
      '07 | Paid from mobile banking',
      '08 | Total paid amount',
      '09 | Remaining cash balance',
      '10 | Remaining bank balance',
      '11 | Remaining mobile banking balance',
      '12 | Remaining total balance',
    ])
    expect(wrapper.findAll('[data-value]').map((v) => v.text())).toEqual([
      '৳ 4,000.00',
      '৳ 9,000.00',
      '৳ 800.00',
      '৳ 13,800.00',
      '৳ 300.00',
      '৳ 1,100.00',
      '৳ 0.00',
      '৳ 1,400.00',
      '৳ 8,200.00',
      '৳ 9,400.00',
      '৳ 800.00',
      '৳ 18,400.00',
    ])
    expect(wrapper.get('[data-box="cash-remaining"]').text()).toContain('Opening ৳ 6,000.00')
    expect(wrapper.get('[data-box="cash-remaining"] [data-transfers]').text()).toContain('−৳ 1,500')
    expect(wrapper.find('[data-box="total-remaining"] [data-transfers]').exists()).toBe(false)
    expect(wrapper.get('[data-sheet-info]').text()).toContain('Rahim Uddin')
    expect(wrapper.text()).not.toMatch(/AFWAN ASSOCIATES|Authorized Signature|Checked By/i)
  })

  it('starts on all dates, with one-click periods', async () => {
    // Wednesday: last week ran from Saturday 5 to Friday 11 December.
    vi.useFakeTimers({ now: new Date('2026-12-16T06:00:00Z'), toFake: ['Date'] })
    await open()
    const pressed = () => wrapper.findAll('[aria-pressed="true"]').map((b) => b.text())
    expect(wrapper.findAll('[data-preset]').map((b) => b.text())).toEqual([
      'All',
      'Today',
      'Last week',
      'Last month',
    ])
    expect(fetchPaymentSummary).toHaveBeenLastCalledWith({ from: '', to: '' })
    expect(wrapper.get('[data-period]').text()).toBe('All dates')
    expect(pressed()).toEqual(['All'])

    for (const [key, from, to, period] of [
      ['today', '2026-12-16', '2026-12-16', '16-12-2026'],
      ['last_week', '2026-12-05', '2026-12-11', '05-12-2026 – 11-12-2026'],
      ['last_month', '2026-11-01', '2026-11-30', '01-11-2026 – 30-11-2026'],
    ]) {
      await wrapper.get(`[data-preset="${key}"]`).trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({ period: key })
      expect(fetchPaymentSummary).toHaveBeenLastCalledWith({ from, to })
      expect(wrapper.get('[data-period]').text()).toBe(period)
      expect((wrapper.get('[data-from]').element as HTMLInputElement).value).toBe(from)
    }
    expect(pressed()).toEqual(['Last month'])

    await wrapper.get('[data-preset="all"]').trigger('click')
    await flushPromises()
    expect(fetchPaymentSummary).toHaveBeenLastCalledWith({ from: '', to: '' })
  })

  it('takes dates picked by hand; clearing both goes back to all', async () => {
    await open()
    await wrapper.get('[data-from]').setValue('2026-10-01')
    await flushPromises()
    await wrapper.get('[data-to]').setValue('2026-10-31')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(fetchPaymentSummary).toHaveBeenLastCalledWith({ from: '2026-10-01', to: '2026-10-31' })
    expect(wrapper.get('[data-period]').text()).toBe('01-10-2026 – 31-10-2026')
    expect(wrapper.find('[aria-pressed="true"]').exists()).toBe(false)

    await wrapper.get('[data-from]').setValue('')
    await flushPromises()
    await wrapper.get('[data-to]').setValue('')
    await flushPromises()
    expect(wrapper.get('[data-preset="all"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-period]').text()).toBe('All dates')
  })

  it('shows an error instead of the boxes', async () => {
    vi.mocked(fetchPaymentSummary).mockRejectedValueOnce(
      httpError(500, { message: 'Server error' }),
    )
    await open()
    expect(wrapper.find('[data-error]').exists()).toBe(true)
    expect(wrapper.find('[data-box]').exists()).toBe(false)
  })
})

describe('Payment Report tabs', () => {
  it('lists the five tabs in order and marks the current one', async () => {
    await open()
    expect(tabs()).toEqual([
      'Summary',
      'Passport Step Payment',
      'Reference Payment Report',
      'Processing Agent Payment',
      'Malaysia Agent Payment',
    ])
    expect(wrapper.get('[aria-current="page"]').text()).toBe('Summary')
  })

  it('shows accounts staff only the agent tabs', async () => {
    await open('accounts', '/accounts-agent-payments')
    expect(tabs()).toEqual(['Processing Agent Payment', 'Malaysia Agent Payment'])
  })
})
