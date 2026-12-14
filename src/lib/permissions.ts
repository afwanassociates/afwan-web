import { useAuthStore } from '@/stores/auth'
import type { Role } from '@/types/auth'

/**
 * Settings → Permissions: which role may open which page and use which action (the API decides
 * and enforces it: App\Support\Permissions). The signed-in user's own pages come with GET /api/user
 * (`permissions`); DEFAULTS mirror the API's defaults and are used only when that list is
 * missing. The super admin is a role like the others here (the Permissions page itself is
 * always theirs).
 */
export const PERMISSION_KEYS = [
  'report.companies',
  'report.references',
  'report.agents',
  'report.all_passports',
  'report.returned_passports',
  'report.payment',
  'agents.approvals',
  'agents.changes',
  'agents.list',
  'manage.companies',
  'manage.references',
  'manage.medical_centers',
  // Actions
  'passport.edit_any',
  'passport.return',
  'passport.undo_return',
  'medical.retest',
  'medical.cancel_result',
  'steps.undo',
  'steps.edit_any',
  'agents.assign',
  'agents.request_undo',
  'agents.undo_approval',
  'accounts.approve',
  'reports.export',
  // Passport flow pages and buttons (the passport team)
  'flow.add_passport',
  'flow.entry_list',
  'flow.medical',
  'medical.slip',
  'medical.result',
  'steps.mark_online',
  'steps.record',
  // Accounts pages and buttons (the accounts team; Approvals also the approvers)
  'accounts.summary',
  'accounts.parties',
  'accounts.party_rates',
  'accounts.cash',
  'accounts.owner_loans',
  'accounts.agent_payments',
  'accounts.bank_accounts',
  'accounts.expense_types',
  'accounts.malaysia_agents',
  'accounts.malaysia_agent_payments',
  'accounts.approvals',
  'accounts.prepare',
  'accounts.set_prices',
] as const
/** A step page's key is `flow.step.<step>` (Calling, Visa, …: from the workflow settings). */
export type StepPermissionKey = `flow.step.${string}`
export type PermissionKey = (typeof PERMISSION_KEYS)[number] | StepPermissionKey

const PASSPORT_TEAM: readonly Role[] = ['operation_head', 'data_entry']
const ACCOUNTS_TEAM: readonly Role[] = ['accounts_head', 'accounts']

const EVERY_ROLE: readonly Role[] = [
  'super_admin',
  'admin',
  'operation_head',
  'accounts_head',
  'accounts',
  'data_entry',
]

/** Each page's default roles (before any change on the Permissions page). */
export const DEFAULTS: Record<(typeof PERMISSION_KEYS)[number], readonly Role[]> = {
  'report.companies': EVERY_ROLE,
  'report.references': EVERY_ROLE,
  'report.agents': EVERY_ROLE,
  'report.all_passports': EVERY_ROLE,
  'report.returned_passports': EVERY_ROLE,
  'report.payment': ['super_admin', 'admin', 'accounts_head'],
  'agents.approvals': ['operation_head'],
  'agents.changes': ['accounts_head'],
  'agents.list': ['operation_head'],
  'manage.companies': ['operation_head'],
  'manage.references': ['operation_head'],
  'manage.medical_centers': ['operation_head'],
  'passport.edit_any': ['operation_head'],
  'passport.return': ['operation_head'],
  'passport.undo_return': ['operation_head'],
  'medical.retest': ['operation_head'],
  'medical.cancel_result': ['operation_head'],
  'steps.undo': ['operation_head'],
  'steps.edit_any': ['operation_head'],
  'agents.assign': ['data_entry'],
  'agents.request_undo': ['data_entry'],
  'agents.undo_approval': ['operation_head'],
  // The accounts staff's entries; an accounts head's own go to the super admin (fixed rule).
  'accounts.approve': ['accounts_head'],
  'reports.export': EVERY_ROLE,
  'flow.add_passport': PASSPORT_TEAM,
  'flow.entry_list': PASSPORT_TEAM,
  'flow.medical': PASSPORT_TEAM,
  'medical.slip': PASSPORT_TEAM,
  'medical.result': PASSPORT_TEAM,
  'steps.mark_online': PASSPORT_TEAM,
  'steps.record': PASSPORT_TEAM,
  // The dashboard's Accounts summary (read-only money totals).
  'accounts.summary': [...ACCOUNTS_TEAM, 'admin', 'super_admin'],
  'accounts.parties': ACCOUNTS_TEAM,
  'accounts.party_rates': ['accounts_head'],
  'accounts.cash': ACCOUNTS_TEAM,
  'accounts.owner_loans': ACCOUNTS_TEAM,
  // Read-only ledgers: the admin and the super admin too.
  'accounts.agent_payments': [...ACCOUNTS_TEAM, 'admin', 'super_admin'],
  // Malaysia agents: the list (the accounts head) and what each was paid (read-only).
  'accounts.bank_accounts': ['accounts_head'],
  'accounts.expense_types': ['accounts_head'],
  'accounts.malaysia_agents': ['accounts_head'],
  'accounts.malaysia_agent_payments': [...ACCOUNTS_TEAM, 'admin', 'super_admin'],
  'accounts.approvals': [...ACCOUNTS_TEAM, 'admin', 'super_admin'],
  'accounts.prepare': ACCOUNTS_TEAM,
  'accounts.set_prices': ['accounts_head'],
}

/** The default roles of a page or action (a step page: the passport team). */
export function defaultRoles(key: PermissionKey): readonly Role[] {
  if (key.startsWith('flow.step.')) return PASSPORT_TEAM
  return DEFAULTS[key as (typeof PERMISSION_KEYS)[number]] ?? []
}

/** Whether the role may open the page; for the signed-in user, their own list decides. */
export function canOpenPage(role: Role, key: PermissionKey): boolean {
  const user = useAuthStore().user
  if (user && user.role === role && Array.isArray(user.permissions))
    return user.permissions.includes(key)
  return defaultRoles(key).includes(role)
}

/** Whether the signed-in user may use the action (or open the page). */
export function can(key: PermissionKey): boolean {
  const role = useAuthStore().user?.role
  return role !== undefined && canOpenPage(role, key)
}
