/** One of our company's bank accounts (user, 2026-12-14), as embedded and in the dropdown. */
export interface CompanyBankAccountSummary {
  id: number
  bank_name: string
  branch: string
  account_name: string
  account_number: string
  /** Empty: the company's own account; else the person whose account holds company money. */
  held_by: string | null
  /** "Dutch-Bangla Bank, Motijheel · 1234567890 (Afwan Associates)", plus " · held by …" */
  label: string
}

/** A row of the Bank Accounts page (the accounts head). */
export interface CompanyBankAccount extends CompanyBankAccountSummary {
  notes: string | null
  is_active: boolean
  created_at: string | null
}

export interface CompanyBankAccountPayload {
  bank_name?: string
  branch?: string
  account_name?: string
  account_number?: string
  held_by?: string | null
  notes?: string | null
  is_active?: boolean
}

/** The other side's bank from last time (null: none). */
export interface LastBankDetails {
  bank_name: string | null
  bank_branch: string | null
  bank_account_name: string | null
  bank_account_number: string | null
}

/** One line of a bank account's ledger: an approved bank receipt (in) or payment (out). */
export interface BankLedgerRow {
  kind: 'receipt' | 'payment'
  id: number
  number: string
  /** YYYY-MM-DD */
  date: string
  /** The party / payee. */
  name: string
  /** What it was: the receipt or payment type. */
  detail: string
  /** What it was for: a payment's purpose, a receipt's note. */
  purpose: string | null
  /** The other side's bank. */
  other_bank: string
  /** Our account it went through (none on older entries). */
  our_account: string | null
  money_in: number
  money_out: number
  balance: number
}

/** An outside bank account we dealt with (not ours), from the approved bank entries. */
export interface OutsideBankAccount {
  account_number: string
  bank_name: string | null
  branch: string | null
  account_name: string | null
  /** The parties / payees whose account it is. */
  names: string[]
  entries: number
  /** Money we received from it. */
  money_in: number
  /** Money we paid to it. */
  money_out: number
  /** YYYY-MM-DD */
  last_date: string
}

export interface OutsideBankLedger extends Omit<BankLedger, 'account'> {
  account: OutsideBankAccount
}

export interface BankLedger {
  account: CompanyBankAccount
  money_in: number
  money_out: number
  /** Final balance: money in − money out. */
  balance: number
  rows: BankLedgerRow[]
}
