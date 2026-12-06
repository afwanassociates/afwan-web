import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashReceiptsView from '../CashReceiptsView.vue'
import { listCashReceipts, type CashReceiptPage } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { CashReceipt } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({
  deleteCashReceipt: vi.fn(),
  fetchParty: vi.fn(),
  listCashReceipts: vi.fn(),
}))

const receipt = {
  id: 49,
  receipt_no: 'CR-2026-0049',
  date: '2026-12-05',
  party: {
    id: 60,
    code: 'PT-0060',
    type: 'client',
    name: 'Dhaka Sunrise Overseas',
    mobile: '01712000060',
    address: null,
  },
  receipt_type: 'cash',
  receipt_type_label: 'Cash',
  business_type: 'recruitment',
  business_type_label: 'Recruitment',
  country: { code: 'MY', name: 'Malaysia' },
  amount: 50000,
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
  companies: [],
  created_at: '2026-12-05T10:00:00.000000Z',
  updated_at: '2026-12-05T10:00:00.000000Z',
  status: 'approved',
  status_label: 'Approved',
  approved_at: '2026-12-05T12:00:00.000000Z',
  returned_at: null,
  return_reason: null,
  can: { update: false, delete: false, approve: false, send_back: false },
} as unknown as CashReceipt

const pending = {
  ...receipt,
  id: 50,
  receipt_no: 'CR-2026-0050',
  status: 'pending',
  status_label: 'Pending',
  can: { update: true, delete: true, approve: true, send_back: true },
} as unknown as CashReceipt

const page: CashReceiptPage = {
  data: [receipt, pending],
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 20,
    total: 1,
    totals: { count: 1, amount: 50000, cash: 50000, bank: 0, mobile_banking: 0 },
    pending: { count: 0, amount: 0 },
  },
} as unknown as CashReceiptPage

let wrapper: VueWrapper

/** The search fields are shown (v-show sets display: none while hidden). */
const filtersShown = (w: VueWrapper) =>
  (w.get('[data-filters]').element as HTMLElement).style.display !== 'none'

async function mountView(path = '/') {
  vi.mocked(listCashReceipts).mockResolvedValue(page)
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: CashReceiptsView },
      { path: '/parties/:id', name: 'accounts-party-ledger', component: { template: '<div />' } },
      {
        path: '/print/:id',
        name: 'accounts-cash-receipt-print',
        component: { template: '<div />' },
      },
    ],
  })
  await router.push(path)
  wrapper = mount(
    { template: '<RouterView />' },
    {
      global: {
        plugins: [pinia, router],
        stubs: { CashReceiptFormDialog: true, ConfirmDialog: true, ReturnReasonDialog: true },
      },
    },
  )
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('CashReceiptsView', () => {
  it('has a Print link under each approved receipt number, opening it in a new tab', async () => {
    await mountView()

    const link = wrapper.get('[data-receipt="49"] [data-print]')
    expect(link.text()).toContain('Print')
    expect(link.attributes('href')).toBe('/print/49')
    expect(link.attributes('target')).toBe('_blank')

    // Not approved yet: no print.
    const waiting = wrapper.get('[data-receipt="50"]')
    expect(waiting.find('[data-print]').exists()).toBe(false)
    expect(waiting.get('[data-print-locked]').text()).toBe('Print after approval')
  })

  it('keeps approve, return, edit and delete under the row\'s "⋯" menu', async () => {
    await mountView()

    // An approved receipt with nothing to do: no menu.
    expect(wrapper.find('[data-receipt="49"] [data-row-menu]').exists()).toBe(false)
    const row = wrapper.get('[data-receipt="50"]')
    expect(row.find('[data-approve]').exists()).toBe(false)
    await row.get('[data-row-menu]').trigger('click')
    const items = [...document.querySelectorAll('[data-row-menu-items] [role="menuitem"]')].map(
      (b) => b.textContent?.trim(),
    )
    expect(items).toEqual(['Approve', 'Return', 'Edit', 'Delete'])
  })

  it('keeps the search fields behind the Search filter button', async () => {
    await mountView()

    expect(filtersShown(wrapper)).toBe(false)
    await wrapper.get('[data-filters-toggle]').trigger('click')
    expect(filtersShown(wrapper)).toBe(true)
    expect(wrapper.find('[data-search]').exists()).toBe(true)
  })

  it('opens the search fields when a filter is in use, with the count', async () => {
    await mountView('/?status=pending&q=CR')

    expect(filtersShown(wrapper)).toBe(true)
    expect(wrapper.get('[data-filters-count]').text()).toBe('2')
  })
})
