import type { PermissionKey } from '@/lib/permissions'

/** A tab of a report group: its route, its name, and the permission that shows it. */
export interface ReportTab {
  name: string
  label: string
  permission: PermissionKey
  /** Other pages that belong to this tab (it shows as current on them too). */
  pages?: string[]
}

/** The Payment Report's tabs in order (user, 2026-12-19); each shows only with its permission. */
export const PAYMENT_TABS: ReportTab[] = [
  {
    name: 'payment-report',
    label: 'Summary',
    permission: 'report.payment',
    // Its second page, the Receipts & Payments Account (user, 2026-12-22).
    pages: ['payment-report-receipt-payment'],
  },
  { name: 'payment-report-steps', label: 'Passport Step Payment', permission: 'report.payment' },
  {
    name: 'payment-report-passports',
    label: 'Reference Payment Report',
    permission: 'report.payment',
  },
  {
    name: 'accounts-agent-payments',
    label: 'Processing Agent Payment',
    permission: 'accounts.agent_payments',
  },
  {
    name: 'accounts-malaysia-agent-payments',
    label: 'Malaysia Agent Payment',
    permission: 'accounts.malaysia_agent_payments',
  },
]

/** The Passport Report's tabs in order (user, 2026-12-21): passport counts, no money. */
export const PASSPORT_TABS: ReportTab[] = [
  { name: 'reference-report', label: 'Reference Passport Report', permission: 'report.references' },
  { name: 'agent-report', label: 'Processing Agent Passport Report', permission: 'report.agents' },
  { name: 'companies', label: 'Company Passport Report', permission: 'report.companies' },
]
