import { describe, expect, it } from 'vitest'
import { balanceText, fillInOrder, payOffLines } from '../settlement'
import { formatMoney } from '../accounts'
import { makeSettlementPassport, sixPassports } from '@/test/settlement'

describe('fillInOrder', () => {
  it('fills the first up to its cap, then the next', () => {
    expect(fillInOrder(100, [50, 30, 50])).toEqual({ shares: [50, 30, 20], left: 0 })
    expect(fillInOrder(40, [50, 50])).toEqual({ shares: [40, 0], left: 0 })
  })

  it('says what could not be placed', () => {
    expect(fillInOrder(100, [20, 30])).toEqual({ shares: [20, 30], left: 50 })
    expect(fillInOrder(100, [])).toEqual({ shares: [], left: 100 })
  })
})

describe('payOffLines', () => {
  it('pays the two Visa done passports from the other four (the ৳ 2,00,000 receipt)', () => {
    const all = sixPassports()
    const { lines, needed, missing } = payOffLines(all.slice(0, 2), all.slice(2))

    expect(needed).toBe(33333.34)
    expect(missing).toBe(0)
    expect(lines.slice(0, 2)).toEqual([
      { passport_entry_id: 1, amount: 16666.67 },
      { passport_entry_id: 2, amount: 16666.67 },
    ])
    const out = lines.slice(2)
    // In order: the first gives all it has, the last only what is still needed.
    expect(out[0]!.passport_entry_id).toBe(3)
    expect(out[0]!.amount).toBe(-all[2]!.can_give)
    expect(out.reduce((sum, l) => sum + l.amount, 0)).toBeCloseTo(-33333.34, 2)
  })

  it('needs nothing for settled passports, and says what is missing', () => {
    const settled = makeSettlementPassport({ balance: 0, can_take: 0 })
    expect(payOffLines([settled], [])).toEqual({ lines: [], needed: 0, missing: 0 })

    const owes = makeSettlementPassport({ id: 2, balance: 1000 })
    const giver = makeSettlementPassport({ id: 3, can_give: 400 })
    expect(payOffLines([owes], [giver])).toEqual({
      lines: [
        { passport_entry_id: 2, amount: 1000 },
        { passport_entry_id: 3, amount: -400 },
      ],
      needed: 1000,
      missing: 600,
    })
  })
})

describe('balanceText', () => {
  it('says what is left', () => {
    const text = (balance: number | null) =>
      balanceText(makeSettlementPassport({ balance }), formatMoney)
    expect(text(1000)).toBe('Owes ৳ 1,000.00')
    expect(text(-250)).toBe('৳ 250.00 extra')
    expect(text(0)).toBe('Settled')
    expect(text(null)).toBe('No price')
  })
})
