import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import PaymentReportView from '../PaymentReportView.vue'
import { fetchPaymentReport } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { PaymentReport, PaymentReportPartyReceipt } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchPaymentReport: vi.fn() }))
vi.mock('@/api/reports', () => ({ fetchCompanyReport: vi.fn(), fetchReportReferences: vi.fn() }))

const counts = {
  total: 9,
  paid: 0,
  pending: 0,
  part_paid: 9,
  unpaid: 0,
  returned: 0,
  returned_paid: 0,
  // Never shown: an old receipt's equal split over returned passports.
  returned_credit: 8379.31,
}

/** n receipts, newest first (as the API sends them): the newest two wait for approval. */
const receipts = (n: number): PaymentReportPartyReceipt[] =>
  Array.from({ length: n }, (_, i) => ({
    id: n - i,
    receipt_no: `CR-2026-${String(n - i).padStart(4, '0')}`,
    date: '2026-12-05',
    status: i < 2 ? 'pending' : 'approved',
    is_full_payment: false,
    amount: 1000,
  }))

function report(list: PaymentReportPartyReceipt[]): PaymentReport {
  return {
    data: [
      {
        reference: {
          id: 60,
          code: 'PT-0060',
          name: 'Dhaka Sunrise Overseas',
          type_label: 'Agency',
          mobile: null,
        },
        counts,
        paid_amount: 0,
        pending_amount: 0,
        price_total: 394000,
        slip_total: 7400,
        slip_count: 2,
        due: 394000,
        advance_held: 9000,
        no_price: 0,
        companies: [],
        receipts: list,
        balance: {
          received: 120000,
          waiting: 2000,
          refunded: 5000,
          charged: 140000,
          other: 10000,
          balance: -35000,
        },
      },
    ],
    summary: {
      ...counts,
      paid_amount: 0,
      pending_amount: 0,
      receipt_count: list.length,
      price_total: 394000,
      slip_total: 11100,
      slip_count: 3,
      no_price: 0,
      due: 394000,
      due_now: 100000,
      advance_held: 11000,
    },
    filters: { reference: null, company: null },
    meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
  }
}

let wrapper: VueWrapper

async function mountView(list: PaymentReportPartyReceipt[]) {
  vi.mocked(fetchPaymentReport).mockResolvedValue(report(list))
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: PaymentReportView },
      // Pages the report links to.
      { path: '/parties/:id', name: 'accounts-party-ledger', component: { template: '<div />' } },
      { path: '/receipts', name: 'accounts-cash-receipts', component: { template: '<div />' } },
      { path: '/rates', name: 'accounts-party-rates', component: { template: '<div />' } },
      {
        path: '/print/:id',
        name: 'accounts-cash-receipt-print',
        component: { template: '<div />' },
      },
    ],
  })
  // Filtered to the party: its details start open.
  await router.push('/?reference_id=60')
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [pinia, router] } })
  await flushPromises()
}

const shown = () => wrapper.findAll('[data-receipt-list] [data-receipt]')

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('PaymentReportView receipts', () => {
  it('shows the latest 5 of many receipts, with the totals, and the rest on request', async () => {
    await mountView(receipts(50))

    const heading = wrapper.get('[data-receipts-heading]').text()
    expect(heading).toContain('50')
    expect(heading).toContain('Approved 48,000.00')
    expect(heading).toContain('Waiting 2,000.00')
    expect(shown()).toHaveLength(5)
    expect(shown()[0]!.text()).toContain('CR-2026-0050')

    const toggle = wrapper.get('[data-toggle-receipts]')
    expect(toggle.text()).toBe('Show all 50 receipts')
    await toggle.trigger('click')
    expect(shown()).toHaveLength(50)
    expect(wrapper.get('[data-receipt-list]').classes()).toContain('overflow-y-auto')
    expect(toggle.text()).toBe('Show the latest 5 only')
    await toggle.trigger('click')
    expect(shown()).toHaveLength(5)
  })

  it('links each approved receipt to its print view, in a new tab; others wait', async () => {
    await mountView(receipts(4))

    const link = wrapper.get('[data-receipt="CR-2026-0002"] [data-print-receipt]')
    expect(link.attributes('href')).toBe('/print/2')
    expect(link.attributes('target')).toBe('_blank')
    // CR-2026-0004 waits for approval: no print yet.
    const waiting = wrapper.get('[data-receipt="CR-2026-0004"]')
    expect(waiting.find('[data-print-receipt]').exists()).toBe(false)
    expect(waiting.get('[data-print-locked]').text()).toBe('Print after approval')
  })

  it('shows every receipt and no button when there are 5 or fewer', async () => {
    await mountView(receipts(4))

    expect(shown()).toHaveLength(4)
    expect(wrapper.find('[data-toggle-receipts]').exists()).toBe(false)
  })

  it('says when there is no receipt yet', async () => {
    await mountView([])

    expect(wrapper.get('[data-party-receipts]').text()).toContain('No receipt yet.')
  })

  it('leads the due box with what is due now, then the advance and the full price', async () => {
    await mountView(receipts(1))
    expect(wrapper.get('[data-summary-due-now]').text()).toBe('1,00,000.00')
    expect(wrapper.get('[data-summary-advance]').text()).toBe('Advance held: 11,000.00')
    expect(wrapper.get('[data-summary-due]').text()).toBe('Full price still to come: 3,94,000.00')
    expect(wrapper.get('[data-reference-advance] dd').text()).toBe('9,000.00')
    expect(wrapper.text()).not.toContain('8,379.31')
    expect(wrapper.get('[data-summary]').text()).not.toMatch(/Total due|credit for returned/)
  })

  it("shows each reference's received, refunded, cost now and balance (user, 2026-12-31)", async () => {
    await mountView([])
    const line = wrapper.get('[data-reference-balance]').text().replace(/\s+/g, ' ')
    expect(line).toContain('Received ৳ 1,20,000.00')
    expect(line).toContain('Refunded ৳ 5,000.00')
    expect(line).toContain('Passports cost now ৳ 1,40,000.00')
    expect(line).toContain('Other charges ৳ 10,000.00')
    expect(line).toContain('Balance ৳ 35,000.00 due')
  })

  it('shows the MYGRAM slip charges beside the visa price (user, 2026-12-31)', async () => {
    await mountView([])
    expect(wrapper.get('[data-summary-slip]').text()).toBe('+ MYGRAM slip 11,100.00 (3)')
    expect(wrapper.get('[data-reference-slip]').text()).toBe('+ MYGRAM slip 7,400.00 (2)')
  })
})
