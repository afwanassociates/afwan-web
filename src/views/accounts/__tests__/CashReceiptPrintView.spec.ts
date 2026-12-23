import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashReceiptPrintView from '../CashReceiptPrintView.vue'
import { fetchCashReceipt } from '@/api/accounts'
import type { CashReceipt } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchCashReceipt: vi.fn() }))

function receipt(overrides: Partial<CashReceipt> = {}): CashReceipt {
  return {
    id: 49,
    receipt_no: 'CR-2026-0049',
    date: '2026-12-05',
    party: {
      id: 60,
      code: 'PT-0060',
      type: 'party',
      name: 'Dhaka Sunrise Overseas',
      mobile: '01712000060',
      address: 'Motijheel, Dhaka',
    },
    receipt_type: 'party',
    receipt_type_label: 'Party receipt',
    business_type: 'recruitment',
    business_type_label: 'Recruitment',
    country: { code: 'MY', name: 'Malaysia' },
    amount: 125000,
    payment_method: 'bank',
    payment_method_label: 'Bank',
    company_bank_account: {
      id: 4,
      bank_name: 'Dutch-Bangla Bank',
      branch: 'Motijheel',
      account_name: 'Afwan Associates',
      account_number: '1001001001',
      held_by: null,
      label: 'Dutch-Bangla Bank, Motijheel · 1001001001 (Afwan Associates)',
    },
    bank_name: 'City Bank',
    bank_branch: 'Gulshan',
    bank_account_name: 'Afwan Associates Ltd',
    bank_account_number: '1234567890',
    mobile_provider: null,
    mobile_provider_label: null,
    mobile_number: null,
    note: null,
    companies: [
      {
        company_id: 1,
        company_name: 'Global Manufacturing Sdn Bhd 01',
        amount: 62499.99,
        is_full_payment: false,
        passports: [
          { id: 61, entry_no: 61, passport_name: 'MD JAHIDUL ISLAM', passport_number: 'A31200101' },
          {
            id: 62,
            entry_no: 62,
            passport_name: 'MD SHARIFUL HASAN',
            passport_number: 'A31200102',
          },
        ],
      },
    ],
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
  } as CashReceipt
}

let wrapper: VueWrapper

async function mountView(data: CashReceipt | Error) {
  if (data instanceof Error) vi.mocked(fetchCashReceipt).mockRejectedValue(data)
  else vi.mocked(fetchCashReceipt).mockResolvedValue(data)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/r/:id', component: CashReceiptPrintView }],
  })
  await router.push('/r/49')
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('CashReceiptPrintView', () => {
  it('prints the money receipt: party, amount in figures and words, payment and passports', async () => {
    await mountView(receipt())

    expect(fetchCashReceipt).toHaveBeenCalledWith(49)
    const page = wrapper.get('[data-print-document]')
    expect(page.get('[data-number]').text()).toBe('CR-2026-0049')
    expect(page.text()).toContain('05-12-2026')
    expect(page.get('[data-party]').text()).toContain('Dhaka Sunrise Overseas')
    expect(page.get('[data-party]').text()).toContain('PT-0060')
    expect(page.get('[data-amount]').text()).toBe('৳ 1,25,000.00')
    expect(page.get('[data-amount-words]').text()).toContain(
      'Taka One Lakh Twenty-Five Thousand Only',
    )
    // A bank receipt: the sender's bank, and our account it came into.
    expect(page.get('[data-paid-by]').text()).toBe('Bank')
    expect(page.get('[data-other-bank]').text()).toBe(
      'City Bank, Gulshan · Afwan Associates Ltd 1234567890',
    )
    expect(page.get('[data-our-account]').text()).toBe(
      'Dutch-Bangla Bank, Motijheel · 1001001001 (Afwan Associates)',
    )
    expect(page.get('[data-for]').text()).toBe('Recruitment · Malaysia')

    // The passports, and no amount per company.
    const passports = page.get('[data-for-passports]')
    expect(passports.text()).toContain('For 2 passports')
    expect(passports.text()).toContain('MD JAHIDUL ISLAM')
    expect(passports.text()).toContain('A31200102')
    expect(passports.text()).not.toContain('62,499.99')

    expect(page.get('[data-people]').text()).toContain('Approved by Accounts Head')
    expect(page.findAll('[data-signatures] p').map((p) => p.text())).toEqual([
      'Prepared by',
      'Accounts',
      'Head of Accounts',
      'Managing Director',
      'Received by (party)',
    ])
    expect(wrapper.find('[data-not-final]').exists()).toBe(false)
  })

  it('prints one waiting for approval, unmarked; not a returned one', async () => {
    await mountView(receipt({ status: 'pending', approved_by: null, approved_at: null }))
    expect(wrapper.find('[data-blocked]').exists()).toBe(false)
    expect(wrapper.find('[data-print-document]').exists()).toBe(true)
    expect(wrapper.find('[data-print]').exists()).toBe(true)
    // No pending mark or draft line on it (user, 2026-12-23).
    expect(wrapper.find('[data-pending]').exists()).toBe(false)
    expect(wrapper.find('[data-draft]').exists()).toBe(false)

    wrapper.unmount()
    await mountView(receipt({ status: 'rejected', approved_by: null, approved_at: null }))
    const blocked = wrapper.get('[data-blocked]').text()
    expect(blocked).toContain('Only approved entries can be printed.')
    expect(blocked).toContain('CR-2026-0049 was returned for correction')
    expect(wrapper.find('[data-print-document]').exists()).toBe(false)
    expect(wrapper.find('[data-print]').exists()).toBe(false)
  })

  it('does not print a returned receipt either', async () => {
    await mountView(receipt({ status: 'rejected', approved_by: null, approved_at: null }))

    expect(wrapper.get('[data-blocked]').text()).toContain('was returned for correction')
    expect(wrapper.find('[data-print-document]').exists()).toBe(false)
  })

  it('prints with the browser', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await mountView(receipt())

    await wrapper.get('[data-print]').trigger('click')
    expect(print).toHaveBeenCalled()
    print.mockRestore()
  })

  it('says when the receipt cannot be loaded', async () => {
    await mountView(new Error('boom'))

    expect(wrapper.get('[data-error]').text()).toContain('Could not load the receipt')
    expect(wrapper.find('[data-print]').exists()).toBe(false)
  })
})
