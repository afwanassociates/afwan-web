import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashTransferPrintView from '../CashTransferPrintView.vue'
import { fetchCashTransfer } from '@/api/accounts'
import type { CashTransfer } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchCashTransfer: vi.fn() }))

function transfer(overrides: Partial<CashTransfer> = {}): CashTransfer {
  return {
    id: 10,
    transfer_no: 'CT-2026-0010',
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
    deposit_slip_no: 'DS-77',
    reference_name: 'Karim',
    reference_mobile: '01800000000',
    reference_nid_passport: null,
    note: null,
    created_by: 'Accounts User',
    created_at: '2026-12-05T10:00:00.000000Z',
    updated_at: '2026-12-05T10:00:00.000000Z',
    status: 'approved',
    status_label: 'Approved',
    prepared_by: 'Accounts User',
    approved_by: 'Accounts Head',
    approved_at: '2026-12-05T12:00:00.000000Z',
    returned_at: null,
    return_reason: null,
    can: { update: false, delete: false, approve: false, send_back: false },
    ...overrides,
  } as CashTransfer
}

let wrapper: VueWrapper

async function mountView(data: CashTransfer) {
  vi.mocked(fetchCashTransfer).mockResolvedValue(data)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/t/:id', component: CashTransferPrintView }],
  })
  await router.push('/t/10')
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('CashTransferPrintView', () => {
  it('prints a deposit voucher: cash in hand to the bank, the slip and who deposited', async () => {
    await mountView(transfer())

    expect(fetchCashTransfer).toHaveBeenCalledWith(10)
    const page = wrapper.get('[data-print-document]')
    expect(page.get('[data-title]').text()).toBe('Deposit Voucher')
    expect(page.get('[data-number]').text()).toBe('CT-2026-0010')
    expect(page.get('[data-movement]').text()).toBe('Cash in hand → Bank')
    expect(page.get('[data-account]').text()).toBe('City Bank, Gulshan')
    expect(page.get('[data-amount]').text()).toBe('৳ 1,00,000.00')
    expect(page.get('[data-amount-words]').text()).toContain('Taka One Lakh Only')
    expect(page.get('[data-slip]').text()).toBe('DS-77')
    expect(page.get('[data-carrier]').text()).toBe('Karim · 01800000000')
    expect(page.findAll('[data-signatures] p').map((p) => p.text())).toEqual([
      'Prepared by',
      'Accounts',
      'Head of Accounts',
      'Managing Director',
      'Deposited by',
    ])
  })

  it('prints a withdrawal from a mobile wallet with its cheque', async () => {
    await mountView(
      transfer({
        direction: 'withdrawal',
        direction_label: 'Withdrawal',
        channel: 'mobile_banking',
        channel_label: 'Mobile banking',
        bank_name: null,
        bank_branch: null,
        mobile_provider: 'bkash',
        mobile_provider_label: 'bKash',
        mobile_number: '01700000000',
        deposit_slip_no: null,
        cheque_no: 'CH-5',
        reference_name: null,
        reference_mobile: null,
      }),
    )

    expect(wrapper.get('[data-title]').text()).toBe('Withdrawal Voucher')
    expect(wrapper.get('[data-movement]').text()).toBe('Mobile banking → Cash in hand')
    expect(wrapper.get('[data-account]').text()).toBe('bKash, 01700000000')
    expect(wrapper.get('[data-cheque]').text()).toBe('CH-5')
    expect(wrapper.find('[data-carrier]').exists()).toBe(false)
    expect(wrapper.get('[data-signatures]').text()).toContain('Withdrawn by')
  })

  it('prints one waiting for approval, unmarked; not a returned one', async () => {
    await mountView(transfer({ status: 'pending', approved_by: null, approved_at: null }))
    expect(wrapper.find('[data-blocked]').exists()).toBe(false)
    expect(wrapper.find('[data-print-document]').exists()).toBe(true)
    expect(wrapper.find('[data-print]').exists()).toBe(true)
    // No pending mark or draft line on it (user, 2026-12-23).
    expect(wrapper.find('[data-pending]').exists()).toBe(false)
    expect(wrapper.find('[data-draft]').exists()).toBe(false)

    wrapper.unmount()
    await mountView(transfer({ status: 'rejected', approved_by: null, approved_at: null }))
    const blocked = wrapper.get('[data-blocked]').text()
    expect(blocked).toContain('Only approved entries can be printed.')
    expect(blocked).toContain('CT-2026-0010 was returned for correction')
    expect(wrapper.find('[data-print-document]').exists()).toBe(false)
    expect(wrapper.find('[data-print]').exists()).toBe(false)
  })
})
