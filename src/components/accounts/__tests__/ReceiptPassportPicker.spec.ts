import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ReceiptPassportPicker, { type PassportSelection } from '../ReceiptPassportPicker.vue'
import { fetchPartyPassports } from '@/api/accounts'
import type { PartyPassport } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchPartyPassports: vi.fn() }))

const passport = (id: number, state: Partial<PartyPassport>): PartyPassport => ({
  id,
  entry_no: id,
  passport_name: `PERSON ${id}`,
  passport_number: `A${id}`,
  country_code: 'BD',
  stage: null,
  is_deleted: false,
  status: 'unpaid',
  receipts: [],
  on_this_receipt: false,
  can_tick: true,
  price: 45000,
  price_source: 'company',
  paid: 0,
  due: 45000,
  ...state,
})

let wrapper: VueWrapper

async function mountPicker(order?: number[], extra: PartyPassport[] = []) {
  const rows = [
    passport(21, {}),
    // Party rate 40,000, 10,000 paid on a part payment.
    passport(22, {
      status: 'part_paid',
      price: 40000,
      price_source: 'reference',
      paid: 10000,
      due: 30000,
    }),
    // No standard or party rate yet.
    passport(23, { can_tick: false, price: null, price_source: null, due: null }),
    // Returned to its owner: hidden until asked, never ticked, not counted.
    passport(24, { stage: 'Returned', is_returned: true, can_tick: false }),
  ]
  const passports = [...(order ? order.map((n) => rows.find((r) => r.id === n)!) : rows), ...extra]
  vi.mocked(fetchPartyPassports).mockResolvedValue({
    data: [
      {
        company: { id: 1, name: 'Top Glove', country_code: 'MY' },
        counts: { total: 3, paid: 0, pending: 0, part_paid: 1, unpaid: 2 },
        passports,
      },
    ],
    meta: { counts: { total: 3, paid: 0, pending: 0, part_paid: 1, unpaid: 2 } },
  })
  let selection: PassportSelection = {}
  wrapper = mount(ReceiptPassportPicker, {
    props: {
      modelValue: selection,
      'onUpdate:modelValue': (value: PassportSelection) => {
        selection = value
        void wrapper.setProps({ modelValue: value })
      },
      partyId: 7,
      countryCode: 'MY',
      receiptId: null,
      errors: {},
    },
  })
  await flushPromises()
  return () => selection
}

const box = (id: number) => wrapper.get(`[data-passport="${id}"] input[type="checkbox"]`)

afterEach(() => wrapper.unmount())

describe('ReceiptPassportPicker', () => {
  it('shows each price (no amount per passport), and blocks a passport without a price', async () => {
    await mountPicker()

    expect(wrapper.get('[data-passport="21"] [data-price]').text()).toContain('45,000.00')
    expect(wrapper.get('[data-passport="21"] [data-price]').text()).toContain('standard rate')
    expect(wrapper.get('[data-passport="22"] [data-price]').text()).toContain('party rate')
    // Money is shown per party, not per passport (user, 2026-12-06).
    expect(wrapper.find('[data-passport="22"] [data-due]').exists()).toBe(false)
    expect(wrapper.get('[data-passport="23"] [data-status]').text()).toBe('No visa price')
    expect(box(23).attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-no-price]').text()).toContain('1 passport has no visa price')
  })

  it('hides returned passports until asked, then shows them last as not payable', async () => {
    await mountPicker()

    expect(wrapper.find('[data-passport="24"]').exists()).toBe(false)
    expect(wrapper.get('[data-counts]').text()).toContain('1 returned')
    // Not mistaken for a passport waiting for a price.
    expect(wrapper.get('[data-no-price]').text()).toMatch(/^1 passport has/)

    const toggle = wrapper.get('[data-toggle-returned]')
    expect(toggle.text()).toBe('Show 1 returned passport (not payable)')
    await toggle.trigger('click')
    expect(wrapper.get('[data-passport="24"] [data-status]').text()).toBe('Returned: not payable')
    expect(box(24).attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('[data-passport]').map((li) => li.attributes('data-passport'))).toEqual([
      '21',
      '22',
      '23',
      '24',
    ])
    await toggle.trigger('click')
    expect(wrapper.find('[data-passport="24"]').exists()).toBe(false)
  })

  it('ticks part-paid passports on a new receipt and keeps them ticked', async () => {
    const partPaid = passport(30, {
      status: 'part_paid',
      receipts: [{ id: 5, receipt_no: 'CR-2026-0050', is_full_payment: false, is_approved: true }],
      paid: 25000,
      due: 20000,
      must_include: true,
    })
    const selection = await mountPicker(undefined, [partPaid])

    // Ticked from the start, first in the list, with its due as the amount.
    expect(selection()[1]).toEqual({ passportIds: [30], amount: '20000.00', fullPayment: false })
    expect(wrapper.findAll('[data-passport]')[0]!.attributes('data-passport')).toBe('30')
    expect(box(30).attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-passport="30"] [data-status]').text()).toBe('Part paid · included')
    expect(wrapper.get('[data-passport="30"] [data-receipts]').text()).toBe(
      'Receipts: CR-2026-0050',
    )
    expect(wrapper.get('[data-part-paid-note]').text()).toContain(
      'stay on every receipt until they are paid off',
    )

    // Ticking and unticking the others never drops it.
    await box(21).setValue(true)
    expect(selection()[1]!.passportIds.sort()).toEqual([21, 30])
    await wrapper.get('[data-tick-all]').setValue(true)
    expect(selection()[1]!.passportIds.sort()).toEqual([21, 22, 30])
    await wrapper.get('[data-tick-all]').setValue(false)
    expect(selection()[1]!.passportIds).toEqual([30])
  })

  it('keeps the badge short and lists many receipts on their own line', async () => {
    const receipts = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      id: n,
      receipt_no: `CR-2026-000${n}`,
      is_full_payment: false,
      is_approved: true,
    }))
    await mountPicker(undefined, [
      passport(31, { status: 'part_paid', receipts, paid: 10000, due: 35000, must_include: true }),
    ])

    expect(wrapper.get('[data-passport="31"] [data-status]').text()).toBe('Part paid · included')
    const line = wrapper.get('[data-passport="31"] [data-receipts]')
    expect(line.text()).toBe('Receipts: CR-2026-0001, CR-2026-0002 +5 more')
    expect(line.attributes('title')).toBe(receipts.map((r) => r.receipt_no).join(', '))
  })

  it('puts the passports that can be ticked at the top', async () => {
    await mountPicker([24, 23, 22, 21])
    await wrapper.get('[data-toggle-returned]').trigger('click')

    expect(wrapper.findAll('[data-passport]').map((li) => li.attributes('data-passport'))).toEqual([
      '21',
      '22',
      '23',
      '24',
    ])
  })

  it('suggests the ticked dues as the amount until one is typed', async () => {
    const selection = await mountPicker()

    await box(21).setValue(true)
    await box(22).setValue(true)
    expect(selection()[1]!.amount).toBe('75000.00')
    expect(wrapper.get('[data-ticked-due]').text()).toContain('75,000.00')

    // A typed amount stays when more passports are ticked or unticked.
    await wrapper.get('[data-total-input]').setValue('50000')
    expect(selection()[1]!.amount).toBe('50000.00')
    // Unticking #22 leaves 50,000 for #21, which owes 45,000: warned, not lost.
    await box(22).setValue(false)
    expect(selection()[1]!.amount).toBe('50000.00')
    expect(wrapper.get('[data-over-due]').text()).toContain('More than the ticked passports owe')
  })

  it('takes only what is due now from a passport with steps to come, never a full payment', async () => {
    // Step payments: price 8,00,000; Fit done, so 1,00,000 is due now.
    const selection = await mountPicker(undefined, [
      passport(25, {
        stage: 'Calling',
        price: 800000,
        price_source: 'reference',
        due: 100000,
        due_total: 800000,
        step: 'Fit',
      }),
    ])
    expect(wrapper.get('[data-passport="25"] [data-due-now]').text()).toBe(
      'Due now ৳ 1,00,000.00 · Fit',
    )
    expect(wrapper.find('[data-passport="21"] [data-due-now]').exists()).toBe(false)

    await box(21).setValue(true)
    await wrapper.get('[data-full]').setValue(true)
    expect(selection()[1]!.fullPayment).toBe(true)

    // Ticking #25 turns it back into a part payment of what is due now.
    await box(25).setValue(true)
    await flushPromises()
    expect(selection()[1]!.fullPayment).toBe(false)
    expect((wrapper.get('[data-full]').element as HTMLInputElement).disabled).toBe(true)
    expect(wrapper.find('[data-steps-to-come]').exists()).toBe(true)
    expect(selection()[1]!.amount).toBe('145000.00')
  })
})
