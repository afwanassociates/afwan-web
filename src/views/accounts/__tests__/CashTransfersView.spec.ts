import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashTransfersView from '../CashTransfersView.vue'
import { listCashTransfers, type CashTransferPage } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'

vi.mock('@/api/accounts', () => ({ deleteCashTransfer: vi.fn(), listCashTransfers: vi.fn() }))

const row = (id: number, status: string) => ({
  id,
  transfer_no: `CT-2026-${String(id).padStart(4, '0')}`,
  date: '2026-12-05',
  direction: 'deposit',
  direction_label: 'Deposit',
  channel: 'bank',
  channel_label: 'Bank',
  amount: 100000,
  bank_name: 'City Bank',
  bank_branch: 'Gulshan',
  mobile_provider: null,
  mobile_provider_label: null,
  mobile_number: null,
  cheque_no: null,
  deposit_slip_no: null,
  reference_name: null,
  reference_mobile: null,
  reference_nid_passport: null,
  note: null,
  created_at: '2026-12-05T10:00:00.000000Z',
  updated_at: '2026-12-05T10:00:00.000000Z',
  status,
  status_label: status,
  approved_at: null,
  returned_at: null,
  return_reason: null,
  can: { update: false, delete: false, approve: false, send_back: false },
})

const page = {
  data: [row(10, 'approved'), row(11, 'pending')],
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 20,
    total: 2,
    from: 1,
    to: 2,
    totals: { count: 1, deposit: 100000, withdrawal: 0 },
    pending: { count: 1, amount: 100000 },
  },
} as unknown as CashTransferPage

let wrapper: VueWrapper

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('CashTransfersView', () => {
  it('prints a deposit or withdrawal in a new tab, pending too; not a returned one', async () => {
    vi.mocked(listCashTransfers).mockResolvedValue({
      ...page,
      data: [...page.data, row(12, 'rejected')],
    } as unknown as CashTransferPage)
    const pinia = createPinia()
    setActivePinia(pinia)
    useAuthStore().user = makeUser({ role: 'accounts_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: CashTransfersView },
        {
          path: '/print/:id',
          name: 'accounts-cash-transfer-print',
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
          stubs: { CashTransferFormDialog: true, ConfirmDialog: true, ReturnReasonDialog: true },
        },
      },
    )
    await flushPromises()

    // The cards (user, 2026-12-24): no Waiting approval card and no approved-only note.
    expect(
      wrapper
        .findAll('[data-totals] [data-card]')
        .map((c) => [c.get('dt').text(), c.get('dd').text()]),
    ).toEqual([
      ['Deposit / Withdrawal Receipts', '1'],
      ['Pending approval', '1'],
      ['Deposited / cash in', '৳ 1,00,000.00'],
      ['Withdrawn / cash out', '৳ 0.00'],
    ])
    expect(wrapper.find('[data-pending-total]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Totals count approved entries only.')

    const link = wrapper.get('[data-transfer="10"] [data-print]')
    expect(link.attributes('href')).toBe('/print/10')
    expect(link.attributes('target')).toBe('_blank')
    // Waiting for approval prints too (user, 2026-12-23); returned does not.
    expect(wrapper.get('[data-transfer="11"] [data-print]').attributes('href')).toBe('/print/11')
    expect(wrapper.find('[data-transfer="12"] [data-print]').exists()).toBe(false)
    expect(wrapper.get('[data-transfer="12"] [data-print-locked]').text()).toBe(
      'Print after approval',
    )
  })
})
