import type { CompanyBankAccountSummary } from '@/types/bankAccounts'
import type { ReferenceSummary } from '@/types/passport'
import type { AgentSummary } from '@/types/agents'
import type { MalaysiaAgentSummary } from '@/types/malaysiaAgents'
/** Types matching the afwan-api accounts contract (/api/accounts/…). */

import type { CountryOption, CountrySummary } from '@/types/country'

/* ---------- Approval (Prepared → Approved) ---------- */

/**
 * Only approved entries count in the cash book, cash in hand and ledgers. A cancelled entry (an
 * approved one cancelled with the super admin's approval) is kept on record but never counts.
 */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

/** What the current user may do with an entry (decided by the API). */
export interface EntryPermissions {
  /** An approved cash entry: ask the super admin to allow an edit. */
  request_edit?: boolean
  /** An approved cash entry: ask the super admin to cancel it. */
  request_cancel?: boolean
  /** The super admin allowed an edit: save the corrected entry for approval. */
  submit_edit?: boolean
  update: boolean
  delete: boolean
  approve: boolean
  send_back: boolean
}

/* ---------- Edit requests (correcting an approved cash entry) ---------- */

/**
 * Requested (waits for the super admin) → granted (the team may edit) → submitted (the edit
 * waits for the super admin's approval) → approved (it replaced the entry); or declined.
 */
export type EditRequestStatus = 'requested' | 'granted' | 'submitted' | 'approved' | 'declined'

/** An edit (correct the entry) or a cancel (take it out of the books, keep it on record). */
export type EditRequestKind = 'edit' | 'cancel'

/** The open edit request of a cash receipt, payment or transfer. */
export interface EntryEditRequestSummary {
  id: number
  kind: EditRequestKind
  status: EditRequestStatus
  status_label: string
  reason: string
  /** Why the super admin sent the edit back to be fixed. */
  return_reason: string | null
}

/** The entries that may be corrected after approval. */
export type EditableType = 'cash-receipts' | 'cash-payments' | 'cash-transfers'

/** The Approvals page tabs of edit requests. */
export type EditRequestStage = 'requests' | 'approval'

/** One row of the edit request tabs. */
export interface EditRequestItem {
  id: number
  kind: EditRequestKind
  status: EditRequestStatus
  status_label: string
  reason: string
  requested_by: string | null
  requested_at: string | null
  granted_by: string | null
  granted_at: string | null
  submitted_by: string | null
  submitted_at: string | null
  return_reason: string | null
  decline_reason: string | null
  /** Who approved (or declined) it, and when (Edit approval lists approved edits too). */
  decided_by?: string | null
  decided_at?: string | null
  entry: {
    type: EditableType
    id: number
    kind: string
    reference: string | null
    title: string
    detail: string
    party_id: number | null
    direction: 'in' | 'out' | null
    date: string
    amount: number
    note: string | null
  }
  /** What the edit changes (or, once approved, changed), field by field. */
  changes: { field: string; from: string; to: string }[]
  can: { grant: boolean; decline: boolean; approve: boolean; send_back: boolean; edit: boolean }
}

/** The approval part of a cash receipt, payment, transfer or hand-entered ledger line. */
export interface ApprovalFields {
  status: ApprovalStatus
  status_label: string
  prepared_by?: string | null
  updated_by?: string | null
  approved_by?: string | null
  approved_at: string | null
  returned_by?: string | null
  returned_at: string | null
  return_reason: string | null
  /** Cancelled with the super admin's approval: who, when and why. */
  cancelled_by?: string | null
  cancelled_at?: string | null
  cancel_reason?: string | null
  /** A cash entry's open edit request (none on ledger lines). */
  edit_request?: EntryEditRequestSummary | null
  can: EntryPermissions
}

/** One edit or cancel request in an entry's history. */
export interface EntryHistoryRequest {
  id: number
  kind: EditRequestKind
  status: EditRequestStatus
  status_label: string
  reason: string
  requested_by: string | null
  requested_at: string | null
  granted_by: string | null
  granted_at: string | null
  submitted_by: string | null
  submitted_at: string | null
  decided_by: string | null
  decided_at: string | null
  decline_reason: string | null
  /** What an approved edit changed, field by field. */
  changes: { field: string; from: string; to: string }[]
  /** The entry as it was when the edit or cancel was approved. */
  snapshot: {
    fields: { field: string; value: string }[]
    companies: { company_name: string | null; amount: number; passports: { entry_no: number }[] }[]
  } | null
}

/** GET /accounts/history/{type}/{id}: an approved cash entry's edits and cancel. */
export interface EntryHistory {
  entry: {
    type: EditableType
    id: number
    kind: string
    reference: string | null
    title: string
    detail: string
    date: string
    amount: number
    status: ApprovalStatus
    status_label: string
    prepared_by: string | null
    approved_by: string | null
    approved_at: string | null
    cancelled_by: string | null
    cancelled_at: string | null
    cancel_reason: string | null
  }
  requests: EntryHistoryRequest[]
}

/** URL segment of an entry type in /api/accounts/approvals/{type}/{id}/… */
export type ApprovalType =
  | 'cash-receipts'
  | 'cash-payments'
  | 'cash-transfers'
  | 'party-transactions'
  | 'owner-loan-bills'
  | 'payment-moves'
  | 'clearances'

/** One row of the approval queue. */
export interface ApprovalItem {
  type: ApprovalType
  id: number
  kind: string
  reference: string | null
  title: string
  detail: string
  party_id: number | null
  /** Cash in or out of hand; null for a ledger entry. */
  direction: 'in' | 'out' | null
  date: string
  amount: number
  note: string | null
  status: ApprovalStatus
  status_label: string
  prepared_by: string | null
  updated_by: string | null
  returned_by: string | null
  return_reason: string | null
  approved_by?: string | null
  /** On the Cancelled entries tab: who cancelled it, when and why. */
  cancelled_by?: string | null
  cancelled_at?: string | null
  cancel_reason?: string | null
  created_at: string | null
  can: { approve: boolean; send_back: boolean }
  /** Why approving is refused for this user (e.g. they prepared it). */
  approve_denied: string | null
  /** An owner loan bill (fixed on the Owner loans page). */
  owner_loan?: boolean
  /** An owner loan bill with a copy of the bill to look at. */
  has_copy?: boolean
}

/** Entries waiting in a list: how many and their amount (not in the totals). */
export interface PendingTotals {
  count: number
  amount: number
}

/** A party is a client, or an owner of the company (own ID series: PT-0001, OW-001). */
export type PartyType = 'client' | 'owner'

/** An owner's position in the company; clients have none. */
export type OwnerDesignation = 'chairman' | 'managing_director' | 'director'

/** Side of the opening balance: receivable (they owe us, Dr) or payable (we owe them, Cr). */
export type BalanceType = 'receivable' | 'payable'

/**
 * Ledger line types. Receivable, refund and owner_loan are debits; the others credits. An
 * owner loan is money the company lent an owner; loan_return and loan_bill settle it.
 */
export type PartyTransactionType =
  'receivable' | 'payment' | 'refund' | 'capital' | 'owner_loan' | 'loan_return' | 'loan_bill'

/** The line types entered by hand on the ledger (payments come from cash receipts). */
/** Only a receivable is entered by hand; refunds are cash payments. */
export type ManualTransactionType = 'receivable'

/** Cash (a party's payment, an owner's capital) or an owner returning a company loan. */
export type CashReceiptType = 'cash' | 'loan_return'

/** Which business a party's money is for; only recruitment has a country (for now). */
export type BusinessType = 'recruitment' | 'land' | 'solar' | 'railway'

/** GET /accounts/receipt-options: what the cash receive form offers a party. */
export interface ReceiptOptions {
  business_types: { value: BusinessType; label: string }[]
  default_business_type: BusinessType
  countries: CountryOption[]
  default_country: CountrySummary
}

/** How money came in or went out; only approved cash (not bank or mobile banking) counts in cash in hand. */
export type PaymentMethod = 'cash' | 'bank' | 'mobile_banking'
/** How a cash-in-hand payment was given (user, 2026-12-24). */
export type CashHandover = 'handed' | 'bank_deposit' | 'mobile_send'

/** Bangladesh mobile financial services (MFS); labels in MOBILE_BANKING_PROVIDERS. */
export type MobileBankingProvider =
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'upay'
  | 'mcash'
  | 'tap'
  | 'ok_wallet'
  | 'surecash'
  | 'mycash'
  | 'firstcash'
  | 'islamic_wallet'
  | 'meghna_pay'

/** What an expense was spent on: an expense type's key (the accounts head's Expense Types list). */
export type ExpenseCategory = string

/** Ledger totals of a party; closing_balance is positive when the party owes us. */
export interface PartyTotals {
  receivable: number
  payment: number
  refund: number
  capital: number
  owner_loan: number
  loan_return: number
  loan_bill: number
  closing_balance: number
}

/** What kind of client a party is (also a passport's reference type). */
export type PartyKind = 'agency' | 'person'

/**
 * A client is also the reference of the passports it gives; data entry quick-adds clients
 * with only a name and phone (plus the RL number for an agency), so a client's mobile,
 * address and NID / passport may be empty until the accounts team fills them in.
 */
export interface Party {
  id: number
  code: string
  type: PartyType
  type_label: string
  /** Clients only: agency or person. */
  kind: PartyKind | null
  kind_label: string | null
  /** Agencies only. */
  rl_number: string | null
  name: string
  /** Agencies only: the agency's owner, whose NID / passport is nid_passport. */
  agency_owner_name: string | null
  /** Owners only; null for clients and for owners added before it was asked. */
  designation: OwnerDesignation | null
  designation_label: string | null
  mobile: string | null
  address: string | null
  nid_passport: string | null
  tin_bin: string | null
  notes: string | null
  opening_balance: number
  opening_balance_type: BalanceType
  is_active: boolean
  totals?: PartyTotals
  /** In the list and responses: no passports and nothing in accounts (only these may be deleted). */
  can_delete?: boolean
  created_at: string
  updated_at: string
}

/** Body of POST /parties (type only on create) and PATCH /parties/{id}. */
export interface PartyPayload {
  type?: PartyType
  /** Clients only (required); left out for owners. */
  kind?: PartyKind
  /** Agencies only (required); null for persons and owners. */
  rl_number: string | null
  name: string
  /** Agencies only (optional); null for persons and owners. */
  agency_owner_name: string | null
  /** Owners only (required on create); left out for clients. */
  designation?: OwnerDesignation
  mobile: string
  /** Required for owners, optional for clients. */
  address: string | null
  nid_passport: string | null
  tin_bin: string | null
  notes?: string | null
  opening_balance: number
  opening_balance_type: BalanceType
}

export interface LedgerLine {
  id: number
  date: string
  type: PartyTransactionType
  type_label: string
  note: string | null
  /** Voucher number of a line written by a cash receipt or payment. */
  reference: string | null
  cash_receipt_id: number | null
  cash_payment_id: number | null
  /** A passport step line (Fit, Calling…): one per day, company and step; not edited by hand. */
  passport_entry_id?: number | null
  /** The entry numbers behind a step line. */
  passports?: number[]
  is_manual: boolean
  /** The passport step a system line charges ('slip': the MYGRAM slip charge). */
  step_key?: string | null
  debit: number
  credit: number
  balance: number
  can: EntryPermissions
}

/** A ledger line waiting for approval or returned; it does not count in the balance. */
export interface PendingLedgerLine extends Omit<LedgerLine, 'balance'> {
  status: ApprovalStatus
  status_label: string
  prepared_by: string | null
  returned_by: string | null
  return_reason: string | null
}

export interface PartyLedger {
  party: Party
  from: string | null
  to: string | null
  opening_balance: number
  lines: LedgerLine[]
  totals: { debit: number; credit: number }
  closing_balance: number
  /** Lines waiting for approval or returned, any date. */
  pending: PendingLedgerLine[]
}

export interface PartyTransactionPayload {
  date: string
  type: ManualTransactionType
  amount: number
  note: string | null
}

export interface PartyTransaction extends PartyTransactionPayload, ApprovalFields {
  id: number
  party_id: number
  type_label: string
  is_manual: boolean
}

export interface CashReceipt extends ApprovalFields {
  id: number
  receipt_no: string
  date: string
  party: Pick<Party, 'id' | 'code' | 'type' | 'name' | 'mobile' | 'address'>
  receipt_type: CashReceiptType
  receipt_type_label: string
  /** Party receipts only (null for owners). */
  business_type: BusinessType | null
  business_type_label: string | null
  /** Recruitment receipts only. */
  country: CountrySummary | null
  amount: number
  /** A loan return: the owner loan (a cash payment) it settles. */
  owner_loan?: { id: number; payment_no: string } | null
  payment_method: PaymentMethod
  payment_method_label: string
  /** Our bank account the money left from (payment) or came into (receipt); older ones: none. */
  company_bank_account?: CompanyBankAccountSummary | null
  bank_name: string | null
  bank_branch: string | null
  bank_account_name: string | null
  bank_account_number: string | null
  mobile_provider: MobileBankingProvider | null
  mobile_provider_label: string | null
  mobile_number: string | null
  note: string | null
  /** A party's recruitment cash: what it pays for, per company. */
  companies?: CashReceiptCompany[]
  /** How many passports it pays for. */
  passport_count?: number
  created_by?: string | null
  created_at: string
  updated_at: string
}

/** One company on a receipt: the typed amount and the passports it pays. */
export interface CashReceiptCompany {
  company_id: number
  company_name: string | null
  amount: number
  /** Full payment: its passports are paid off. Part payment: more receipts may follow. */
  is_full_payment: boolean
  passports: { id: number; entry_no: number; passport_name: string; passport_number: string }[]
}

/**
 * paid: an approved receipt paid it off · pending: the receipt paying it off waits for approval
 * (or was returned) · part_paid: only part payments so far · unpaid: no receipt yet.
 */
export type PassportPaymentStatus = 'paid' | 'pending' | 'part_paid' | 'unpaid'

export interface PassportPaymentCounts {
  total: number
  paid: number
  pending: number
  part_paid: number
  unpaid: number
}

/** A party's passport as the cash receive form and the ledger see it. */
export interface PartyPassport {
  id: number
  entry_no: number
  passport_name: string
  passport_number: string
  /** The holder's nationality (the destination is the company's country). */
  country_code: string
  /** The current step's label, or "Returned". */
  stage: string | null
  is_deleted: boolean
  /** Returned to its owner: costs nothing, listed for information, cannot be ticked. */
  is_returned?: boolean
  status: PassportPaymentStatus
  /** Every receipt that paid toward it, oldest first. */
  receipts: { id: number; receipt_no: string; is_full_payment: boolean; is_approved: boolean }[]
  /** Paid by the receipt being edited (may be unticked). */
  on_this_receipt: boolean
  /** Not paid off by another receipt, and priced: may be ticked. */
  can_tick: boolean
  /** The locked price (null: no standard or party rate yet; cannot be ticked). */
  price?: number | null
  price_source?: PriceSource | null
  /** Paid toward it on other receipts (approved or waiting). */
  paid?: number
  /**
   * What may be received now (step payments: its done steps less what was paid; null without
   * a price), and what is left of the whole price.
   */
  due?: number | null
  due_total?: number | null
  /** The last step it has done ("Fit", "Calling / Work Permit done", "Before fit"). */
  step?: string | null
}

/** GET /parties/{id}/passports: the party's passports by company. */
export interface PartyPassportGroups {
  data: {
    /** country_code: the destination (the company's country). */
    company: { id: number; name: string | null; country_code: string | null }
    counts: PassportPaymentCounts
    passports: PartyPassport[]
  }[]
  /** advance: the party's money no passport owes yet. */
  meta: { counts: PassportPaymentCounts; advance?: number }
}

export interface CashReceiptPayload {
  date: string
  party_type: PartyType
  party_id: number
  receipt_type: CashReceiptType
  /** The owner loan a loan return settles. */
  owner_loan_id?: number | null
  business_type: BusinessType | null
  country_code: string | null
  amount: number
  payment_method: PaymentMethod
  /** Our bank account, for a bank entry. */
  company_bank_account_id: number | null
  bank_name: string | null
  bank_branch: string | null
  bank_account_name: string | null
  bank_account_number: string | null
  mobile_provider: MobileBankingProvider | null
  mobile_number: string | null
  note: string | null
  /** Older receipts named passports per company; the form no longer sends them. */
  companies?: {
    company_id: number
    amount: number
    is_full_payment: boolean
    passport_ids: number[]
  }[]
}

/** meta.totals of the receipt list: every receipt matching the filters, all pages. */
export interface CashReceiptTotals {
  count: number
  amount: number
  cash: number
  bank: number
  mobile_banking: number
}

/* ---------- Cash payments ---------- */

/** Who a cash payment goes to: a party, an owner, or any other payee typed by name. */
export type PayeeType = 'client' | 'owner' | 'other' | 'agent' | 'malaysia_agent'

/** Party: refund · owner: owner_loan (the company lends the owner money) · other: expense. */
export type CashPaymentType =
  'refund' | 'owner_loan' | 'expense' | 'agent_payment' | 'malaysia_agent_payment'

export interface CashPayment extends ApprovalFields {
  id: number
  payment_no: string
  date: string
  payee_type: PayeeType
  payee_type_label: string
  /** The party or owner paid; null for another payee. */
  party: Pick<Party, 'id' | 'code' | 'type' | 'name' | 'mobile' | 'address'> | null
  /** The recruitment agent paid (payee_type agent). */
  agent?: AgentSummary | null
  /** The Malaysia agent paid (payee_type malaysia_agent). */
  malaysia_agent?: MalaysiaAgentSummary | null
  /** The party's name, or the typed payee name. */
  payee_name: string
  payment_type: CashPaymentType
  payment_type_label: string
  expense_category: ExpenseCategory | null
  expense_category_label: string | null
  purpose: string | null
  bill_no: string | null
  /** An expense's optional bill copy (user, 2026-12-24), when one was uploaded. */
  bill_copy?: { name: string | null; mime: string | null; size: number | null } | null
  amount: number
  payment_method: PaymentMethod
  payment_method_label: string
  /** Cash in hand only: how it was given (user, 2026-12-24); older API versions omit it. */
  cash_handover?: CashHandover | null
  cash_handover_label?: string | null
  /** Our bank account the money left from (payment) or came into (receipt); older ones: none. */
  company_bank_account?: CompanyBankAccountSummary | null
  bank_name: string | null
  bank_branch: string | null
  bank_account_name: string | null
  bank_account_number: string | null
  deposit_slip_no?: string | null
  mobile_provider: MobileBankingProvider | null
  mobile_provider_label: string | null
  mobile_number: string | null
  mobile_trx_id?: string | null
  /** Cash in hand: who took the cash (user, 2026-12-15); none on older payments. */
  received_by_name?: string | null
  received_by_mobile?: string | null
  received_by_nid_passport?: string | null
  note: string | null
  /** The returned passports a refund pays back, with how much each. */
  refund_passports?: RefundPassport[]
  created_by?: string | null
  created_at: string
  updated_at: string
}

/** A passport a refund pays back. */
export interface RefundPassport {
  passport_entry_id: number
  entry_no?: number | null
  passport_name?: string | null
  passport_number?: string | null
  amount: number
}

export interface CashPaymentPayload {
  date: string
  payee_type: PayeeType
  party_id: number | null
  /** The recruitment agent (payee_type agent). */
  recruitment_agent_id?: number | null
  /** The Malaysia agent (payee_type malaysia_agent). */
  malaysia_agent_id?: number | null
  payee_name: string | null
  payment_type: CashPaymentType
  expense_category: ExpenseCategory | null
  purpose: string | null
  bill_no: string | null
  amount: number
  payment_method: PaymentMethod
  cash_handover: CashHandover | null
  /** Our bank account, for a bank entry. */
  company_bank_account_id: number | null
  bank_name: string | null
  bank_branch: string | null
  bank_account_name: string | null
  bank_account_number: string | null
  deposit_slip_no: string | null
  mobile_provider: MobileBankingProvider | null
  mobile_number: string | null
  mobile_trx_id: string | null
  /** Cash in hand: who took the cash (required then). */
  received_by_name: string | null
  received_by_mobile: string | null
  received_by_nid_passport: string | null
  note: string | null
  /** A refund to a party: the passports it pays back. */
  refund_passports?: { passport_entry_id: number; amount: number }[]
}

/** meta.totals of the payment list (same shape as the receipts). */
export type CashPaymentTotals = CashReceiptTotals

/* ---------- Cash transfers ---------- */

/** deposit: cash in hand → bank or wallet (cash in) · withdrawal: back into cash in hand (cash out). */
export type TransferDirection = 'deposit' | 'withdrawal'

/** Where the cash goes to or comes from: a bank, or a mobile banking wallet. */
export type TransferChannel = 'bank' | 'mobile_banking'

export interface CashTransfer extends ApprovalFields {
  id: number
  transfer_no: string
  date: string
  direction: TransferDirection
  direction_label: string
  channel: TransferChannel
  channel_label: string
  amount: number
  /** Bank transfers only. */
  bank_name: string | null
  bank_branch: string | null
  /** Mobile banking transfers only. */
  mobile_provider: MobileBankingProvider | null
  mobile_provider_label: string | null
  mobile_number: string | null
  /** Withdrawals only. */
  cheque_no: string | null
  /* Deposits only. */
  deposit_slip_no: string | null
  reference_name: string | null
  reference_mobile: string | null
  reference_nid_passport: string | null
  note: string | null
  created_by?: string | null
  created_at: string
  updated_at: string
}

export interface CashTransferPayload {
  date: string
  direction: TransferDirection
  channel: TransferChannel
  amount: number
  bank_name: string | null
  bank_branch: string | null
  mobile_provider: MobileBankingProvider | null
  mobile_number: string | null
  cheque_no: string | null
  deposit_slip_no: string | null
  reference_name: string | null
  reference_mobile: string | null
  reference_nid_passport: string | null
  note: string | null
}

export interface CashTransferTotals {
  count: number
  deposit: number
  withdrawal: number
}

/* ---------- Cash book ---------- */

export interface CashBookLine {
  date: string
  kind: 'receipt' | 'payment' | 'transfer'
  id: number
  reference: string
  particulars: string
  detail: string | null
  party_id: number | null
  in: number
  out: number
  balance: number
  /** All cash book only: the money it went through (e.g. "Bank", "Cash in hand → Bank"). */
  via?: string
  /** All cash book only: a deposit or withdrawal's amount (moved, not in or out). */
  contra?: number
  /**
   * Its own line in every book: a bank entry's account ("Bank A/C: DBBL, Motijheel · 1001"), or
   * where a cash payment went ("Deposited to: …", "Sent by bKash: …").
   */
  account?: string | null
  /** A cash payment not handed over: "Cash → Bank" or "Cash → Mobile banking" (user, 2026-12-24). */
  handover?: string
}

export interface CashBookDay {
  date: string
  opening: number
  lines: CashBookLine[]
  in: number
  out: number
  closing: number
}

/** Which book: cash in hand (the hand cash book), the bank, mobile banking, or all three. */
export type CashBookKind = 'cash' | 'bank' | 'mobile_banking' | 'all'

export interface CashBook {
  book: CashBookKind
  from: string | null
  to: string | null
  opening_balance: number
  days: CashBookDay[]
  totals: { in: number; out: number }
  closing_balance: number
}

/**
 * The money summary: total received and paid so far, today's closing cash, bank and mobile
 * banking balances (approved entries only) and the cash opening balance. Seen by the accounts
 * head (Cash Management and dashboard) and admins (dashboard only); not by accounts users.
 */
export interface FinanceSummary {
  opening_balance: number
  opening_date: string | null
  today: string
  /** Today's opening cash: yesterday's closing cash on hand + bank + mobile banking (worked out). */
  opening_today: number
  /** Approved receipts / payments up to today, any method (transfers not counted). */
  total_received: number
  total_paid: number
  /** What total_paid was for (they add up to it): a loan to an owner is not spending. */
  paid_breakdown: {
    expenses: number
    refunds: number
    owner_loans: number
    /** Part payments to recruitment agents (older API versions do not send it). */
    agent_payments?: number
    /** Part payments to Malaysia agents (older API versions do not send it). */
    malaysia_agent_payments?: number
  }
  /** What the company spent: expense payments plus approved owner loan bills. */
  total_expenses: number
  cash_in_hand: number
  /** Bank receipts and deposits minus bank payments and withdrawals (starts at zero). */
  bank_balance: number
  /** Mobile banking receipts minus mobile banking payments (starts at zero). */
  mobile_banking_balance: number
}

/**
 * GET /accounts/cash-settings. Accounts users get the opening date and today only; the
 * accounts head also gets the money summary and the pending entries.
 */
export interface CashSettings extends Partial<FinanceSummary> {
  opening_date: string | null
  today: string
  /** Cash entries waiting for approval (not in cash in hand yet). */
  pending?: { count: number; in: number; out: number }
}

/* ---------- Owner loans ---------- */

/** A company bill an owner paid with a loan, with a copy of the bill; settles that much. */
export interface OwnerLoanBill {
  id: number
  owner_loan_id: number
  date: string
  expense_category: ExpenseCategory
  expense_category_label: string
  purpose: string
  bill_no: string | null
  amount: number
  note: string | null
  has_copy: boolean
  copy_name: string | null
  status: ApprovalStatus
  status_label: string
  returned_by: string | null
  return_reason: string | null
  can: { update: boolean; delete: boolean }
}

/** Money the owner gave back on a loan (a loan return cash receipt). */
export interface OwnerLoanReturn {
  id: number
  receipt_no: string
  date: string
  amount: number
  payment_method_label: string
  status: Exclude<ApprovalStatus, 'rejected'>
  status_label: string
}

/**
 * An approved loan the company gave an owner (a cash payment): open until the approved returns
 * and bills cover it, then settled.
 */
export interface OwnerLoan {
  id: number
  payment_no: string
  date: string
  owner: Pick<Party, 'id' | 'code' | 'name' | 'mobile' | 'address'>
  payment_method: PaymentMethod
  payment_method_label: string
  amount: number
  /** Approved returns and bills only. */
  returned: number
  billed: number
  outstanding: number
  /** Waiting for approval (not counting the receipt being edited). */
  pending_returned: number
  pending_billed: number
  status: 'open' | 'settled'
  note: string | null
  returns: OwnerLoanReturn[]
  bills: OwnerLoanBill[]
}

export interface OwnerCapital {
  id: number
  code: string
  name: string
  /** Capital the owner paid in. */
  capital: number
  /** What the owner still owes on loans. */
  loan_outstanding: number
}

export interface OwnerLoanReport {
  summary: {
    total_capital: number
    loans_outstanding: number
    open_count: number
    settled_count: number
    owners: OwnerCapital[]
  }
  data: OwnerLoan[]
}

/** Fields of the owner loan bill form (sent as multipart, with the copy as "bill_copy"). */
export interface OwnerLoanBillPayload {
  date: string
  expense_category: ExpenseCategory
  purpose: string
  bill_no: string | null
  amount: number
  note: string | null
}

/* ---------- Expenses ---------- */

/** Paid directly (an expense payment) or a company bill an owner paid with a loan. */
export type ExpenseSource = 'direct' | 'owner_loan'

/** One row of GET /accounts/expenses. */
export interface Expense {
  key: string
  id: number
  source: ExpenseSource
  /** "Paid directly" or "Owner loan CP-2026-0005". */
  source_label: string
  date: string
  expense_category: ExpenseCategory
  expense_category_label: string
  purpose: string | null
  bill_no: string | null
  paid_to: string | null
  /** The payment number, or the loan an owner bill settles. */
  reference: string
  payment_method_label: string
  /** An owner loan bill with a copy of the bill. */
  has_copy: boolean
  amount: number
}

/** meta.totals of the expense list: every matching expense, all pages. */
export interface ExpenseTotals {
  count: number
  amount: number
  direct: number
  owner_loan: number
  by_category: { category: ExpenseCategory; label: string; count: number; amount: number }[]
}

export interface ExpenseFilters {
  q?: string
  from?: string
  to?: string
  category?: ExpenseCategory
  source?: ExpenseSource
  page?: number
  per_page?: number
}

/* ---------- Payment report (accounts head and super admin) ---------- */

/** The payment statuses, plus returned: given back to its owner, costs nothing. */
export type PaymentReportStatus = PassportPaymentStatus | 'returned'

/**
 * Status counts on the payment report. `total` leaves returned passports out; they are
 * counted apart, with how many have money on a receipt and how much (the reference's credit).
 */
export interface PaymentReportCounts extends PassportPaymentCounts {
  returned: number
  returned_paid: number
  returned_credit: number
}

/** One older receipt naming a passport. */
export interface PaymentReportReceipt {
  id: number
  receipt_no: string
  date: string
  status: ApprovalStatus
  is_full_payment: boolean
  line_amount: number
  line_passports: number
  /** The part of line_amount saved against this passport. */
  share: number
}

/** company: the company's standard rate · reference: the reference's rate · special: this passport only. */
export type PriceSource = 'company' | 'reference' | 'special'

/** A passport on the payment report, under its reference and company. */
export interface PaymentReportPassport {
  id: number
  entry_no: number
  passport_name: string
  passport_number: string
  stage: string | null
  status: PaymentReportStatus
  /** Returned to its owner: costs nothing; what was paid for it is credit. */
  is_returned: boolean
  /** Locked price (null: no rate when entered). */
  price: number | null
  price_source: PriceSource | null
  /** The part of the reference's approved money paying for it. */
  paid_amount: number
  /** The same from receipts waiting for approval or returned. */
  pending_amount: number
  /** price - paid - pending (negative: credit); null without a price. */
  due: number | null
  /** Marked fully paid for less than its price. */
  short: boolean
  receipts: PaymentReportReceipt[]
  /** Returned: what it still costs (by the last step it reached), and that step. */
  return_charge?: number | null
  return_step_label?: string | null
  /** The MYGRAM slip charge on top of its price (0: no slip). */
  slip_charge?: number
  /** Approved payment moves (+ in, - out) and refunds for it. */
  moved_amount?: number
  refunded_amount?: number
  /** The clearance that settled it. */
  cleared?: { id: number; clearance_no: string | null } | null
  /** Step payments: the last step done, what the done steps cost and what of it is due. */
  step_label?: string
  owed_now?: number | null
  due_now?: number | null
}

/** What a reference paid for one company: its receipts' lines for that company. */
export interface PaymentReportCompany {
  company: { id: number; name: string | null; country_code: string | null }
  /** Every passport of the reference for this company (any status). */
  counts: PaymentReportCounts
  /** Approved receipt lines. */
  paid_amount: number
  /** Lines waiting for approval or returned. */
  pending_amount: number
  receipt_count: number
  /** The rates now (passports keep the price they were given). */
  company_rate: number | null
  reference_rate: number | null
  price_total: number
  /** MYGRAM slip charges on top of the price, and how many slips (user, 2026-12-31). */
  slip_total?: number
  slip_count?: number
  /** Passports without a price (not counted in price_total). */
  no_price: number
  /** The passports' dues added up (null when none has a price). */
  due: number | null
  /** Due now (step payments) added up. */
  due_now?: number | null
  /** The passports listed (the status filter applies). */
  passports: PaymentReportPassport[]
}

export interface PaymentReportReference {
  reference: {
    id: number
    code: string | null
    name: string
    type_label: string | null
    mobile: string | null
  }
  counts: PaymentReportCounts
  paid_amount: number
  pending_amount: number
  price_total: number
  /** MYGRAM slip charges on top of the price, and how many slips (user, 2026-12-31). */
  slip_total?: number
  slip_count?: number
  due: number | null
  due_now?: number | null
  no_price: number
  /** Money no passport owes yet (in paid_amount and pending_amount). */
  advance?: number
  /** Received but not owed yet: for steps to do, or to refund. */
  advance_held?: number
  companies: PaymentReportCompany[]
  /** The party's receipts, newest first, each with its whole amount. */
  receipts: PaymentReportPartyReceipt[]
  /** The party's money with us (received − refunded − charged). */
  balance?: PartyBalance | null
}

/** One receipt of a party on the payment report: its company lines added up. */
export interface PaymentReportPartyReceipt {
  id: number
  receipt_no: string
  date: string
  status: ApprovalStatus
  is_full_payment: boolean
  amount: number
}

export interface PaymentReportParams {
  q?: string
  /** The amounts only, without the passport and receipt lists (the dashboard chart). */
  brief?: boolean
  reference_id?: number
  company_id?: number
  status?: PaymentReportStatus
  page?: number
  per_page?: number
}

/** GET /api/payment-report, by reference. `summary` covers every filter except status. */
export interface PaymentReport {
  data: PaymentReportReference[]
  summary: PaymentReportCounts & {
    paid_amount: number
    pending_amount: number
    receipt_count: number
    price_total: number
    /** MYGRAM slip charges on top of the price, and how many slips (user, 2026-12-31). */
    slip_total?: number
    slip_count?: number
    no_price: number
    due: number | null
    /** Received but not owed yet (steps to do, returned passports, advances). */
    advance_held?: number
    due_now?: number | null
  }
  filters: {
    reference: ReferenceSummary | null
    company: { id: number; name: string; country_code: string | null } | null
  }
  meta: { current_page: number; last_page: number; per_page: number; total: number }
}

/** GET /api/payment-report/rates. */
export interface PassportRates {
  companies: {
    id: number
    name: string
    country_code: string | null
    is_active: boolean
    rate: number | null
    /** Passports with a reference (not deleted), and how many have no price. */
    passports: number
    no_price: number
  }[]
  references: {
    reference: { id: number; code: string | null; name: string }
    company: { id: number; name: string; country_code: string | null }
    rate: number
    company_rate: number | null
  }[]
}

/** A reference's step amounts for a company (user, 2026-12-10). */
export interface StepAmounts {
  medical: number
  calling: number
  visa: number
}

/** What saving a rate did: priced passports that had none, changed ones, ones that kept theirs. */
export interface RateSaveResult {
  filled: number
  updated: number
  kept: number
}

/**
 * GET /payment-report/step-rates: a reference's passport step payment, apart from its price
 * (user, 2026-12-10): for all its companies (company null) or, used instead, for one company
 * (user, 2026-12-15), with the passports it covers and their lowest and highest price (Flight
 * is the rest of each passport's price).
 */
export interface StepRate {
  id: number
  reference: { id: number; code: string | null; name: string }
  company: { id: number; name: string; country_code: string } | null
  steps: StepAmounts
  passports: number
  price_low: number | null
  price_high: number | null
}

/* ---------- Settling a party's passports (moves, return charges, clearance) ---------- */

/** ready: owes nothing · short: owes (money can be moved in) · blocked: see clear_blocked. */
export type ClearState = 'ready' | 'short' | 'blocked'

/** A party's passport with its money, for moves, refunds and clearances. */
export interface SettlementPassport {
  id: number
  entry_no: number
  passport_name: string
  passport_number: string
  company: { id: number | null; name: string | null; country_code: string | null }
  is_returned: boolean
  /** Flight done (and not returned). */
  is_done: boolean
  reached: string | null
  /** "Flight done", "Returned · Calling / Work Permit done", … */
  stage_label: string
  price: number | null
  return_charge: number | null
  /** Price, or the return charge once returned (null: no price). */
  cost: number | null
  /** Receipts + approved moves - refunds. */
  paid: number
  moved: number
  refunded: number
  /** cost - paid: + owes, - paid more (to refund or move). */
  balance: number | null
  /** Step payments: what its done steps cost, and that less what was paid (- paid ahead). */
  owed_now: number | null
  due_now: number | null
  waiting: boolean
  full_marked: boolean
  cleared: { id: number; clearance_no: string | null } | null
  open_clearance: string | null
  /** What it may give to another passport. */
  can_give: number
  /** What it may take (what it owes). */
  can_take: number
  clear_state: ClearState
  clear_blocked: string | null
}

export interface PaymentMoveLine {
  passport_entry_id: number
  entry_no: number | null
  passport_name: string | null
  /** + moved in, - moved out. */
  amount: number
}

export interface PaymentMove {
  id: number
  move_no: string
  date: string
  amount: number
  note: string | null
  status: ApprovalStatus
  status_label: string
  return_reason: string | null
  cancel_reason: string | null
  clearance: { id: number; clearance_no: string } | null
  prepared_by: string | null
  approved_by: string | null
  lines: PaymentMoveLine[]
  can?: { delete: boolean }
  party?: { id: number; code: string; name: string }
}

export interface ClearanceSummary {
  id: number
  clearance_no: string
  date: string
  /** What its passports cost in all. */
  amount: number
  status: ApprovalStatus
  status_label: string
  return_reason: string | null
  prepared_by: string | null
  approved_by: string | null
  approved_at: string | null
  passports: {
    id: number
    entry_no: number | null
    passport_name: string | null
    passport_number: string | null
    kind: 'done' | 'returned'
    stage_label: string | null
    price: number
  }[]
  can?: { delete: boolean }
}

export interface ClearanceMoney {
  no: string
  date: string
  amount: number
}

/** GET /clearances/{id}: everything the clearance letter shows. */
export interface ClearanceDetail extends Omit<ClearanceSummary, 'passports'> {
  party: {
    id: number
    code: string
    name: string
    kind_label: string | null
    rl_number: string | null
    mobile: string | null
    address: string | null
  }
  note: string | null
  returned_by: string | null
  cancelled_by: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  move: PaymentMove | null
  passports: (ClearanceSummary['passports'][number] & {
    company: string | null
    paid: number
    refunded: number
    receipts: ClearanceMoney[]
    refunds: ClearanceMoney[]
    moves: ClearanceMoney[]
  })[]
}

/**
 * A party's money with us (user, 2026-12-31): approved receipts − refunds − what its passports
 * cost now (steps done). Positive = advance, negative = due.
 */
export interface PartyBalance {
  received: number
  waiting: number
  refunded: number
  charged: number
  /** Charges entered by hand on the ledger (Add receivable), approved. */
  other: number
  balance: number
}

/** GET /parties/{id}/balance */
export interface PartyBalanceWithRefundable extends PartyBalance {
  refundable: number
}

/** GET /parties/{id}/settlement */
export interface PartySettlement {
  passports: SettlementPassport[]
  moves: PaymentMove[]
  clearances: ClearanceSummary[]
  clear_from: string
  can: { prepare: boolean }
}

export interface MoveLinePayload {
  passport_entry_id: number
  /** + in, - out. */
  amount: number
}

/* ---------- Step payments by reference and company (user, 2026-12-10, the agent sheet) ---------- */

/** 'slip': the medical slip charge (user, 2026-12-31), before Fit. */
export type StepKey = 'slip' | 'medical' | 'calling' | 'visa' | 'flight'

export interface StepDueCell {
  /** Passports that have done the step. */
  qty: number
  /** The reference's amount per passport (Flight: the rest of the price, when the same for all). */
  rate: number | null
  total: number
  paid: number
  due: number
}

export interface StepDueRow {
  reference: { id: number; code: string | null; name: string; rl_number: string | null }
  company: { id: number; name: string; country_code: string | null }
  /** False: no step amounts, the whole price is due at once (no step split). */
  has_steps: boolean
  passports: number
  steps: Record<StepKey, StepDueCell>
  /** What the done steps cost, paid (waiting included), due now, and paid ahead. */
  total: number
  paid: number
  waiting: number
  due: number
  ahead: number
  /** The reference's money with us: on its first row only, null on the others. */
  balance?: PartyBalance | null
}

export interface PaymentSummaryRow {
  opening: number
  received: number
  paid: number
  /** Deposits and withdrawals between cash and bank or mobile banking: + in, − out. */
  transfers: number
  remaining: number
}

/** GET /payment-report/summary */
export interface PaymentSummary {
  from: string | null
  to: string | null
  cash: PaymentSummaryRow
  bank: PaymentSummaryRow
  mobile_banking: PaymentSummaryRow
  total: PaymentSummaryRow
}

/** GET /payment-report/steps */
export interface StepDues {
  steps: { key: StepKey; label: string }[]
  data: StepDueRow[]
  totals: {
    steps: Record<StepKey, { qty: number; total: number; paid: number; due: number }>
    total: number
    paid: number
    waiting: number
    due: number
    ahead: number
    /** Received (approved) and balance, each reference counted once. */
    received?: number
    balance?: number
  }
}

/** GET /payment-report/steps/passports: one passport behind a step count. */
export interface StepPassport {
  id: number
  entry_no: number | null
  passport_name: string
  passport_number: string
  reference: { id: number; code: string | null; name: string }
  company: { id: number; name: string }
}

export interface StepDuesParams {
  reference_id?: number
  company_id?: number
  country_code?: string
}

/** GET /api/finance/monthly: one month of the dashboard chart (approved, deposits left out). */
export interface MonthlyMoney {
  /** 'YYYY-MM' */
  month: string
  in: number
  out: number
  /** Cash, bank and mobile banking together at the month's end. */
  balance: number
}

/** GET /api/finance/expenses: what was spent per expense type, biggest first. */
export interface ExpensesByType {
  from: string | null
  to: string | null
  amount: number
  by_category: { category: string; label: string; count: number; amount: number }[]
}

/** One line of the Receipt & Payment Account's notes: a receipt or a payment. */
export interface ReceiptPaymentEntry {
  id: number
  date: string
  number: string
  particulars: string
  via: string
  amount: number
}

/** Cash, bank and mobile banking, and their total. */
export interface MoneyPlaces {
  cash: number
  bank: number
  mobile_banking: number
  total: number
}

/**
 * GET /api/payment-report/receipt-payment: the Receipt & Payment Account (the accounts team's
 * monthly sheet): opening, receipts (note 1), payments by head (notes 2 on), closing.
 */
export interface ReceiptPaymentAccount {
  from: string | null
  to: string | null
  opening: MoneyPlaces
  receipts: { note: number; amount: number; entries: ReceiptPaymentEntry[] }
  payments: {
    amount: number
    heads: {
      note: number
      key: string
      label: string
      amount: number
      entries: ReceiptPaymentEntry[]
    }[]
  }
  closing: MoneyPlaces
}

/** How many entries of one kind, and their amount. */
export interface EntryCount {
  count: number
  amount: number
}

/** Cash Management › Summary (user, 2026-12-24): each kind by status in the period, and the money today. */
export interface CashSummary {
  from: string | null
  to: string | null
  receipts: Record<'approved' | 'pending' | 'returned', EntryCount>
  payments: Record<'approved' | 'pending' | 'returned', EntryCount>
  transfers: Record<'approved' | 'pending' | 'returned', EntryCount>
  /** What the period's approved payments were for (they add up to payments.approved.amount). */
  payments_breakdown?: FinanceSummary['paid_breakdown']
  money: FinanceSummary
}
