/** One choice in an expense type dropdown (value = the type's key). */
export interface ExpenseTypeOption {
  value: string
  label: string
}

/** A row on the Expense Types page. */
export interface ExpenseType {
  id: number
  key: string
  label: string
  is_active: boolean
  /** Expense payments and owner loan bills that use it. */
  entries_count?: number
}

export interface ExpenseTypePayload {
  label?: string
  is_active?: boolean
}
