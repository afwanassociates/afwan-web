import api from '@/lib/api'
import type {
  BankLedger,
  CompanyBankAccount,
  CompanyBankAccountPayload,
  CompanyBankAccountSummary,
  LastBankDetails,
  OutsideBankAccount,
  OutsideBankLedger,
} from '@/types/bankAccounts'

/**
 * Our bank accounts (user, 2026-12-14): the accounts head's list, the dropdown of active ones on
 * a bank payment or receipt, and the other side's bank from last time.
 */
const BASE = '/api/accounts/bank-accounts'

export async function listBankAccounts(): Promise<CompanyBankAccount[]> {
  const { data } = await api.get<{ data: CompanyBankAccount[] }>(BASE)
  return data.data
}

export async function createBankAccount(
  payload: CompanyBankAccountPayload,
): Promise<CompanyBankAccount> {
  const { data } = await api.post<{ data: CompanyBankAccount }>(BASE, payload)
  return data.data
}

export async function updateBankAccount(
  id: number,
  payload: CompanyBankAccountPayload,
): Promise<CompanyBankAccount> {
  const { data } = await api.patch<{ data: CompanyBankAccount }>(`${BASE}/${id}`, payload)
  return data.data
}

/** One account's ledger: approved money in and out, with the running and final balance. */
export async function fetchBankLedger(id: number): Promise<BankLedger> {
  const { data } = await api.get<{ data: BankLedger }>(`${BASE}/${id}/ledger`)
  return data.data
}

/** The outside bank accounts we dealt with (not ours), newest first. */
export async function listOutsideBanks(): Promise<OutsideBankAccount[]> {
  const { data } = await api.get<{ data: OutsideBankAccount[] }>(`${BASE}/outside`)
  return data.data
}

/** One outside bank account's ledger: money in from it, money out to it. */
export async function fetchOutsideBankLedger(number: string): Promise<OutsideBankLedger> {
  const { data } = await api.get<{ data: OutsideBankLedger }>(
    `${BASE}/outside/${encodeURIComponent(number)}/ledger`,
  )
  return data.data
}

/** The active accounts, for the payment and receipt forms. */
export async function lookupBankAccounts(): Promise<CompanyBankAccountSummary[]> {
  const { data } = await api.get<{ data: CompanyBankAccountSummary[] }>(`${BASE}/lookup`)
  return data.data
}

export type LastBankParams =
  | { for: 'receipt'; party_id: number }
  | {
      for: 'payment'
      payee_type: string
      party_id?: number
      recruitment_agent_id?: number
      malaysia_agent_id?: number
      payee_name?: string
    }

/** The receiver's (payment) or sender's (receipt) bank from that payee's last bank entry. */
export async function fetchLastBank(params: LastBankParams): Promise<LastBankDetails | null> {
  const { data } = await api.get<{ data: LastBankDetails | null }>('/api/accounts/last-bank', {
    params,
  })
  return data.data
}
