import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import CashPaymentFormDialog from '../CashPaymentFormDialog.vue'
import {
  createCashPayment,
  fetchPartyBalance,
  fetchPartySettlement,
  removeCashPaymentBillCopy,
  searchParties,
  updateCashPayment,
  uploadCashPaymentBillCopy,
} from '@/api/accounts'
import { fetchLastBank } from '@/api/bankAccounts'
import { CASH_CONTEXT } from '@/lib/accounts'
import { httpError } from '@/test/helpers'
import { makeSettlementPassport } from '@/test/settlement'
import type { CashPayment, Party, PayeeType } from '@/types/accounts'

const OUR_ACCOUNT = {
  id: 4,
  bank_name: 'Dutch-Bangla Bank',
  branch: 'Motijheel',
  account_name: 'Afwan Associates',
  account_number: '1001001001',
  held_by: null,
  label: 'Dutch-Bangla Bank, Motijheel · 1001001001 (Afwan Associates)',
}

vi.mock('@/api/bankAccounts', () => ({
  lookupBankAccounts: vi.fn(async () => [OUR_ACCOUNT]),
  fetchLastBank: vi.fn(async () => null),
}))

vi.mock('@/api/expenseTypes', () => ({
  lookupExpenseTypes: vi.fn().mockResolvedValue([
    { value: 'office_rent', label: 'Office rent' },
    { value: 'utility_bill', label: 'Utility bill (electricity, water, gas)' },
    { value: 'other', label: 'Other' },
  ]),
}))
vi.mock('@/api/accounts', () => ({
  searchParties: vi.fn(),
  createCashPayment: vi.fn(),
  updateCashPayment: vi.fn(),
  fetchPartySettlement: vi.fn(),
  fetchPartyBalance: vi.fn(),
  uploadCashPaymentBillCopy: vi.fn(),
  removeCashPaymentBillCopy: vi.fn(),
}))

function party(overrides: Partial<Party> = {}): Party {
  return {
    id: 7,
    code: 'PT-0007',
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
    address: 'Mirpur, Dhaka',
    nid_passport: 'N1',
    tin_bin: null,
    notes: null,
    opening_balance: 0,
    opening_balance_type: 'receivable',
    is_active: true,
    created_at: '',
    updated_at: '',
    ...overrides,
  }
}

const OWNER = party({ id: 9, code: 'OW-001', type: 'owner', name: 'Chairman' })

function payment(overrides: Partial<CashPayment> = {}): CashPayment {
  return {
    id: 4,
    payment_no: 'CP-2026-0004',
    date: '2026-10-08',
    payee_type: 'other',
    payee_type_label: 'Other',
    party: null,
    payee_name: 'Rahman Properties',
    payment_type: 'expense',
    payment_type_label: 'Expense',
    expense_category: 'office_rent',
    expense_category_label: 'Office rent',
    purpose: 'Office rent',
    bill_no: null,
    amount: 15000,
    payment_method: 'cash',
    payment_method_label: 'Cash in hand',
    status: 'pending',
    status_label: 'Pending approval',
    approved_at: null,
    returned_at: null,
    return_reason: null,
    can: { update: true, delete: true, approve: false, send_back: false },
    bank_name: null,
    bank_branch: null,
    bank_account_name: null,
    bank_account_number: null,
    mobile_provider: null,
    mobile_provider_label: null,
    mobile_number: null,
    received_by_name: 'Rahim Uddin',
    received_by_mobile: '01712345678',
    received_by_nid_passport: '1234567890',
    note: null,
    created_at: '',
    updated_at: '',
    ...overrides,
  }
}

let wrapper: VueWrapper

async function mountDialog(
  props: {
    payment?: CashPayment | null
    presetParty?: Party | null
    presetPayeeType?: PayeeType
  } = {},
) {
  wrapper = mount(CashPaymentFormDialog, {
    props: { open: false, payment: null, ...props },
    attachTo: document.body,
    global: {
      provide: {
        [CASH_CONTEXT as symbol]: {
          settings: ref({
            opening_balance: 0,
            opening_date: null,
            today: '2026-10-20',
            cash_in_hand: 4200,
          }),
          refresh: async () => {},
        },
      },
    },
  })
  await wrapper.setProps({ open: true })
  await flushPromises()
}

/** Who took the cash: required for Cash in hand. */
async function fillReceiver() {
  await wrapper.find('[data-field="received_by_name"] input').setValue('Rahim Uddin')
  await wrapper.find('[data-field="received_by_mobile"] input').setValue('01712 345678')
  await wrapper.find('[data-field="received_by_nid_passport"] input').setValue('1234567890')
}

async function choosePayee(name: string) {
  await wrapper.find('input[role="combobox"]').trigger('focus')
  await flushPromises()
  const option = wrapper.findAll('[role="option"]').find((o) => o.text().includes(name))
  await option!.trigger('mousedown')
  await flushPromises()
}

const radioLabels = () => wrapper.findAll('[data-field="payment_type"] label').map((l) => l.text())

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(fetchPartyBalance).mockResolvedValue({
    received: 100000,
    waiting: 0,
    refunded: 0,
    charged: 0,
    other: 0,
    balance: 100000,
    refundable: 100000,
  })
  vi.mocked(searchParties).mockImplementation(async (type) =>
    type === 'owner' ? [OWNER] : [party()],
  )
  vi.mocked(createCashPayment).mockResolvedValue(payment())
  vi.mocked(updateCashPayment).mockResolvedValue(payment())
  vi.mocked(fetchPartySettlement).mockResolvedValue({
    passports: [],
    moves: [],
    clearances: [],
    clear_from: 'visa',
    can: { prepare: true },
  })
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('CashPaymentFormDialog', () => {
  it('offers the payment types of each payee', async () => {
    await mountDialog()
    // The payee tabs; the last one reads Expense (user, 2026-12-24).
    expect(wrapper.findAll('[data-payee-type]').map((b) => b.text())).toEqual([
      'Party / Client',
      'Malaysia Agent',
      'Recruitment Agent',
      'Company owner',
      'Expense',
    ])

    // A party gets refunds; an owner gets a loan from the company (never a drawing).
    expect(radioLabels()).toEqual(['Refund'])
    await wrapper.find('[data-payee-type="owner"]').trigger('click')
    expect(radioLabels()).toEqual(['Owner loan'])
    expect(wrapper.find('[data-type-hint]').text()).toMatch(/Owner loans page/)
    expect(searchParties).not.toHaveBeenCalledWith('client', expect.anything())
    await wrapper.find('[data-payee-type="other"]').trigger('click')
    expect(radioLabels()).toEqual(['Expense'])
    expect(wrapper.find('input[role="combobox"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="purpose"]').exists()).toBe(true)
  })

  it('pays a party refund and shows the cash in hand', async () => {
    await mountDialog()

    await choosePayee('Karim Traders')
    expect(wrapper.find('[data-payee]').text()).toContain('PT-0007')
    await wrapper.find('[data-method="cash"]').trigger('click')
    await fillReceiver()
    expect(wrapper.find('[data-cash-hint]').text()).toContain('4,200.00')

    await wrapper.find('[data-field="amount"] input').setValue('1,000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payee_type: 'client',
        party_id: 7,
        payee_name: null,
        payment_type: 'refund',
        amount: 1000,
        payment_method: 'cash',
      }),
    )
    expect(wrapper.emitted('saved')?.[0]).toEqual([payment(), true])
  })

  it("shows the party's balance on a refund, information only (user, 2026-12-31)", async () => {
    vi.mocked(fetchPartyBalance).mockResolvedValue({
      received: 80000,
      waiting: 5000,
      refunded: 10000,
      charged: 40000,
      other: 0,
      balance: 30000,
      refundable: 30000,
    })
    await mountDialog()
    await choosePayee('Karim Traders')
    expect(fetchPartyBalance).toHaveBeenCalledWith(7, undefined)
    const box = wrapper.get('[data-party-balance]').text()
    expect(box).toContain('80,000.00')
    expect(box).toContain('40,000.00')
    expect(box).not.toContain('Available to refund')
    expect(wrapper.find('[data-other-charges]').exists()).toBe(false)
    expect(box).toContain('5,000.00 received is waiting')

    // More than the balance is still saved.
    await wrapper.find('[data-method="cash"]').trigger('click')
    await fillReceiver()
    await wrapper.find('[data-field="amount"] input').setValue('30,001')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 30001 }))
  })

  it('warns when the party has a due, and still refunds', async () => {
    vi.mocked(fetchPartyBalance).mockResolvedValue({
      received: 0,
      waiting: 0,
      refunded: 0,
      charged: 15000,
      other: 5000,
      balance: -20000,
      refundable: 0,
    })
    await mountDialog()
    await choosePayee('Karim Traders')
    expect(wrapper.get('[data-party-balance]').text()).toContain(
      'Due ৳ 20,000.00. A refund will increase the due.',
    )
    expect(wrapper.get('[data-other-charges]').text()).toContain('5,000.00')
    await wrapper.find('[data-method="cash"]').trigger('click')
    await fillReceiver()
    await wrapper.find('[data-field="amount"] input').setValue('1,000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 1000 }))
  })

  it('names the returned passports a refund pays back, up to their extra money', async () => {
    // #8 returned after medical: charge ৳ 15,000, paid ৳ 33,333.33, ৳ 18,333.33 to refund.
    vi.mocked(fetchPartySettlement).mockResolvedValue({
      passports: [
        makeSettlementPassport({
          id: 8,
          is_returned: true,
          stage_label: 'Returned · Medical done',
          cost: 15000,
          return_charge: 15000,
          paid: 33333.33,
          balance: -18333.33,
          can_give: 18333.33,
          can_take: 0,
        }),
        makeSettlementPassport({ id: 9, balance: 1000 }),
        makeSettlementPassport({
          id: 10,
          balance: -500,
          cleared: { id: 1, clearance_no: 'CL-2026-0001' },
        }),
      ],
      moves: [],
      clearances: [],
      clear_from: 'visa',
      can: { prepare: true },
    })
    await mountDialog()
    await choosePayee('Karim Traders')
    await wrapper.find('[data-method="cash"]').trigger('click')
    await fillReceiver()

    expect(fetchPartySettlement).toHaveBeenCalledWith(7)
    // Only the passport with extra money (a cleared one is settled).
    expect(wrapper.findAll('[data-refund-passport]')).toHaveLength(1)
    expect(wrapper.get('[data-refund-passport="8"]').text()).toContain('৳ 18,333.33 to refund')

    await wrapper.get('[data-refund-passport="8"] input[type="checkbox"]').setValue(true)
    await wrapper.get('[aria-label="Refund for #8"]').setValue('20,000')
    await wrapper.find('[data-field="amount"] input').setValue('20000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).not.toHaveBeenCalled()
    expect(wrapper.get('[data-refund-passports]').text()).toContain(
      '#8: at most ৳ 18,333.33 to refund.',
    )

    await wrapper.get('[aria-label="Refund for #8"]').setValue('18,333.33')
    await wrapper.get('[data-use-refund-total]').trigger('click')
    expect((wrapper.find('[data-field="amount"] input').element as HTMLInputElement).value).toBe(
      '18333.33',
    )
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_type: 'refund',
        amount: 18333.33,
        refund_passports: [{ passport_entry_id: 8, amount: 18333.33 }],
      }),
    )
  })

  it('gives an owner a loan by mobile banking, starting on the owner from the Owner loans page', async () => {
    await mountDialog({ presetPayeeType: 'owner' })

    expect(wrapper.find('[data-payee-type="owner"]').attributes('aria-pressed')).toBe('true')
    await choosePayee('Chairman')
    await wrapper.find('[data-method="mobile_banking"]').trigger('click')
    await wrapper.find('[data-field="mobile_provider"] select').setValue('bkash')
    await wrapper.find('[data-field="mobile_number"] input').setValue('01712345678')
    await wrapper.find('[data-field="amount"] input').setValue('50000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payee_type: 'owner',
        party_id: 9,
        payment_type: 'owner_loan',
        amount: 50000,
        payment_method: 'mobile_banking',
        mobile_provider: 'bkash',
      }),
    )
    expect(createCashPayment).toHaveBeenCalledWith(
      expect.not.objectContaining({ loan_receipt_id: expect.anything() }),
    )
  })

  it('requires the payee name and purpose for another payee', async () => {
    await mountDialog()

    await wrapper.find('[data-payee-type="other"]').trigger('click')
    expect(wrapper.find('[data-field="payee_name"] label').text()).toBe('Paid to (name) *')
    await wrapper.find('[data-method="cash"]').trigger('click')
    await fillReceiver()
    await wrapper.find('[data-field="amount"] input').setValue('50')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(createCashPayment).not.toHaveBeenCalled()
    expect(wrapper.find('[data-field="payee_name"]').text()).toContain(
      'Enter the name of who you paid.',
    )
    expect(wrapper.find('[data-field="purpose"]').text()).toContain('Enter the purpose')
    expect(wrapper.find('[data-field="expense_category"]').text()).toContain(
      'Choose what the money was spent on.',
    )

    await wrapper.find('[data-field="payee_name"] input').setValue(' Rahman  Properties ')
    await wrapper.find('[data-field="expense_category"] select').setValue('office_rent')
    await wrapper.find('[data-field="purpose"] input').setValue('Office rent')
    await wrapper.find('[data-field="bill_no"] input').setValue('  R-17 ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payee_type: 'other',
        party_id: null,
        payee_name: 'Rahman Properties',
        payment_type: 'expense',
        expense_category: 'office_rent',
        purpose: 'Office rent',
        bill_no: 'R-17',
      }),
    )
  })

  it('requires Paid via, shows Amount below it once chosen, and pays by mobile banking', async () => {
    await mountDialog({ presetParty: OWNER })

    expect(wrapper.find('[data-field="payment_method"] legend').text()).toContain('*')
    expect(wrapper.find('[data-field="amount"]').exists()).toBe(false)

    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).not.toHaveBeenCalled()
    expect(wrapper.find('[data-field="payment_method"]').text()).toContain(
      'Choose how the money was paid.',
    )

    await wrapper.find('[data-method="mobile_banking"]').trigger('click')
    const fields = wrapper.findAll('[data-field]').map((f) => f.attributes('data-field'))
    expect(fields.indexOf('amount')).toBeGreaterThan(fields.indexOf('payment_method'))
    await wrapper.find('[data-field="amount"] input').setValue('700')
    expect(wrapper.find('[data-cash-hint]').exists()).toBe(false)
    await wrapper.find('[data-field="mobile_provider"] select').setValue('rocket')
    expect(wrapper.find('[data-field="mobile_number"] label').text()).toContain('Rocket number')
    await wrapper.find('[data-field="mobile_number"] input').setValue('01912 345678')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payee_type: 'owner',
        payment_method: 'mobile_banking',
        mobile_provider: 'rocket',
        mobile_number: '01912345678',
        bank_name: null,
      }),
    )
  })

  it("leaves the receiver's bank empty: never filled from an earlier payment", async () => {
    await mountDialog({ presetParty: OWNER })
    await wrapper.find('[data-method="bank"]').trigger('click')
    await flushPromises()

    expect(fetchLastBank).not.toHaveBeenCalled()
    const value = (field: string) =>
      (wrapper.get(`[data-field="${field}"] input`).element as HTMLInputElement).value
    expect(value('bank_name')).toBe('')
    expect(value('bank_account_number')).toBe('')
    expect(wrapper.find('[data-filled-note]').exists()).toBe(false)
  })

  it('pays from a bank with the account name and number first, then the bank and branch', async () => {
    await mountDialog({ presetParty: OWNER })

    await wrapper.find('[data-method="bank"]').trigger('click')
    const fields = wrapper.findAll('[data-field]').map((f) => f.attributes('data-field'))
    expect(fields.indexOf('bank_account_name')).toBeLessThan(fields.indexOf('bank_name'))
    expect(fields.indexOf('bank_account_number')).toBeLessThan(fields.indexOf('bank_name'))

    await wrapper.find('[data-field="amount"] input').setValue('700')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).not.toHaveBeenCalled()
    expect(wrapper.find('[data-field="bank_account_name"]').text()).toContain(
      'Enter the bank account name.',
    )
    expect(wrapper.find('[data-field="bank_account_number"]').text()).toContain(
      'Enter the bank account number.',
    )
    expect(wrapper.find('[data-field="bank_name"]').text()).toContain('Enter the bank name.')
    expect(wrapper.find('[data-field="bank_branch"]').text()).toContain('Enter the branch name.')
    expect(wrapper.find('[data-our-account]').text()).toContain(
      'Choose our bank account the money was paid from.',
    )
    // Our account sends; the receiver's bank is typed.
    expect(wrapper.find('[data-our-account]').text()).toContain('Sender: our bank account')
    expect(wrapper.find('[data-other-bank]').text()).toContain('Receiver bank')
    await wrapper.find('[data-input="company_bank_account_id"]').setValue('4')

    await wrapper.find('[data-field="bank_account_name"] input').setValue('  Afwan  Associates ')
    await wrapper.find('[data-field="bank_account_number"] input').setValue('0123 4567 89')
    await wrapper.find('[data-field="bank_name"] input').setValue('DBBL')
    await wrapper.find('[data-field="bank_branch"] input').setValue('Uttara')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_method: 'bank',
        company_bank_account_id: 4,
        bank_account_name: 'Afwan Associates',
        bank_account_number: '0123456789',
        bank_name: 'DBBL',
        bank_branch: 'Uttara',
        mobile_provider: null,
      }),
    )
  })

  it('shows the not-enough-cash message from the API', async () => {
    vi.mocked(createCashPayment).mockRejectedValue(
      httpError(422, {
        message: 'x',
        errors: {
          amount: ['Not enough cash in hand: the balance would be −৳800.00 on 20-10-2026.'],
        },
      }),
    )
    await mountDialog({ presetParty: party() })

    await wrapper.find('[data-method="cash"]').trigger('click')
    await fillReceiver()
    await wrapper.find('[data-field="amount"] input').setValue('5000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-amount-error]').text()).toContain('Not enough cash in hand')
    expect(wrapper.emitted('saved')).toBeUndefined()
  })

  it('edits a payment with its saved values', async () => {
    await mountDialog({ payment: payment() })

    expect(
      (wrapper.find('[data-field="payee_name"] input').element as HTMLInputElement).value,
    ).toBe('Rahman Properties')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(updateCashPayment).toHaveBeenCalledWith(
      4,
      expect.objectContaining({ date: '2026-10-08', amount: 15000, purpose: 'Office rent' }),
    )
  })

  it('asks who received the cash only for Cash in hand, and sends it', async () => {
    await mountDialog({ presetParty: party() })
    expect(wrapper.find('[data-received-by]').exists()).toBe(false)

    await wrapper.find('[data-method="cash"]').trigger('click')
    expect(wrapper.find('[data-received-by] legend').text()).toBe('Received by')
    await wrapper.find('[data-field="amount"] input').setValue('500')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).not.toHaveBeenCalled()
    expect(wrapper.find('[data-field="received_by_name"]').text()).toContain(
      'Enter the name of who received the cash.',
    )
    // Mobile and NID / Passport are optional.
    expect(wrapper.find('[data-field="received_by_mobile"]').text()).not.toContain('Enter')
    expect(wrapper.find('[data-field="received_by_nid_passport"]').text()).not.toContain('Enter')

    await wrapper.find('[data-field="received_by_mobile"] input').setValue('12345')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-field="received_by_mobile"]').text()).toContain('01XXXXXXXXX')

    await fillReceiver()
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_method: 'cash',
        received_by_name: 'Rahim Uddin',
        received_by_mobile: '01712345678',
        received_by_nid_passport: '1234567890',
      }),
    )

    // Bank: no receiver section.
    await wrapper.find('[data-method="bank"]').trigger('click')
    expect(wrapper.find('[data-received-by]').exists()).toBe(false)
  })

  it('pays cash handed over, deposited to their bank or sent by mobile banking (user, 2026-12-24)', async () => {
    await mountDialog({ presetParty: party() })
    await wrapper.find('[data-method="cash"]').trigger('click')
    // Handed over is the default: the receiver is asked for.
    expect(wrapper.findAll('[data-handover]').map((b) => b.text())).toEqual([
      'Handed over',
      'Deposited to their bank',
      'Sent by mobile banking',
    ])
    expect(wrapper.find('[data-handover="handed"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-received-by]').exists()).toBe(true)
    await fillReceiver()
    await wrapper.find('[data-field="amount"] input').setValue('500')

    // Deposited to their bank: their bank is needed, the slip is optional; who deposited it.
    await wrapper.find('[data-handover="bank_deposit"]').trigger('click')
    expect(wrapper.find('[data-received-by] legend').text()).toBe('Deposited by')
    await wrapper.find('[data-field="received_by_name"] input').setValue('')
    expect(wrapper.find('[data-our-account]').exists()).toBe(false)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).not.toHaveBeenCalled()
    expect(wrapper.find('[data-deposit-fields] [data-field="bank_name"]').text()).toContain(
      'Enter the bank name.',
    )
    expect(wrapper.find('[data-field="deposit_slip_no"]').text()).not.toContain('Enter')
    expect(wrapper.find('[data-field="received_by_name"]').text()).toContain(
      'Enter the name of who deposited the cash.',
    )
    await fillReceiver()
    const fill = (key: string, value: string) =>
      wrapper.find(`[data-deposit-fields] [data-field="${key}"] input`).setValue(value)
    await fill('bank_name', ' City  Bank ')
    await fill('bank_branch', 'Feni')
    await fill('bank_account_name', 'Rahman')
    await fill('bank_account_number', '777 888')
    await fill('deposit_slip_no', ' 5521 ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payment_method: 'cash',
        cash_handover: 'bank_deposit',
        company_bank_account_id: null,
        bank_name: 'City Bank',
        bank_account_number: '777888',
        deposit_slip_no: '5521',
        mobile_number: null,
        received_by_name: 'Rahim Uddin',
      }),
    )

    // Sent by mobile banking: the service and number are needed, the transaction ID is optional.
    await wrapper.find('[data-handover="mobile_send"]').trigger('click')
    expect(wrapper.find('[data-deposit-fields]').exists()).toBe(false)
    expect(wrapper.find('[data-received-by] legend').text()).toBe('Sent by')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-send-fields] [data-field="mobile_number"]').text()).toContain(
      'Enter',
    )
    await wrapper.find('[data-send-fields] [data-field="mobile_provider"] select').setValue('bkash')
    await wrapper
      .find('[data-send-fields] [data-field="mobile_number"] input')
      .setValue('01712345678')
    await wrapper.find('[data-field="mobile_trx_id"] input').setValue(' 9KD7X2 ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(createCashPayment).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payment_method: 'cash',
        cash_handover: 'mobile_send',
        mobile_provider: 'bkash',
        mobile_number: '01712345678',
        mobile_trx_id: '9KD7X2',
        bank_name: null,
        deposit_slip_no: null,
        received_by_name: 'Rahim Uddin',
      }),
    )

    // Not cash: no such choice, nothing sent for it.
    await wrapper.find('[data-method="bank"]').trigger('click')
    expect(wrapper.find('[data-field="cash_handover"]').exists()).toBe(false)
  })

  describe('bill copy (user, 2026-12-24)', () => {
    async function chooseFile(name = 'rent.pdf', type = 'application/pdf') {
      const file = new File(['%PDF-1.4'], name, { type })
      const input = wrapper.find('[data-field="bill_copy"] input[type="file"]')
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')
      await flushPromises()
      return file
    }

    it('offers an optional bill copy on an expense only, and uploads it after saving', async () => {
      const withCopy = payment({
        bill_copy: { name: 'rent.pdf', mime: 'application/pdf', size: 8 },
      })
      vi.mocked(uploadCashPaymentBillCopy).mockResolvedValue(withCopy)
      await mountDialog()
      expect(wrapper.find('[data-field="bill_copy"]').exists()).toBe(false)

      await wrapper.find('[data-payee-type="other"]').trigger('click')
      expect(wrapper.find('[data-field="bill_copy"]').text()).toMatch(/Bill copy\s*\(optional\)/)
      await wrapper.find('[data-field="payee_name"] input').setValue('Rahman Properties')
      await wrapper.find('[data-field="expense_category"] select').setValue('office_rent')
      await wrapper.find('[data-field="purpose"] input').setValue('Office rent')
      await wrapper.find('[data-method="cash"]').trigger('click')
      await fillReceiver()
      await wrapper.find('[data-field="amount"] input').setValue('50')
      const file = await chooseFile()
      await wrapper.find('form').trigger('submit')
      await flushPromises()

      expect(createCashPayment).toHaveBeenCalledOnce()
      expect(uploadCashPaymentBillCopy).toHaveBeenCalledWith(4, file)
      expect(wrapper.emitted('saved')).toEqual([[withCopy, true]])
    })

    it('saves an expense without a copy, uploading nothing', async () => {
      await mountDialog({ payment: payment() })
      await wrapper.find('form').trigger('submit')
      await flushPromises()
      expect(updateCashPayment).toHaveBeenCalledOnce()
      expect(uploadCashPaymentBillCopy).not.toHaveBeenCalled()
      expect(removeCashPaymentBillCopy).not.toHaveBeenCalled()
    })

    it('shows the current copy when editing, and can remove it', async () => {
      const withCopy = payment({
        bill_copy: { name: 'rent.pdf', mime: 'application/pdf', size: 8 },
      })
      vi.mocked(updateCashPayment).mockResolvedValue(withCopy)
      vi.mocked(removeCashPaymentBillCopy).mockResolvedValue(payment())
      await mountDialog({ payment: withCopy })
      expect(wrapper.find('[data-field="bill_copy"]').text()).toContain('rent.pdf')

      await wrapper.find('[data-remove-bill-copy]').setValue(true)
      await wrapper.find('form').trigger('submit')
      await flushPromises()
      expect(removeCashPaymentBillCopy).toHaveBeenCalledWith(4)
    })
  })
})
