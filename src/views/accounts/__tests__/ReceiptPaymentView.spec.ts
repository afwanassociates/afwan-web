import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import ReportTabsLayout from '@/views/ReportTabsLayout.vue'
import ReceiptPaymentView from '../ReceiptPaymentView.vue'
import { fetchReceiptPaymentAccount } from '@/api/accounts'
import { PAYMENT_TABS } from '@/lib/reportTabs'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'

vi.mock('@/api/accounts', () => ({ fetchReceiptPaymentAccount: vi.fn() }))

const ACCOUNT = {
  from: '2026-11-01',
  to: '2026-11-30',
  opening: { cash: 1525, bank: 450000, mobile_banking: 0, total: 451525 },
  receipts: {
    note: 1,
    amount: 40000,
    entries: [
      {
        id: 56,
        date: '2026-11-01',
        number: 'CR-2026-0003',
        particulars: 'Received from Al Dushary (PT-0007) · MIGRATION FEE',
        via: 'Cash in hand',
        amount: 40000,
      },
    ],
  },
  payments: {
    amount: 302000,
    heads: [
      {
        note: 2,
        key: 'office_rent',
        label: 'Office rent',
        amount: 300000,
        entries: [
          {
            id: 250,
            date: '2026-11-02',
            number: 'CP-2026-0119',
            particulars: 'Paid to Gulshan office · Bill no. Sep-26',
            via: 'Cash in hand',
            amount: 300000,
          },
        ],
      },
      { note: 3, key: 'vat', label: 'VAT', amount: 0, entries: [] },
      {
        note: 4,
        key: 'payment:transfer_to_malaysia_visa_purpose',
        label: 'Transfer to Malaysia Visa Purpose',
        amount: 2000,
        entries: [
          {
            id: 251,
            date: '2026-11-15',
            number: 'CP-2026-0168',
            particulars: 'Paid to S.N.Z OFFICE (MA-001)',
            via: 'Bank',
            amount: 2000,
          },
        ],
      },
    ],
  },
  closing: { cash: 100000, bank: 89525, mobile_banking: 0, total: 189525 },
}

let wrapper: VueWrapper
let router: Router

async function open(path = '/receipt-payment') {
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: ReportTabsLayout,
        props: { label: 'Payment report', tabs: PAYMENT_TABS },
        children: [
          ...PAYMENT_TABS.map((tab) => ({
            path: tab.name,
            name: tab.name,
            component: { template: '<div />' },
          })),
          {
            path: 'receipt-payment',
            name: 'payment-report-receipt-payment',
            component: ReceiptPaymentView,
          },
        ],
      },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T06:00:00Z'))
  vi.mocked(fetchReceiptPaymentAccount).mockResolvedValue(ACCOUNT)
})
afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('Summary › Receipts & Payments Account', () => {
  it('sits under the Summary tab, as its second page', async () => {
    await open()
    expect(PAYMENT_TABS.map((t) => t.label)).not.toContain('Receipts & Payments Account')
    expect(wrapper.get('[data-report-tab][aria-current="page"]').text()).toBe('Summary')
    expect(wrapper.get('[data-summary-tab][aria-current="page"]').text()).toBe(
      'Receipts & Payments Account',
    )
  })

  it('shows the sheet for all dates by default, named by its first and last entry', async () => {
    await open()
    expect(fetchReceiptPaymentAccount).toHaveBeenCalledWith({ from: '', to: '' })
    expect(wrapper.get('[data-preset][aria-pressed="true"]').text()).toBe('All')
    // A from–to date range, not a month picker (user, 2026-12-30).
    expect(wrapper.findAll('input').map((i) => i.attributes('type'))).toEqual(['date', 'date'])
    expect(wrapper.get('[data-rp-period]').text()).toBe('For the period 01-11-2026 – 15-11-2026')

    // Receipts: opening + receipts; payments by head with their note numbers, "–" for none.
    expect(wrapper.get('[data-rp-opening]').text()).toBe('4,51,525.00')
    expect(wrapper.get('[data-rp-receipts]').text()).toBe('40,000.00')
    expect(wrapper.get('[data-rp-receipts-total]').text()).toBe('4,91,525.00')
    expect(
      wrapper.findAll('[data-rp-head]').map((r) => r.findAll('td').map((td) => td.text())),
    ).toEqual([
      ['Office rent', '2', '3,00,000.00'],
      ['VAT', '3', '–'],
      ['Transfer to Malaysia Visa Purpose', '4', '2,000.00'],
    ])
    expect(wrapper.get('[data-rp-payments-total]').text()).toBe('3,02,000.00')
    // A head with no money stays on screen but is left out of the print (user, 2026-12-23).
    const heads = wrapper.findAll('[data-rp-head]')
    expect(heads.map((r) => r.classes().includes('print:hidden'))).toEqual([false, true, false])
    // Closing, split by place; the signature line, as on the sheet.
    expect(wrapper.get('[data-rp-closing]').text()).toBe('1,89,525.00')
    expect(wrapper.get('[data-place="cash"]').text()).toBe('1,00,000.00')
    expect(wrapper.get('[data-place="bank"]').text()).toBe('89,525.00')
    expect(wrapper.get('[data-rp-signatures]').text()).toMatch(
      /Prepared By\s*Checked By\s*Head of Accounts & HR\s*Managing Director\s*Chairman/,
    )
    // Printed, the closing balance and the signatures never part (user, 2026-12-30).
    const signOff = wrapper.get('[data-rp-sign-off]')
    expect(signOff.classes()).toContain('break-inside-avoid')
    expect(signOff.find('[data-rp-closing]').exists()).toBe(true)
    expect(signOff.find('[data-rp-signatures]').exists()).toBe(true)

    // The notes: Fund Received first, then each head with its entries.
    expect(wrapper.get('[data-rp-note="1"] h3').text()).toMatch(/01\s*Fund Received\s*40,000.00/)
    expect(wrapper.get('[data-rp-note="1"] [data-rp-entry]').text()).toContain('CR-2026-0003')
    expect(wrapper.get('[data-rp-note="3"]').text()).toContain('No entries in this period.')
    // A note with no entries stays on screen but is left out of the print (user, 2026-12-22).
    expect(wrapper.get('[data-rp-note="3"]').classes()).toContain('print:hidden')
    expect(wrapper.get('[data-rp-note="1"]').classes()).not.toContain('print:hidden')
    expect(wrapper.get('[data-rp-note="4"] [data-rp-entry]').text()).toContain('S.N.Z OFFICE')
  })

  it('picks This month / Last month as whole months', async () => {
    await open()
    await wrapper.get('[data-preset="last_month"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(fetchReceiptPaymentAccount).toHaveBeenLastCalledWith({
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(wrapper.get('[data-rp-period]').text()).toBe(
      'For the Month of November 2026 (01-11-2026 – 30-11-2026)',
    )
    expect(wrapper.get('[data-preset="last_month"]').attributes('aria-pressed')).toBe('true')
    expect((wrapper.get('[data-from]').element as HTMLInputElement).value).toBe('2026-11-01')

    await wrapper.get('[data-preset="this_month"]').trigger('click')
    await flushPromises()
    expect(fetchReceiptPaymentAccount).toHaveBeenLastCalledWith({
      from: '2026-12-01',
      to: '2026-12-31',
    })

    await wrapper.get('[data-preset="all"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
    expect(fetchReceiptPaymentAccount).toHaveBeenLastCalledWith({ from: '', to: '' })
  })

  it('takes any dates picked by hand, not only whole months', async () => {
    await open()
    await wrapper.get('[data-from]').setValue('2026-11-10')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ from: '2026-11-10' })
    expect(fetchReceiptPaymentAccount).toHaveBeenLastCalledWith({ from: '2026-11-10', to: '' })
    expect(wrapper.get('[data-rp-period]').text()).toBe('For the period from 10-11-2026')

    await wrapper.get('[data-to]').setValue('2026-12-05')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ from: '2026-11-10', to: '2026-12-05' })
    expect(fetchReceiptPaymentAccount).toHaveBeenLastCalledWith({
      from: '2026-11-10',
      to: '2026-12-05',
    })
    expect(wrapper.get('[data-rp-period]').text()).toBe('For the period 10-11-2026 – 05-12-2026')
    // No button is lit for dates of one's own.
    expect(wrapper.find('[data-preset][aria-pressed="true"]').exists()).toBe(false)
  })

  it('opens on the dates in the link', async () => {
    await open('/receipt-payment?from=2026-11-01&to=2026-11-30')
    expect(fetchReceiptPaymentAccount).toHaveBeenCalledWith({
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(wrapper.get('[data-preset="last_month"]').attributes('aria-pressed')).toBe('true')
  })

  it('shows a load error with Try again', async () => {
    vi.mocked(fetchReceiptPaymentAccount).mockRejectedValueOnce(new Error('down'))
    await open()
    expect(wrapper.get('[data-error]').text()).toContain('Try again')
    await wrapper.get('[data-error] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-receipt-payment]').exists()).toBe(true)
  })
})
