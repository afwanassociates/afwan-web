import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashPaymentsView from '../CashPaymentsView.vue'
import { fetchCashPaymentBillCopy, listCashPayments, type CashPaymentPage } from '@/api/accounts'
import { openBillCopy } from '@/lib/billCopy'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'

vi.mock('@/api/expenseTypes', () => ({
  lookupExpenseTypes: vi.fn().mockResolvedValue([
    { value: 'office_rent', label: 'Office rent' },
    { value: 'utility_bill', label: 'Utility bill (electricity, water, gas)' },
    { value: 'other', label: 'Other' },
  ]),
}))
vi.mock('@/api/accounts', () => ({
  deleteCashPayment: vi.fn(),
  fetchParty: vi.fn(),
  listCashPayments: vi.fn(),
  fetchCashPaymentBillCopy: vi.fn(),
}))
vi.mock('@/lib/billCopy', () => ({ openBillCopy: vi.fn(async () => null) }))

const approved = {
  id: 79,
  payment_no: 'CP-2026-0079',
  date: '2026-12-05',
  payee_type: 'other',
  payee_type_label: 'Other',
  party: null,
  agent: null,
  payee_name: 'Desh Stationery',
  payment_type: 'expense',
  payment_type_label: 'Expense',
  expense_category: 'stationery',
  expense_category_label: 'Stationery & printing',
  purpose: null,
  bill_no: null,
  amount: 2500,
  payment_method: 'cash',
  payment_method_label: 'Cash in hand',
  bank_name: null,
  bank_branch: null,
  bank_account_name: null,
  bank_account_number: null,
  mobile_provider: null,
  mobile_provider_label: null,
  mobile_number: null,
  note: null,
  created_at: '2026-12-05T10:00:00.000000Z',
  updated_at: '2026-12-05T10:00:00.000000Z',
  status: 'approved',
  status_label: 'Approved',
  approved_at: '2026-12-05T12:00:00.000000Z',
  returned_at: null,
  return_reason: null,
  can: { update: false, delete: false, approve: false, send_back: false },
}

const page = {
  data: [
    approved,
    { ...approved, id: 80, payment_no: 'CP-2026-0080', status: 'pending', status_label: 'Pending' },
  ],
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 20,
    total: 1,
    from: 1,
    to: 1,
    totals: { count: 1, amount: 2500, cash: 2500, bank: 0, mobile_banking: 0 },
    pending: { count: 0, amount: 0 },
  },
} as unknown as CashPaymentPage

let wrapper: VueWrapper

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('CashPaymentsView', () => {
  it('has a Print link under each payment number, opening its voucher in a new tab', async () => {
    vi.mocked(listCashPayments).mockResolvedValue(page)
    const pinia = createPinia()
    setActivePinia(pinia)
    useAuthStore().user = makeUser({ role: 'accounts_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: CashPaymentsView },
        { path: '/parties/:id', name: 'accounts-party-ledger', component: { template: '<div />' } },
        {
          path: '/print/:id',
          name: 'accounts-cash-payment-print',
          component: { template: '<div />' },
        },
      ],
    })
    await router.push('/')
    wrapper = mount(
      { template: '<RouterView />' },
      {
        global: {
          plugins: [pinia, router],
          stubs: { CashPaymentFormDialog: true, ConfirmDialog: true, ReturnReasonDialog: true },
        },
      },
    )
    await flushPromises()

    // The cards (user, 2026-12-24): six, no Waiting approval card and no approved-only note.
    expect(
      wrapper
        .findAll('[data-totals] [data-card]')
        .map((c) => [c.get('dt').text(), c.get('dd').text()]),
    ).toEqual([
      ['Payment Receipts', '1'],
      ['Pending approval', '0'],
      ['Total paid', '৳ 2,500.00'],
      ['From cash in hand', '৳ 2,500.00'],
      ['From bank', '৳ 0.00'],
      ['Mobile banking', '৳ 0.00'],
    ])
    expect(wrapper.find('[data-pending-total]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Totals count approved entries only.')

    const link = wrapper.get('[data-payment="79"] [data-print]')
    expect(link.text()).toContain('Print')
    expect(link.attributes('href')).toBe('/print/79')
    expect(link.attributes('target')).toBe('_blank')
    // Waiting for approval prints too (user, 2026-12-23).
    expect(wrapper.get('[data-payment="80"] [data-print]').attributes('href')).toBe('/print/80')
    expect(wrapper.find('[data-payment="80"] [data-print-locked]').exists()).toBe(false)
  })

  it('filters by expense type, from the URL and the Expense type box', async () => {
    vi.mocked(listCashPayments).mockResolvedValue(page)
    const pinia = createPinia()
    setActivePinia(pinia)
    useAuthStore().user = makeUser({ role: 'accounts_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: CashPaymentsView },
        { path: '/parties/:id', name: 'accounts-party-ledger', component: { template: '<div />' } },
        {
          path: '/print/:id',
          name: 'accounts-cash-payment-print',
          component: { template: '<div />' },
        },
      ],
    })
    await router.push('/?expense_category=utility_bill')
    wrapper = mount(
      { template: '<RouterView />' },
      {
        global: {
          plugins: [pinia, router],
          stubs: { CashPaymentFormDialog: true, ConfirmDialog: true, ReturnReasonDialog: true },
        },
      },
    )
    await flushPromises()

    expect(vi.mocked(listCashPayments).mock.lastCall![0]).toMatchObject({
      expense_category: 'utility_bill',
    })
    const box = wrapper.get<HTMLSelectElement>('[data-expense-type-filter]')
    expect(box.element.value).toBe('utility_bill')
    expect(box.findAll('option').map((o) => o.text())).toEqual([
      'All',
      'Office rent',
      'Utility bill (electricity, water, gas)',
      'Other',
    ])

    await box.setValue('office_rent')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ expense_category: 'office_rent' })
    expect(vi.mocked(listCashPayments).mock.lastCall![0]).toMatchObject({
      expense_category: 'office_rent',
      page: 1,
    })

    await box.setValue('')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
    expect(vi.mocked(listCashPayments).mock.lastCall![0].expense_category).toBeUndefined()
  })

  it('opens an expense bill copy from the list (user, 2026-12-24)', async () => {
    vi.mocked(listCashPayments).mockResolvedValue({
      ...page,
      data: [
        approved,
        {
          ...approved,
          id: 81,
          payment_no: 'CP-2026-0081',
          bill_copy: { name: 'bill.pdf', mime: 'application/pdf', size: 9 },
        },
      ],
    } as unknown as CashPaymentPage)
    const pinia = createPinia()
    setActivePinia(pinia)
    useAuthStore().user = makeUser({ role: 'accounts_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: CashPaymentsView },
        { path: '/parties/:id', name: 'accounts-party-ledger', component: { template: '<div />' } },
        {
          path: '/print/:id',
          name: 'accounts-cash-payment-print',
          component: { template: '<div />' },
        },
      ],
    })
    await router.push('/')
    wrapper = mount(
      { template: '<RouterView />' },
      {
        global: {
          plugins: [pinia, router],
          stubs: { CashPaymentFormDialog: true, ConfirmDialog: true, ReturnReasonDialog: true },
        },
      },
    )
    await flushPromises()

    expect(wrapper.find('[data-payment="79"] [data-view-bill-copy]').exists()).toBe(false)
    const link = wrapper.get('[data-payment="81"] [data-view-bill-copy]')
    expect(link.text()).toBe('Bill copy of CP-2026-0081')
    await link.trigger('click')
    expect(openBillCopy).toHaveBeenCalledWith(81, fetchCashPaymentBillCopy)
  })
})
