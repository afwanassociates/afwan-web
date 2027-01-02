import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PartyLedgerView from '../PartyLedgerView.vue'
import {
  approveEntry,
  createPartyTransaction,
  fetchPartyLedger,
  updatePartyTransaction,
} from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { httpError, makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'
import type { PartyLedger } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({
  fetchPartyLedger: vi.fn(),
  approveEntry: vi.fn(),
  returnEntry: vi.fn(),
  fetchApprovalSummary: vi.fn(async () => ({ pending: 0, returned_mine: 1, is_approver: true })),
  createPartyTransaction: vi.fn(),
  updatePartyTransaction: vi.fn(),
  deletePartyTransaction: vi.fn(),
  fetchPartyPassports: vi.fn(async () => ({
    data: [
      {
        company: { id: 1, name: 'Al Noor', country_code: 'MY' },
        counts: { total: 2, paid: 1, pending: 0, part_paid: 0, unpaid: 1 },
        passports: [
          {
            id: 11,
            entry_no: 11,
            passport_name: 'Worker 11',
            passport_number: 'A11',
            country_code: 'MY',
            stage: 'Visa',
            is_deleted: false,
            status: 'paid',
            receipts: [
              { id: 2, receipt_no: 'CR-2026-0002', is_full_payment: true, is_approved: true },
            ],
            on_this_receipt: false,
            can_tick: false,
          },
          {
            id: 12,
            entry_no: 12,
            passport_name: 'Worker 12',
            passport_number: 'A12',
            country_code: 'MY',
            stage: null,
            is_deleted: false,
            status: 'unpaid',
            receipts: [],
            on_this_receipt: false,
            can_tick: true,
          },
        ],
      },
    ],
    meta: { counts: { total: 2, paid: 1, pending: 0, part_paid: 0, unpaid: 1 } },
  })),
}))

function ledger(overrides: Partial<PartyLedger> = {}): PartyLedger {
  return {
    party: {
      id: 5,
      code: 'PT-0005',
      type: 'client',
      type_label: 'Party / Client',
      kind: 'agency',
      kind_label: 'Agency',
      rl_number: null,
      name: 'Karim Traders',
      agency_owner_name: null,
      designation: null,
      designation_label: null,
      mobile: '01711000000',
      address: 'Dhaka',
      nid_passport: 'N1',
      tin_bin: null,
      notes: null,
      opening_balance: 1000,
      opening_balance_type: 'receivable',
      is_active: true,
      totals: {
        receivable: 5000,
        payment: 3000,
        refund: 0,
        capital: 0,
        owner_loan: 0,
        loan_return: 0,
        loan_bill: 0,
        closing_balance: 3000,
      },
      created_at: '',
      updated_at: '',
    },
    from: null,
    to: null,
    opening_balance: 1000,
    lines: [
      {
        id: 11,
        date: '2026-10-02',
        type: 'receivable',
        type_label: 'Receivable',
        note: 'Visa processing',
        reference: null,
        cash_receipt_id: null,
        cash_payment_id: null,
        is_manual: true,
        debit: 5000,
        credit: 0,
        balance: 6000,
        can: { update: false, delete: false, approve: false, send_back: false },
      },
      {
        id: 12,
        date: '2026-10-05',
        type: 'payment',
        type_label: 'Payment received',
        note: null,
        reference: 'CR-2026-0001',
        cash_receipt_id: 1,
        cash_payment_id: null,
        is_manual: false,
        debit: 0,
        credit: 3000,
        balance: 3000,
        can: { update: false, delete: false, approve: false, send_back: false },
      },
    ],
    totals: { debit: 5000, credit: 3000 },
    closing_balance: 3000,
    pending: [],
    ...overrides,
  }
}

let wrapper: VueWrapper
let router: Router

async function mountView(path = '/accounts/parties/5', role: Role = 'accounts') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role })
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/accounts/parties', name: 'accounts-parties', component: { template: '<div />' } },
      { path: '/accounts/parties/:id', name: 'accounts-party-ledger', component: PartyLedgerView },
      {
        path: '/accounts/cash/receive',
        name: 'accounts-cash-receipts',
        component: { template: '<div />' },
      },
      {
        path: '/accounts/cash/payment',
        name: 'accounts-cash-payments',
        component: { template: '<div />' },
      },
      {
        path: '/payment-report/passports',
        name: 'payment-report-passports',
        component: { template: '<div />' },
      },
    ],
  })
  await router.push(path)
  wrapper = mount(
    { template: '<RouterView />' },
    { global: { plugins: [pinia, router] }, attachTo: document.body },
  )
  await flushPromises()
}

beforeEach(() => {
  vi.mocked(fetchPartyLedger).mockResolvedValue(ledger())
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('PartyLedgerView', () => {
  it('shows a passport step line, opening the payment report for the accounts head', async () => {
    const priceLine = {
      id: 13,
      date: '2026-11-11',
      type: 'receivable' as const,
      type_label: 'Receivable',
      note: 'Fit · Top Glove · 1 × 45,000.00',
      reference: 'Passport #21',
      cash_receipt_id: null,
      cash_payment_id: null,
      passport_entry_id: 21,
      is_manual: false,
      debit: 45000,
      credit: 0,
      balance: 48000,
      can: { update: false, delete: false, approve: false, send_back: false },
    }
    vi.mocked(fetchPartyLedger).mockResolvedValue(ledger({ lines: [...ledger().lines, priceLine] }))

    await mountView()
    const row = () => wrapper.get('[data-line="13"]')
    expect(row().text()).toContain('Passport #21')
    expect(row().get('[data-passport-price]').text()).toBe('Passport step')
    expect(row().find('a[data-passport-price]').exists()).toBe(false)
    expect(row().find('[data-voucher]').exists()).toBe(false)
    wrapper.unmount()

    await mountView('/accounts/parties/5', 'accounts_head')
    const link = row().get('a[data-passport-price]')
    expect(link.text()).toBe('Payment report')
    expect(link.attributes('href')).toBe('/payment-report/passports?reference_id=5')
  })

  it('shows MYGRAM slip charges in their own group and in the result (user, 2026-12-31)', async () => {
    const slipLine = {
      id: 14,
      date: '2026-11-11',
      type: 'receivable' as const,
      type_label: 'Receivable',
      note: 'MYGRAM slip · NSK · 2 × 3,700.00',
      reference: '2 passports',
      cash_receipt_id: null,
      cash_payment_id: null,
      passport_entry_id: 21,
      passports: [21, 22],
      is_manual: false,
      step_key: 'slip',
      debit: 7400,
      credit: 0,
      balance: 10400,
      can: { update: false, delete: false, approve: false, send_back: false },
    }
    vi.mocked(fetchPartyLedger).mockResolvedValue(ledger({ lines: [...ledger().lines, slipLine] }))

    await mountView()
    const group = wrapper.get('[data-group="slip"]')
    expect(group.text()).toContain('MYGRAM slip charges')
    expect(group.get('[data-group-count]').text()).toBe('(2 slips)')
    expect(group.get('[data-group-total]').text()).toBe('৳ 7,400.00')
    expect(group.find('[data-line="14"]').text()).toContain('MYGRAM slip · NSK · 2 × 3,700.00')
    expect(wrapper.find('[data-group="charges"] [data-line="14"]').exists()).toBe(false)
    expect(wrapper.get('[data-result-slip]').text().replace(/\s+/g, ' ')).toBe(
      'Add: MYGRAM slip charges7,400.00',
    )
  })

  it('counts passport charges (passport × step), not lines; prints without the browser header (user, 2027-01-02)', async () => {
    const charge = (id: number, note: string, passports: number[], debit: number) => ({
      id,
      date: '2026-11-11',
      type: 'receivable' as const,
      type_label: 'Receivable',
      note,
      reference: `${passports.length} passports`,
      cash_receipt_id: null,
      cash_payment_id: null,
      passport_entry_id: passports[0]!,
      passports,
      is_manual: false,
      step_key: 'medical',
      debit,
      credit: 0,
      balance: 0,
      can: { update: false, delete: false, approve: false, send_back: false },
    })
    vi.mocked(fetchPartyLedger).mockResolvedValue(
      ledger({
        lines: [
          ...ledger().lines,
          charge(21, 'Fit · NSK · 2 × 1,00,000.00', [101, 102], 200000),
          charge(22, 'Calling · NSK · 2 × 1,50,000.00', [101, 102], 300000),
          charge(23, 'Fit · NSK · 1 × 1,00,000.00', [103], 100000),
        ],
      }),
    )

    await mountView()
    expect(wrapper.get('[data-group="charges"] [data-group-count]').text()).toBe(
      '(5 passport charges)',
    )
    expect(wrapper.findAll('[data-ledger-signatures] p').map((p) => p.text())).toEqual([
      'Prepared by',
      'Accounts',
      'Accounts Head & HR',
      'Receiver',
    ])

    expect(wrapper.get('[data-print-title]').text()).toBe('Party Ledger')
    expect(wrapper.get('[data-print-letterhead]').text()).toContain('Date:')
    window.dispatchEvent(new Event('beforeprint'))
    expect(document.head.innerHTML).toContain('@page { size: A4 portrait; margin: 0 }')
    window.dispatchEvent(new Event('afterprint'))
    expect(document.head.innerHTML).not.toContain('margin: 0 }')
  })

  it("shows the party's passports by company, without paid or unpaid per passport", async () => {
    await mountView()

    const card = wrapper.get('[data-party-passports]')
    expect(card.get('[data-total-counts]').text()).not.toContain('unpaid')
    expect(card.find('[data-passport="11"]').exists()).toBe(false)
    await card.get('[data-company="1"] button').trigger('click')
    expect(card.get('[data-passport="11"]').text()).not.toContain('Paid')
    expect(card.find('[data-passport="12"] [data-status]').exists()).toBe(false)
  })

  it('shows a client in plain groups: received, charges, refunds, then what it comes to (user, 2026-12-31)', async () => {
    await mountView()

    expect(fetchPartyLedger).toHaveBeenCalledWith(5, { from: '', to: '' })
    expect(wrapper.find('h1').text()).toContain('Karim Traders')
    expect(wrapper.find('[data-headline]').text()).toMatch(/^Due\s*৳ 3,000\.00$/)
    expect(wrapper.find('[data-card="closing"]').exists()).toBe(false)
    expect(wrapper.find('[data-opening-row]').text()).toContain('Opening balance · Due')
    expect(wrapper.find('[data-opening-row]').text()).toContain('1,000.00')
    expect(wrapper.find('[data-ledger-groups]').text()).not.toMatch(/\b(Dr|Cr)\b/)

    // The hand-entered receivable goes to "Other charges"; the receipt to "Money received".
    expect(wrapper.find('[data-group="received"] [data-group-total]').text()).toBe('৳ 3,000.00')
    expect(wrapper.find('[data-group="charges"]').text()).toContain('None.')
    expect(wrapper.find('[data-group="other"] [data-group-total]').text()).toBe('৳ 5,000.00')
    expect(wrapper.find('[data-group="refunds"]').text()).toContain('None.')
    // An account statement: money kept, then what it comes to.
    const rows = (sel: string) =>
      wrapper.findAll(`${sel} tr`).map((tr) => tr.findAll('td').map((td) => td.text()))
    expect(rows('[data-result-kept]')).toEqual([
      ['Money received', '3,000.00'],
      ['Less: Refunds', '(0.00)'],
      ['Money kept', '3,000.00'],
    ])
    expect(rows('[data-result-sum]')).toEqual([
      ['Opening due', '1,000.00'],
      ['Passport charges', '0.00'],
      ['Add: Other charges', '5,000.00'],
      ['Less: Money kept', '(3,000.00)'],
      ['Due', '৳ 3,000.00'],
    ])
    expect(wrapper.find('[data-result-amount]').text()).toBe('৳ 3,000.00')

    const manual = wrapper.find('[data-group="other"] [data-line="11"]')
    expect(manual.text()).toContain('02-10-2026')
    expect(manual.text()).toContain('Visa processing')
    // Approved lines are locked: no edit or delete.
    expect(manual.find('[data-edit]').exists()).toBe(false)
    expect(manual.find('[data-delete]').exists()).toBe(false)
    expect(wrapper.find('[data-pending]').exists()).toBe(false)
    // Refunds are cash payments, never entered on the ledger.
    expect(wrapper.find('[data-add="refund"]').exists()).toBe(false)

    const fromReceipt = wrapper.find('[data-group="received"] [data-line="12"]')
    expect(fromReceipt.text()).toContain('CR-2026-0001')
    expect(fromReceipt.find('[data-edit]').exists()).toBe(false)
    expect(fromReceipt.find('[data-voucher]').text()).toBe('Receipt')
    expect(wrapper.find('[data-pay]').attributes('href')).toContain('new=1&party=5')
  })

  it('loads a date range from the URL', async () => {
    await mountView('/accounts/parties/5?from=2026-10-05&to=2026-10-31')

    expect(fetchPartyLedger).toHaveBeenCalledWith(5, { from: '2026-10-05', to: '2026-10-31' })
    expect(wrapper.find('[data-opening-row]').text()).toContain('Brought forward')
  })

  it('adds a receivable and reloads', async () => {
    vi.mocked(createPartyTransaction).mockResolvedValue({} as never)
    await mountView()

    await wrapper.find('[data-add="receivable"]').trigger('click')
    await flushPromises()
    const dialog = wrapper.findComponent({ name: 'PartyTransactionDialog' })
    await dialog.find('[data-field="amount"] input').setValue('1500')
    await dialog.find('[data-field="note"] input').setValue('Medical fee')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(createPartyTransaction).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ type: 'receivable', amount: 1500, note: 'Medical fee' }),
    )
    expect(fetchPartyLedger).toHaveBeenCalledTimes(2)
  })

  it('lists entries waiting for approval apart, and edits or approves them', async () => {
    vi.mocked(updatePartyTransaction).mockResolvedValue({} as never)
    vi.mocked(approveEntry).mockResolvedValue()
    vi.mocked(fetchPartyLedger).mockResolvedValue(
      ledger({
        pending: [
          {
            id: 21,
            date: '2026-10-09',
            type: 'receivable',
            type_label: 'Receivable',
            note: 'Medical fee',
            reference: null,
            cash_receipt_id: null,
            cash_payment_id: null,
            is_manual: true,
            debit: 1500,
            credit: 0,
            status: 'rejected',
            status_label: 'Returned',
            prepared_by: 'Rina',
            returned_by: 'Head',
            return_reason: 'Wrong amount',
            can: { update: true, delete: true, approve: false, send_back: false },
          },
          {
            id: 22,
            date: '2026-10-10',
            type: 'payment',
            type_label: 'Payment received',
            note: null,
            reference: 'CR-2026-0009',
            cash_receipt_id: 9,
            cash_payment_id: null,
            is_manual: false,
            debit: 0,
            credit: 800,
            status: 'pending',
            status_label: 'Pending approval',
            prepared_by: 'Rina',
            returned_by: null,
            return_reason: null,
            can: { update: false, delete: false, approve: false, send_back: false },
          },
        ],
      }),
    )
    await mountView()

    const returned = wrapper.find('[data-pending-line="21"]')
    expect(returned.text()).toContain('Returned')
    expect(returned.find('[data-reason]').text()).toBe('“Wrong amount” — Head')
    expect(wrapper.find('[data-pending-line="22"] [data-voucher]').text()).toBe('Receipt')
    // Pending lines are not in the balance.
    expect(wrapper.find('[data-result-amount]').text()).toBe('৳ 3,000.00')

    await returned.find('[data-edit]').trigger('click')
    await flushPromises()
    const dialog = wrapper.findComponent({ name: 'PartyTransactionDialog' })
    expect((dialog.find('[data-field="amount"] input').element as HTMLInputElement).value).toBe(
      '1500.00',
    )
    await dialog.find('[data-field="amount"] input').setValue('1200')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(updatePartyTransaction).toHaveBeenCalledWith(21, {
      date: '2026-10-09',
      type: 'receivable',
      amount: 1200,
      note: 'Medical fee',
    })
  })

  it('lets an approver approve a pending hand-entered line', async () => {
    vi.mocked(approveEntry).mockResolvedValue()
    const line = {
      id: 31,
      date: '2026-10-11',
      type: 'receivable' as const,
      type_label: 'Receivable',
      note: null,
      reference: null,
      cash_receipt_id: null,
      cash_payment_id: null,
      is_manual: true,
      debit: 100,
      credit: 0,
      status: 'pending' as const,
      status_label: 'Pending approval',
      prepared_by: 'Rina',
      returned_by: null,
      return_reason: null,
      can: { update: true, delete: true, approve: true, send_back: true },
    }
    vi.mocked(fetchPartyLedger).mockResolvedValue(ledger({ pending: [line] }))
    await mountView()

    await wrapper.find('[data-pending-line="31"] [data-approve]').trigger('click')
    await flushPromises()

    expect(approveEntry).toHaveBeenCalledWith('party-transactions', 31)
    expect(fetchPartyLedger).toHaveBeenCalledTimes(2)
  })

  it('says when the party does not exist', async () => {
    vi.mocked(fetchPartyLedger).mockRejectedValue(httpError(404))
    await mountView()

    expect(wrapper.find('[data-error]').text()).toContain('This party does not exist.')
  })
})
