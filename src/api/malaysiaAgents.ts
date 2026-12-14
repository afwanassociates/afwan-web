import api from '@/lib/api'
import type { CashPayment } from '@/types/accounts'
import type {
  MalaysiaAgent,
  MalaysiaAgentMoneyCards,
  MalaysiaAgentPayload,
  MalaysiaAgentPaymentsRow,
  MalaysiaAgentSummary,
} from '@/types/malaysiaAgents'

/* ---------- The list (the accounts team) ---------- */

const LIST = '/api/accounts/malaysia-agents'

export async function listMalaysiaAgents(
  params: { q?: string; is_active?: 0 | 1 } = {},
): Promise<MalaysiaAgent[]> {
  const { data } = await api.get<{ data: MalaysiaAgent[] }>(LIST, { params })
  return data.data
}

export async function createMalaysiaAgent(payload: MalaysiaAgentPayload): Promise<MalaysiaAgent> {
  const { data } = await api.post<{ data: MalaysiaAgent }>(LIST, payload)
  return data.data
}

export async function updateMalaysiaAgent(
  id: number,
  changes: Partial<MalaysiaAgentPayload> & { is_active?: boolean },
): Promise<MalaysiaAgent> {
  const { data } = await api.patch<{ data: MalaysiaAgent }>(`${LIST}/${id}`, changes)
  return data.data
}

/** Up to 20 active agents (the cash payment dropdown). */
export async function searchMalaysiaAgents(q?: string): Promise<MalaysiaAgentSummary[]> {
  const { data } = await api.get<{ data: MalaysiaAgentSummary[] }>('/api/malaysia-agents/lookup', {
    params: { q: q || undefined },
  })
  return data.data
}

/* ---------- Malaysia Agent Payments (read-only) ---------- */

const PAYMENTS = '/api/accounts/malaysia-agent-payments'

export async function listMalaysiaAgentPayments(): Promise<MalaysiaAgentPaymentsRow[]> {
  const { data } = await api.get<{ data: MalaysiaAgentPaymentsRow[] }>(PAYMENTS)
  return data.data
}

export interface MalaysiaAgentLedger extends MalaysiaAgentMoneyCards {
  agent: MalaysiaAgentSummary & { is_active: boolean; address: string | null }
  payments: (CashPayment & { running_total: number })[]
  pending_payments: CashPayment[]
}

export async function fetchMalaysiaAgentLedger(id: number): Promise<MalaysiaAgentLedger> {
  const { data } = await api.get<{ data: MalaysiaAgentLedger }>(`${PAYMENTS}/${id}`)
  return data.data
}
