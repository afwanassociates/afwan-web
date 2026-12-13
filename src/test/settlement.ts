import type { SettlementPassport } from '@/types/accounts'

/** A passport on a party's settlement list (in process, paid nothing, no step amounts). */
export function makeSettlementPassport(
  overrides: Partial<SettlementPassport> = {},
): SettlementPassport {
  const id = overrides.id ?? 1
  // No step amounts: what is owed now is the whole cost.
  const owed = overrides.cost !== undefined ? overrides.cost : 50000
  const paid = overrides.paid ?? 0
  return {
    id,
    entry_no: id,
    passport_name: `Worker ${id}`,
    passport_number: `A${id}`,
    company: { id: 1, name: 'Al Noor', country_code: 'MY' },
    is_returned: false,
    is_done: false,
    reached: null,
    stage_label: 'Medical',
    price: 50000,
    return_charge: null,
    cost: 50000,
    paid: 0,
    moved: 0,
    refunded: 0,
    balance: 50000,
    owed_now: owed,
    due_now: owed === null ? null : Math.round((owed - paid) * 100) / 100,
    waiting: false,
    full_marked: false,
    cleared: null,
    open_clearance: null,
    can_give: 0,
    can_take: 50000,
    clear_state: 'blocked',
    clear_blocked: 'Flight is not done yet.',
    ...overrides,
  }
}

/**
 * The real case (user, 2026-12-10): ৳ 2,00,000 received for 6 passports, shared equally
 * (৳ 33,333.33 each, the last ৳ 33,333.35). #1 and #2 have flown, at ৳ 50,000 each; the
 * others are at their medical.
 */
export function sixPassports(): SettlementPassport[] {
  return [1, 2, 3, 4, 5, 6].map((id) => {
    const paid = id === 6 ? 33333.35 : 33333.33
    const done = id <= 2
    return makeSettlementPassport({
      id,
      paid,
      balance: 50000 - paid,
      is_done: done,
      reached: done ? 'flight' : 'medical',
      stage_label: done ? 'Flight done' : 'Medical',
      can_give: paid,
      can_take: 50000 - paid,
      clear_state: done ? 'short' : 'blocked',
      clear_blocked: done ? null : 'Flight is not done yet.',
    })
  })
}
