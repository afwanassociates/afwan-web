import api from '@/lib/api'
import type { ExpenseType, ExpenseTypeOption, ExpenseTypePayload } from '@/types/expenseTypes'

/**
 * Expense types (user, 2026-12-14): the accounts head's list, and the dropdown of active ones on
 * an expense payment, an owner loan bill and the Expenses filter.
 */
const BASE = '/api/accounts/expense-types'

export async function listExpenseTypes(): Promise<ExpenseType[]> {
  const { data } = await api.get<{ data: ExpenseType[] }>(BASE)
  return data.data
}

export async function createExpenseType(payload: ExpenseTypePayload): Promise<ExpenseType> {
  const { data } = await api.post<{ data: ExpenseType }>(BASE, payload)
  return data.data
}

export async function updateExpenseType(
  id: number,
  payload: ExpenseTypePayload,
): Promise<ExpenseType> {
  const { data } = await api.patch<{ data: ExpenseType }>(`${BASE}/${id}`, payload)
  return data.data
}

/** The active types, in list order. */
export async function lookupExpenseTypes(): Promise<ExpenseTypeOption[]> {
  const { data } = await api.get<{ data: ExpenseTypeOption[] }>(
    '/api/accounts/expense-types-lookup',
  )
  return data.data
}
