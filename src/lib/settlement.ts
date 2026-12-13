import type { MoveLinePayload, SettlementPassport } from '@/types/accounts'

/**
 * Settling a party's passports (user, 2026-12-10): helpers shared by the payment move and
 * clearance dialogs.
 */

const cents = (value: number) => Math.round(value * 100)

/**
 * Share `amount` equally over `caps` (each gets no more than its cap; what one cannot take goes
 * to the others), in cents: smallest caps first, the rounding to the largest. Returns the
 * shares in the same order, and what could not be placed (more than all caps).
 */
export function splitCapped(amount: number, caps: number[]): { shares: number[]; left: number } {
  const order = caps.map((_, i) => i).sort((a, b) => caps[a]! - caps[b]! || a - b)
  const shares = new Array<number>(caps.length).fill(0)
  let left = cents(amount)
  order.forEach((i, k) => {
    const even = Math.floor(left / (order.length - k))
    const take = Math.min(even, cents(caps[i]!))
    shares[i] = take
    left -= take
  })
  for (const i of [...order].reverse()) {
    if (left <= 0) break
    const add = Math.min(left, cents(caps[i]!) - shares[i]!)
    shares[i]! += add
    left -= add
  }
  return { shares: shares.map((c) => c / 100), left: left / 100 }
}

/** The move lines that pay off `targets` (their balance) from `sources`, shared equally. */
export function payOffLines(
  targets: SettlementPassport[],
  sources: SettlementPassport[],
): { lines: MoveLinePayload[]; needed: number; missing: number } {
  const owed = targets.filter((p) => (p.balance ?? 0) > 0.004)
  const needed = owed.reduce((sum, p) => sum + (p.balance ?? 0), 0)
  if (needed <= 0.004) return { lines: [], needed: 0, missing: 0 }
  const { shares, left } = splitCapped(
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
