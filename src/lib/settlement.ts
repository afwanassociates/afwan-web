import type { MoveLinePayload, SettlementPassport } from '@/types/accounts'

/**
 * Settling a party's passports (user, 2026-12-10): helpers shared by the payment move and
 * clearance dialogs.
 */

const cents = (value: number) => Math.round(value * 100)

/**
 * Take `amount` from `caps` in order: the first up to its cap, then the next (no equal split:
 * user, 2026-12-19). Returns the parts in the same order, and what could not be placed.
 */
export function fillInOrder(amount: number, caps: number[]): { shares: number[]; left: number } {
  let left = cents(amount)
  const shares = caps.map((cap) => {
    const take = Math.min(left, cents(cap))
    left -= take
    return take / 100
  })
  return { shares, left: left / 100 }
}

/** The move lines that pay off `targets` (their balance) from `sources`, in order. */
export function payOffLines(
  targets: SettlementPassport[],
  sources: SettlementPassport[],
): { lines: MoveLinePayload[]; needed: number; missing: number } {
  const owed = targets.filter((p) => (p.balance ?? 0) > 0.004)
  const needed = owed.reduce((sum, p) => sum + (p.balance ?? 0), 0)
  if (needed <= 0.004) return { lines: [], needed: 0, missing: 0 }
  const { shares, left } = fillInOrder(
    needed,
    sources.map((p) => p.can_give),
  )
  return {
    lines: [
      ...owed.map((p) => ({ passport_entry_id: p.id, amount: p.balance ?? 0 })),
      ...sources
        .map((p, i) => ({ passport_entry_id: p.id, amount: -shares[i]! }))
        .filter((l) => l.amount < 0),
    ],
    needed: Math.round(needed * 100) / 100,
    missing: left,
  }
}

/** "Owes ৳ 10,000.00", "৳ 12,000.00 extra (refund or move)", "Settled". */
export function balanceText(p: SettlementPassport, money: (v: number) => string): string {
  if (p.balance === null) return 'No price'
  if (p.balance > 0.004) return `Owes ৳ ${money(p.balance)}`
  if (p.balance < -0.004) return `৳ ${money(-p.balance)} extra`
  return 'Settled'
}
