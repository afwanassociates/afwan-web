import api from '@/lib/api'
import type { Paginated } from '@/types/auth'
import { downloadCsv } from '@/api/reports'
import type {
  EditableType,
  EditRequestItem,
  EditRequestKind,
  EntryHistory,
  EditRequestStage,
  ApprovalItem,
  Expense,
  ExpenseFilters,
  ExpenseTotals,
  ApprovalStatus,
  ApprovalType,
  PendingTotals,
  CashBook,
  CashBookKind,
  CashPayment,
  CashPaymentPayload,
  CashPaymentTotals,
  CashPaymentType,
  CashReceipt,
  CashReceiptPayload,
  CashReceiptTotals,
  CashReceiptType,
  Party,
  PartyLedger,
  PartyPayload,
  PartyPassportGroups,
  PassportRates,
  PaymentReport,
  PaymentReportParams,
  PaymentSummary,
  MonthlyMoney,
  ReceiptPaymentAccount,
  ExpensesByType,
  RateSaveResult,
  PartyTransaction,
  PartyTransactionPayload,
  PartyType,
  PayeeType,
  PaymentMethod,
  ReceiptOptions,
  OwnerLoanBill,
  OwnerLoanBillPayload,
  OwnerLoanReport,
  CashSettings,
  FinanceSummary,
  CashTransfer,
  CashTransferPayload,
  CashTransferTotals,
  TransferDirection,
  ClearanceDetail,
  ClearanceSummary,
  MoveLinePayload,
  PartySettlement,
  PartyBalanceWithRefundable,
  PaymentMove,
  StepAmounts,
  StepDues,
  StepRate,
  StepDuesParams,
  StepKey,
  StepPassport,
  CashSummary,
} from '@/types/accounts'

/** Accounts area: accounts, admin and super_admin. Deleting is admin-only (403 otherwise). */
const BASE = '/api/accounts'

/* ---------- Parties ---------- */

export interface PartyListParams {
  q?: string
  type?: PartyType
  /** 1 = active only, 0 = inactive only; omit for all. */
  is_active?: 0 | 1
  page?: number
  per_page?: number
}

/** Parties with their ledger totals, newest party ID first. */
export async function listParties(params: PartyListParams): Promise<Paginated<Party>> {
  const { data } = await api.get<Paginated<Party>>(`${BASE}/parties`, { params })
  return data
}

/** Up to 20 active parties of a type matching `q` (name, ID, mobile or NID). */
export async function searchParties(type: PartyType, q?: string): Promise<Party[]> {
  const page = await listParties({ type, q: q || undefined, is_active: 1, per_page: 20 })
  return page.data
}

export async function fetchParty(id: number): Promise<Party> {
  const { data } = await api.get<{ data: Party }>(`${BASE}/parties/${id}`)
  return data.data
}

/** 422 with errors.nid_passport when the NID/passport is already used. */
export async function createParty(payload: PartyPayload): Promise<Party> {
  const { data } = await api.post<{ data: Party }>(`${BASE}/parties`, payload)
  return data.data
}

/** Edit or (de)activate. The type and party ID never change. */
export async function updateParty(
  id: number,
  changes: Partial<Omit<PartyPayload, 'type'>> & { is_active?: boolean },
): Promise<Party> {
  const { data } = await api.patch<{ data: Party }>(`${BASE}/parties/${id}`, changes)
  return data.data
}

/**
 * The accounts head only, and only a party or owner with no passports and nothing in accounts
 * (`can_delete`). 422 with code party_has_passports or party_has_accounts otherwise.
 */
export async function deleteParty(id: number): Promise<void> {
  await api.delete(`${BASE}/parties/${id}`)
}

/** The ledger for an optional date range (from/to inclusive, 'YYYY-MM-DD'). */
export async function fetchPartyLedger(
  id: number,
  range: { from?: string; to?: string } = {},
): Promise<PartyLedger> {
  const { data } = await api.get<PartyLedger>(`${BASE}/parties/${id}/ledger`, {
    params: { from: range.from || undefined, to: range.to || undefined },
  })
  return data
}

/* ---------- Hand-entered ledger lines (receivable, refund) ---------- */

export async function createPartyTransaction(
  partyId: number,
  payload: PartyTransactionPayload,
): Promise<PartyTransaction> {
  const { data } = await api.post<{ data: PartyTransaction }>(
    `${BASE}/parties/${partyId}/transactions`,
    payload,
  )
  return data.data
}

export async function updatePartyTransaction(
  id: number,
  payload: PartyTransactionPayload,
): Promise<PartyTransaction> {
  const { data } = await api.patch<{ data: PartyTransaction }>(
    `${BASE}/party-transactions/${id}`,
    payload,
  )
  return data.data
}

export async function deletePartyTransaction(id: number): Promise<void> {
  await api.delete(`${BASE}/party-transactions/${id}`)
}

/* ---------- Cash receipts ---------- */

export interface CashReceiptListParams {
  q?: string
  status?: ApprovalStatus
  from?: string
  to?: string
  party_id?: number
  party_type?: PartyType
  receipt_type?: CashReceiptType
  payment_method?: PaymentMethod
  page?: number
  per_page?: number
}

export type CashReceiptPage = Paginated<CashReceipt> & {
  meta: Paginated<CashReceipt>['meta'] & {
    totals: CashReceiptTotals
    pending: PendingTotals
  }
}

/** One receipt with everything on it (for its print view). */
export async function fetchCashReceipt(id: number): Promise<CashReceipt> {
  const { data } = await api.get<{ data: CashReceipt }>(`${BASE}/cash-receipts/${id}`)
  return data.data
}

/** Receipts, newest first; meta.totals sums every receipt matching the filters. */
export async function listCashReceipts(params: CashReceiptListParams): Promise<CashReceiptPage> {
  const { data } = await api.get<CashReceiptPage>(`${BASE}/cash-receipts`, { params })
  return data
}

export async function createCashReceipt(payload: CashReceiptPayload): Promise<CashReceipt> {
  const { data } = await api.post<{ data: CashReceipt }>(`${BASE}/cash-receipts`, payload)
  return data.data
}

/** The whole form is sent again; the receipt number never changes. */
export async function updateCashReceipt(
  id: number,
  payload: CashReceiptPayload,
): Promise<CashReceipt> {
  const { data } = await api.put<{ data: CashReceipt }>(`${BASE}/cash-receipts/${id}`, payload)
  return data.data
}

export async function deleteCashReceipt(id: number): Promise<void> {
  await api.delete(`${BASE}/cash-receipts/${id}`)
}

/**
 * A party's passports by company, each paid, pending or unpaid. `country_code` keeps one
 * country's; `receipt_id` marks the passports that receipt pays (when editing it).
 */
export async function fetchPartyPassports(
  partyId: number,
  params: { country_code?: string; receipt_id?: number } = {},
): Promise<PartyPassportGroups> {
  const { data } = await api.get<PartyPassportGroups>(`${BASE}/parties/${partyId}/passports`, {
    params,
  })
  return data
}

/** Business types, active countries and the default country for the cash receive form. */
export async function fetchReceiptOptions(): Promise<ReceiptOptions> {
  const { data } = await api.get<{ data: ReceiptOptions }>(`${BASE}/receipt-options`)
  return data.data
}

/* ---------- Cash payments ---------- */

export interface CashPaymentListParams {
  q?: string
  status?: ApprovalStatus
  from?: string
  to?: string
  party_id?: number
  payee_type?: PayeeType
  payment_type?: CashPaymentType
  payment_method?: PaymentMethod
  /** An expense type's key. */
  expense_category?: string
  page?: number
  per_page?: number
}

export type CashPaymentPage = Paginated<CashPayment> & {
  meta: Paginated<CashPayment>['meta'] & {
    totals: CashPaymentTotals
    pending: PendingTotals
  }
}

/** One payment with everything on it (for its print view). */
export async function fetchCashPayment(id: number): Promise<CashPayment> {
  const { data } = await api.get<{ data: CashPayment }>(`${BASE}/cash-payments/${id}`)
  return data.data
}

/** Payments, newest first; meta.totals sums every payment matching the filters. */
export async function listCashPayments(params: CashPaymentListParams): Promise<CashPaymentPage> {
  const { data } = await api.get<CashPaymentPage>(`${BASE}/cash-payments`, { params })
  return data
}

/** 422 on `amount` when it would make cash in hand negative on some day. */
export async function createCashPayment(payload: CashPaymentPayload): Promise<CashPayment> {
  const { data } = await api.post<{ data: CashPayment }>(`${BASE}/cash-payments`, payload)
  return data.data
}

export async function updateCashPayment(
  id: number,
  payload: CashPaymentPayload,
): Promise<CashPayment> {
  const { data } = await api.put<{ data: CashPayment }>(`${BASE}/cash-payments/${id}`, payload)
  return data.data
}

export async function deleteCashPayment(id: number): Promise<void> {
  await api.delete(`${BASE}/cash-payments/${id}`)
}

/* ---------- Cash transfers (cash ↔ bank) ---------- */

export interface CashTransferListParams {
  q?: string
  status?: ApprovalStatus
  from?: string
  to?: string
  direction?: TransferDirection
  page?: number
  per_page?: number
}

export type CashTransferPage = Paginated<CashTransfer> & {
  meta: Paginated<CashTransfer>['meta'] & {
    totals: CashTransferTotals
    pending: PendingTotals
  }
}

/** One deposit or withdrawal with everything on it (for its print view). */
export async function fetchCashTransfer(id: number): Promise<CashTransfer> {
  const { data } = await api.get<{ data: CashTransfer }>(`${BASE}/cash-transfers/${id}`)
  return data.data
}

export async function listCashTransfers(params: CashTransferListParams): Promise<CashTransferPage> {
  const { data } = await api.get<CashTransferPage>(`${BASE}/cash-transfers`, { params })
  return data
}

/** 422 on `amount` when a deposit would take more cash than is in hand. */
export async function createCashTransfer(payload: CashTransferPayload): Promise<CashTransfer> {
  const { data } = await api.post<{ data: CashTransfer }>(`${BASE}/cash-transfers`, payload)
  return data.data
}

export async function updateCashTransfer(
  id: number,
  payload: CashTransferPayload,
): Promise<CashTransfer> {
  const { data } = await api.put<{ data: CashTransfer }>(`${BASE}/cash-transfers/${id}`, payload)
  return data.data
}

export async function deleteCashTransfer(id: number): Promise<void> {
  await api.delete(`${BASE}/cash-transfers/${id}`)
}

/* ---------- Cash book and opening balance ---------- */

/** One book's entries grouped by day (cash in hand by default; "all" for the three together). */
export async function fetchCashBook(
  range: { from?: string; to?: string; book?: CashBookKind } = {},
): Promise<CashBook> {
  const { data } = await api.get<CashBook>(`${BASE}/cash-book`, {
    params: {
      book: range.book && range.book !== 'cash' ? range.book : undefined,
      from: range.from || undefined,
      to: range.to || undefined,
    },
  })
  return data
}

/** Cash Management › Summary: counts per kind in the period, and the money today. */
export async function fetchCashSummary(params: {
  from?: string
  to?: string
}): Promise<CashSummary> {
  const { data } = await api.get<{ data: CashSummary }>(`${BASE}/cash-summary`, {
    params: { from: params.from || undefined, to: params.to || undefined },
  })
  return data.data
}

export async function fetchCashSettings(): Promise<CashSettings> {
  const { data } = await api.get<{ data: CashSettings }>(`${BASE}/cash-settings`)
  return data.data
}

/** Admin only. 422 on opening_date (cash entries before it) or opening_balance (too low). */
/** The money summary for the dashboard: the accounts head, admin and super admin. */
export async function fetchFinanceSummary(): Promise<FinanceSummary> {
  const { data } = await api.get<{ data: FinanceSummary }>('/api/finance/summary')
  return data.data
}

/* ---------- Approval (Prepared → Approved) ---------- */

/** The queue: every pending (or returned) entry, oldest first. */
export async function fetchApprovals(
  status: 'pending' | 'rejected' | 'cancelled' = 'pending',
  type?: ApprovalType,
): Promise<ApprovalItem[]> {
  const { data } = await api.get<{ data: ApprovalItem[] }>(`${BASE}/approvals`, {
    params: { status, type: type || undefined },
  })
  return data.data
}

export interface ApprovalSummary {
  /** Entries waiting: everyone's for an approver, one's own for the accounts team. */
  pending: number
  /** One's own entries returned for correction. */
  returned_mine: number
  is_approver: boolean
  /** Edit requests waiting for the super admin's yes. */
  edit_requested?: number
  /** Edits allowed, not saved yet. */
  edit_allowed?: number
  /** Edited entries waiting for the super admin's approval. */
  edit_submitted?: number
  /** What waits for this user: to decide (super admin) or to edit (the team). */
  edit_todo?: number
  is_super_admin?: boolean
}

/** Counts for the menu badge. */
export async function fetchApprovalSummary(): Promise<ApprovalSummary> {
  const { data } = await api.get<{ data: ApprovalSummary }>(`${BASE}/approvals/summary`)
  return data.data
}

/** 403 with a message (e.g. you prepared it); 422 when cash in hand would go negative. */
export async function approveEntry(type: ApprovalType, id: number): Promise<void> {
  await api.post(`${BASE}/approvals/${type}/${id}/approve`)
}

/** Back to the preparer with a reason. An approved entry: admins only. */
export async function returnEntry(type: ApprovalType, id: number, reason: string): Promise<void> {
  await api.post(`${BASE}/approvals/${type}/${id}/return`, { reason })
}

/* ---------- Edit requests (correcting an approved cash entry) ---------- */

/** Ask the super admin to allow an edit of (or to cancel) an approved receipt, payment or transfer. */
export async function requestEdit(
  type: EditableType,
  id: number,
  reason: string,
  kind: EditRequestKind = 'edit',
): Promise<EditRequestItem> {
  const { data } = await api.post<{ data: EditRequestItem }>(`${BASE}/edit-requests`, {
    type,
    id,
    reason,
    kind,
  })
  return data.data
}

/** An approved cash entry's edits and cancel, with what each changed. */
export async function fetchEntryHistory(type: EditableType, id: number): Promise<EntryHistory> {
  const { data } = await api.get<{ data: EntryHistory }>(`${BASE}/history/${type}/${id}`)
  return data.data
}

/** Open requests: waiting for a yes or allowed (requests), or edited, waiting approval. */
export async function fetchEditRequests(stage: EditRequestStage): Promise<EditRequestItem[]> {
  const { data } = await api.get<{ data: EditRequestItem[] }>(`${BASE}/edit-requests`, {
    params: { stage },
  })
  return data.data
}

/** The super admin's decisions. */
export async function decideEditRequest(
  id: number,
  action: 'grant' | 'approve' | 'decline' | 'return',
  reason?: string,
): Promise<EditRequestItem> {
  const { data } = await api.post<{ data: EditRequestItem }>(
    `${BASE}/edit-requests/${id}/${action}`,
    reason === undefined ? {} : { reason },
  )
  return data.data
}

/** Save the corrected entry (the same data as its edit form) for the super admin's approval. */
export async function submitEntryEdit(
  type: EditableType,
  id: number,
  payload: CashReceiptPayload | CashPaymentPayload | CashTransferPayload,
): Promise<EditRequestItem> {
  const { data } = await api.put<{ data: EditRequestItem }>(`${BASE}/${type}/${id}/edit`, payload)
  return data.data
}

/* ---------- Owner loans ---------- */

/**
 * Loans the company gave owners, with what is returned, settled by bills and outstanding, and
 * the owners' capital. `for_receipt`: the loan return being edited, left out of what waits.
 */
export async function getOwnerLoans(
  params: { party_id?: number; status?: 'open' | 'settled'; for_receipt?: number } = {},
): Promise<OwnerLoanReport> {
  const { data } = await api.get<OwnerLoanReport>(`${BASE}/owner-loans`, { params })
  return data
}

/** The bill form as multipart: the fields, plus the bill copy when one is chosen. */
function billForm(payload: OwnerLoanBillPayload, copy: File | null): FormData {
  const body = new FormData()
  for (const [key, value] of Object.entries(payload)) {
    if (value !== null && value !== undefined) body.append(key, String(value))
  }
  if (copy) body.append('bill_copy', copy)
  return body
}

/** Record a bill the owner paid with the loan, with its copy; it waits for approval. */
export async function createOwnerLoanBill(
  loanId: number,
  payload: OwnerLoanBillPayload,
  copy: File,
): Promise<OwnerLoanBill> {
  const { data } = await api.post<{ data: OwnerLoanBill }>(
    `${BASE}/owner-loans/${loanId}/bills`,
    billForm(payload, copy),
  )
  return data.data
}

/** Edit a waiting or returned bill; a new copy replaces the old one. */
export async function updateOwnerLoanBill(
  id: number,
  payload: OwnerLoanBillPayload,
  copy: File | null,
): Promise<OwnerLoanBill> {
  const { data } = await api.post<{ data: OwnerLoanBill }>(
    `${BASE}/owner-loan-bills/${id}`,
    billForm(payload, copy),
  )
  return data.data
}

export async function deleteOwnerLoanBill(id: number): Promise<void> {
  await api.delete(`${BASE}/owner-loan-bills/${id}`)
}

/** The bill copy as a Blob (cookies are sent: the axios client uses withCredentials). */
export async function fetchOwnerLoanBillCopy(id: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`${BASE}/owner-loan-bills/${id}/copy`, {
    responseType: 'blob',
  })
  return data
}

/** Upload (or replace) an expense payment's bill copy (user, 2026-12-24). */
export async function uploadCashPaymentBillCopy(id: number, copy: File): Promise<CashPayment> {
  const body = new FormData()
  body.append('copy', copy)
  const { data } = await api.post<{ data: CashPayment }>(
    `${BASE}/cash-payments/${id}/bill-copy`,
    body,
  )
  return data.data
}

/** Remove an expense payment's bill copy. */
export async function removeCashPaymentBillCopy(id: number): Promise<CashPayment> {
  const { data } = await api.delete<{ data: CashPayment }>(`${BASE}/cash-payments/${id}/bill-copy`)
  return data.data
}

/** An expense payment's bill copy as a Blob. */
export async function fetchCashPaymentBillCopy(id: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`${BASE}/cash-payments/${id}/bill-copy`, {
    responseType: 'blob',
  })
  return data
}

/* ---------- Expenses ---------- */

/** What the company spent (expense payments and approved owner loan bills), newest first. */
export async function listExpenses(
  filters: ExpenseFilters,
): Promise<Paginated<Expense> & { meta: { totals: ExpenseTotals } }> {
  const { data } = await api.get<Paginated<Expense> & { meta: { totals: ExpenseTotals } }>(
    `${BASE}/expenses`,
    { params: filters },
  )
  return data
}

/** Downloads every matching expense as CSV. Returns the file name. */
export function downloadExpensesCsv(
  filters: Omit<ExpenseFilters, 'page' | 'per_page'>,
): Promise<string> {
  return downloadCsv(`${BASE}/expenses`, filters, 'expenses')
}

/** The payment report: every passport with its payment status and receipts (accounts head, super admin). */
export async function fetchPaymentReport(params: PaymentReportParams): Promise<PaymentReport> {
  const { data } = await api.get<PaymentReport>('/api/payment-report', {
    // The API takes 1, not "true".
    params: { ...params, brief: params.brief ? 1 : undefined },
  })
  return data
}

/** Dashboard chart: money in and out for each of the last 12 months. */
export async function fetchMonthlyMoney(): Promise<MonthlyMoney[]> {
  const { data } = await api.get<{ data: MonthlyMoney[] }>('/api/finance/monthly')
  return data.data
}

/** Dashboard chart: expenses by type in a date range (empty: all dates). */
export async function fetchExpensesByType(range: {
  from?: string
  to?: string
}): Promise<ExpensesByType> {
  const { data } = await api.get<{ data: ExpensesByType }>('/api/finance/expenses', {
    params: { from: range.from || undefined, to: range.to || undefined },
  })
  return data.data
}

/** Payment Report › Summary › Receipt & Payment Account, for a date range (empty: all dates). */
export async function fetchReceiptPaymentAccount(range: {
  from?: string
  to?: string
}): Promise<ReceiptPaymentAccount> {
  const { data } = await api.get<{ data: ReceiptPaymentAccount }>(
    '/api/payment-report/receipt-payment',
    { params: { from: range.from || undefined, to: range.to || undefined } },
  )
  return data.data
}

/** Payment Report › Summary: received, paid and remaining by cash, bank and mobile banking. */
export async function fetchPaymentSummary(range: {
  from?: string
  to?: string
}): Promise<PaymentSummary> {
  const { data } = await api.get<{ data: PaymentSummary }>('/api/payment-report/summary', {
    params: { from: range.from || undefined, to: range.to || undefined },
  })
  return data.data
}

/** Company rates and reference rates (accounts head and super admin read them). */
export async function fetchPassportRates(): Promise<PassportRates> {
  const { data } = await api.get<PassportRates>('/api/payment-report/rates')
  return data
}

/** A company's standard rate (null removes it). Accounts head only. */
export async function saveCompanyRate(
  companyId: number,
  rate: number | null,
  updateExisting: boolean,
): Promise<RateSaveResult> {
  const { data } = await api.put<RateSaveResult>(
    `/api/payment-report/rates/companies/${companyId}`,
    {
      rate,
      update_existing: updateExisting,
    },
  )
  return data
}

/** A reference's own rate for a company (null removes it). Accounts head only. */
export async function saveReferenceRate(
  partyId: number,
  companyId: number,
  rate: number | null,
  updateExisting: boolean,
): Promise<RateSaveResult> {
  const { data } = await api.put<RateSaveResult>('/api/payment-report/rates/references', {
    party_id: partyId,
    company_id: companyId,
    rate,
    update_existing: updateExisting,
  })
  return data
}

/** Every reference's passport step payment (Party Rates, user 2026-12-10). */
export async function fetchStepRates(): Promise<StepRate[]> {
  const { data } = await api.get<{ data: StepRate[] }>('/api/payment-report/step-rates')
  return data.data
}

/**
 * Set a reference's passport step payment for one company, or for all its companies (companyId
 * null). Null steps remove it: the company then follows the all-companies amounts, or the whole
 * price is due at once. With updateExisting, its passports already returned take the new charge.
 */
export async function saveStepRates(
  partyId: number,
  companyId: number | null,
  steps: StepAmounts | null,
  updateExisting: boolean,
): Promise<{ returned: number }> {
  const { data } = await api.put<{ returned: number }>('/api/payment-report/step-rates', {
    party_id: partyId,
    company_id: companyId,
    steps,
    update_existing: updateExisting,
  })
  return data
}

/** The medical slip charge every reference pays per slip (user, 2026-12-31). */
export async function fetchSlipCharge(): Promise<number> {
  const { data } = await api.get<{ slip_charge: number }>('/api/payment-report/slip-charge')
  return data.slip_charge
}

/** Change the medical slip charge: for slips issued from now on (old ones keep theirs). */
export async function saveSlipCharge(amount: number): Promise<number> {
  const { data } = await api.put<{ slip_charge: number }>('/api/payment-report/slip-charge', {
    amount,
  })
  return data.slip_charge
}

/** Step payments by reference and company (user, 2026-12-10, the agent sheet). */
export async function fetchStepDues(params: StepDuesParams = {}): Promise<StepDues> {
  const { data } = await api.get<StepDues>('/api/payment-report/steps', { params })
  return data
}

/** The passports behind one count of the step report: a reference and company's, at a step. */
export async function fetchStepPassports(params: {
  reference_id: number
  company_id: number
  step: StepKey
}): Promise<StepPassport[]> {
  const { data } = await api.get<{ data: StepPassport[] }>('/api/payment-report/steps/passports', {
    params,
  })
  return data.data
}

/* ---------- Settling a party's passports (user, 2026-12-10) ---------- */

/** The party's passports with their money, its payment moves and clearances. */
export async function fetchPartySettlement(partyId: number): Promise<PartySettlement> {
  const { data } = await api.get<PartySettlement>(`${BASE}/parties/${partyId}/settlement`)
  return data
}

/** The party's balance and what may be refunded to it (minus this payment, when editing). */
export async function fetchPartyBalance(
  partyId: number,
  exceptPaymentId?: number,
): Promise<PartyBalanceWithRefundable> {
  const { data } = await api.get<{ data: PartyBalanceWithRefundable }>(
    `${BASE}/parties/${partyId}/balance`,
    { params: exceptPaymentId ? { except_payment_id: exceptPaymentId } : {} },
  )
  return data.data
}

/** Move paid money between the party's passports (pending until approved). */
export async function createPaymentMove(
  partyId: number,
  payload: { date: string; note: string | null; lines: MoveLinePayload[] },
): Promise<PaymentMove> {
  const { data } = await api.post<{ data: PaymentMove }>(
    `${BASE}/parties/${partyId}/payment-moves`,
    payload,
  )
  return data.data
}

export async function deletePaymentMove(id: number): Promise<void> {
  await api.delete(`${BASE}/payment-moves/${id}`)
}

export async function fetchPaymentMove(id: number): Promise<PaymentMove> {
  const { data } = await api.get<{ data: PaymentMove }>(`${BASE}/payment-moves/${id}`)
  return data.data
}

/** Clear passports, with the money moved to pay them off (pending until approved). */
export async function createClearance(
  partyId: number,
  payload: { date: string; note: string | null; passport_ids: number[]; moves: MoveLinePayload[] },
): Promise<ClearanceSummary> {
  const { data } = await api.post<{ data: ClearanceSummary }>(
    `${BASE}/parties/${partyId}/clearances`,
    payload,
  )
  return data.data
}

export async function deleteClearance(id: number): Promise<void> {
  await api.delete(`${BASE}/clearances/${id}`)
}

export async function fetchClearance(id: number): Promise<ClearanceDetail> {
  const { data } = await api.get<{ data: ClearanceDetail }>(`${BASE}/clearances/${id}`)
  return data.data
}

/** The super admin cancels an approved payment move or clearance. */
export async function cancelSettlementEntry(
  type: 'payment-moves' | 'clearances',
  id: number,
  reason: string,
): Promise<void> {
  await api.post(`${BASE}/approvals/${type}/${id}/cancel`, { reason })
}
