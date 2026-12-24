import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashPaymentPrintView from '../CashPaymentPrintView.vue'
import { fetchCashPayment } from '@/api/accounts'
import type { CashPayment } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchCashPayment: vi.fn() }))

function payment(overrides: Partial<CashPayment> = {}): CashPayment {
  return {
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
    purpose: 'Printer paper',
    bill_no: 'B-1201',
    amount: 2550.5,
    payment_method: 'mobile_banking',
    payment_method_label: 'Mobile banking',
    bank_name: null,
    bank_branch: null,
    bank_account_name: null,
    bank_account_number: null,
    mobile_provider: 'bkash',
    mobile_provider_label: 'bKash',
    mobile_number: '01700000000',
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
  } as CashPayment
}

let wrapper: VueWrapper

async function mountView(data: CashPayment | Error) {
  if (data instanceof Error) vi.mocked(fetchCashPayment).mockRejectedValue(data)
  else vi.mocked(fetchCashPayment).mockResolvedValue(data)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/p/:id', component: CashPaymentPrintView }],
  })
  await router.push('/p/79')
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('CashPaymentPrintView', () => {
  it('prints the payment voucher: payee, amount in figures and words, payment and purpose', async () => {
    await mountView(payment())

    expect(fetchCashPayment).toHaveBeenCalledWith(79)
    const page = wrapper.get('[data-print-document]')
    expect(page.get('[data-title]').text()).toBe('Payment Voucher')
    expect(page.get('[data-number]').text()).toBe('CP-2026-0079')
    expect(page.get('[data-payee]').text()).toBe('Desh Stationery')
    expect(page.get('[data-amount]').text()).toBe('৳ 2,550.50')
    expect(page.get('[data-amount-words]').text()).toContain(
      'Taka Two Thousand Five Hundred Fifty and Fifty Paisa Only',
    )
    expect(page.get('[data-paid-by]').text()).toBe('Mobile banking: bKash, 01700000000')
    expect(page.get('[data-for]').text()).toBe('Expense · Stationery & printing')
    expect(page.get('[data-purpose]').text()).toBe('Printer paper')
    expect(page.get('[data-bill-no]').text()).toBe('B-1201')
    expect(page.findAll('[data-signatures] p').map((p) => p.text())).toEqual([
      'Prepared by',
      'Accounts',
      'Head of Accounts',
      'Managing Director',
      'Received by (payee)',
    ])
    expect(page.get('[data-people]').text()).toContain('Approved by Accounts Head on 05-12-2026')
    expect(wrapper.find('[data-not-final]').exists()).toBe(false)
  })

  it("shows a party's code and mobile, and a refund as what it is for", async () => {
    await mountView(
      payment({
        payee_type: 'client',
        payee_type_label: 'Party',
        party: {
          id: 60,
          code: 'PT-0060',
          type: 'client',
          name: 'Dhaka Sunrise Overseas',
          mobile: '01712000060',
          address: null,
        },
        payee_name: 'Dhaka Sunrise Overseas',
        payment_type: 'refund',
        payment_type_label: 'Refund',
        expense_category: null,
        expense_category_label: null,
        purpose: null,
        bill_no: null,
      }),
    )

    expect(wrapper.get('[data-payee]').text()).toContain('(PT-0060)')
    expect(wrapper.text()).toContain('Party · Mobile: 01712000060')
    expect(wrapper.get('[data-for]').text()).toBe('Refund')
    expect(wrapper.find('[data-purpose]').exists()).toBe(false)
  })

  it("shows an agent's code once, with its RL number", async () => {
    await mountView(
      payment({
        payee_type: 'agent',
        payee_type_label: 'Recruitment Agent',
        agent: { id: 11, code: 'AG-002', name: 'Harmony Agency', rl_number: 'RL-5002' },
        payee_name: 'Harmony Agency (AG-002)',
        payment_type: 'agent_payment',
        payment_type_label: 'Agent payment',
        expense_category: null,
        expense_category_label: null,
      }),
    )

    expect(wrapper.get('[data-payee]').text()).toBe('Harmony Agency (AG-002)')
    expect(wrapper.text()).toContain('Recruitment Agent · RL-5002')
  })

  it('prints one waiting for approval, unmarked; not a returned one', async () => {
    await mountView(payment({ status: 'pending', approved_by: null, approved_at: null }))
    expect(wrapper.find('[data-blocked]').exists()).toBe(false)
    expect(wrapper.find('[data-print-document]').exists()).toBe(true)
    expect(wrapper.find('[data-print]').exists()).toBe(true)
    // No pending mark or draft line on it (user, 2026-12-23).
    expect(wrapper.find('[data-pending]').exists()).toBe(false)
    expect(wrapper.find('[data-draft]').exists()).toBe(false)

    wrapper.unmount()
    await mountView(payment({ status: 'rejected', approved_by: null, approved_at: null }))
    const blocked = wrapper.get('[data-blocked]').text()
    expect(blocked).toContain('Only approved entries can be printed.')
    expect(blocked).toContain('CP-2026-0079 was returned for correction')
    expect(wrapper.find('[data-print-document]').exists()).toBe(false)
    expect(wrapper.find('[data-print]').exists()).toBe(false)
  })

  it('does not print a returned payment either', async () => {
    await mountView(payment({ status: 'rejected', approved_by: null, approved_at: null }))

    expect(wrapper.get('[data-blocked]').text()).toContain('was returned for correction')
    expect(wrapper.find('[data-print-document]').exists()).toBe(false)
  })

  it('shows cash deposited to their bank, or sent by mobile banking (user, 2026-12-24)', async () => {
    await mountView(
      payment({
        payment_method: 'cash',
        payment_method_label: 'Cash in hand',
        cash_handover: 'bank_deposit',
        cash_handover_label: 'Deposited to their bank',
        bank_name: 'City Bank',
        bank_branch: 'Feni',
        bank_account_name: 'Rahman',
        bank_account_number: '777',
        deposit_slip_no: '5521',
      }),
    )
    expect(wrapper.get('[data-paid-by]').text()).toBe('Cash in hand')
    expect(wrapper.get('[data-handover]').text()).toBe('Deposited to their bank')
    expect(wrapper.get('[data-other-bank]').text()).toBe('City Bank, Feni · Rahman 777')
    expect(wrapper.get('[data-slip]').text()).toBe('5521')

    await mountView(
      payment({
        payment_method: 'cash',
        payment_method_label: 'Cash in hand',
        cash_handover: 'mobile_send',
        cash_handover_label: 'Sent by mobile banking',
        mobile_provider: 'bkash',
        mobile_provider_label: 'bKash',
        mobile_number: '01712345678',
        mobile_trx_id: '9KD7X2',
      }),
    )
    expect(wrapper.get('[data-handover]').text()).toBe('Sent by mobile banking')
    expect(wrapper.get('[data-sent-to]').text()).toBe('bKash, 01712345678')
    expect(wrapper.get('[data-trx]').text()).toBe('9KD7X2')
    expect(wrapper.find('[data-slip]').exists()).toBe(false)
  })

  it('says when the payment cannot be loaded', async () => {
    await mountView(new Error('boom'))

    expect(wrapper.get('[data-error]').text()).toContain('Could not load the payment')
    expect(wrapper.find('[data-print]').exists()).toBe(false)
  })
})
