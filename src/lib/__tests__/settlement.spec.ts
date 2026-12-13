import { describe, expect, it } from 'vitest'
import { balanceText, payOffLines, splitCapped } from '../settlement'
import { formatMoney } from '../accounts'
import { makeSettlementPassport, sixPassports } from '@/test/settlement'

describe('splitCapped', () => {
  it('shares equally, the rounding to the largest', () => {
    expect(splitCapped(100, [50, 50, 50])).toEqual({ shares: [33.33, 33.33, 33.34], left: 0 })
  })

  it('gives no one more than its cap, the rest to the others', () => {
    expect(splitCapped(100, [10, 100, 100])).toEqual({ shares: [10, 45, 45], left: 0 })
  })

  it('says what could not be placed', () => {
    expect(splitCapped(100, [20, 30])).toEqual({ shares: [20, 30], left: 50 })
    expect(splitCapped(100, [])).toEqual({ shares: [], left: 100 })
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
    expect(out.map((l) => l.passport_entry_id)).toEqual([3, 4, 5, 6])
    expect(out.reduce((sum, l) => sum + l.amount, 0)).toBeCloseTo(-33333.34, 2)
    expect(out.every((l) => Math.abs(l.amount + 8333.33) < 0.02)).toBe(true)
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
