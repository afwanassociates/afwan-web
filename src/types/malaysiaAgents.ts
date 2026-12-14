/** Malaysia agents (afwan-api App\Models\MalaysiaAgent): the accounts team's list, paid by cash payments. */

/** The short shape embedded in payments and the dropdown. */
export interface MalaysiaAgentSummary {
  id: number
  /** MA-001 */
  code: string
  name: string
  phone: string | null
}

/** An agent on the Malaysia Agents page. */
export interface MalaysiaAgent extends MalaysiaAgentSummary {
  address: string | null
  notes: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface MalaysiaAgentPayload {
  name: string
  phone: string | null
  address: string | null
  notes: string | null
}

/** Paid totals (no rate, so no due). */
export interface MalaysiaAgentMoneyCards {
  total_paid: number
  paid_count: number
  pending_amount: number
  pending_count: number
}

/** A row of Malaysia Agent Payments. */
export interface MalaysiaAgentPaymentsRow extends MalaysiaAgentSummary, MalaysiaAgentMoneyCards {
  is_active: boolean
}
