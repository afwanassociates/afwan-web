import api from '@/lib/api'
import type { Role } from '@/types/auth'

const BASE = '/api/super-admin/permissions'

/** One page on Settings → Permissions with each role's access. */
export interface PermissionPage {
  key: string
  label: string
  group: string
  /** A page, or an action shown under its page (the API sends them in that order). */
  kind?: 'page' | 'action'
  /** An action's page key; 'flow.steps': every step page; null: the whole group. */
  parent?: string | null
  /** available: the role reaches the page or action's screen (else it cannot be given). */
  roles: Record<string, { allowed: boolean; default: boolean; available?: boolean }>
}

/** One saved change (newest first); allowed null: back to the default. */
export interface PermissionChange {
  role: Role
  permission: string
  label: string
  allowed: boolean | null
  user: string | null
  created_at: string
}

export interface PermissionsData {
  roles: { value: Role; label: string }[]
  pages: PermissionPage[]
  changes: PermissionChange[]
}

export async function fetchPermissions(): Promise<PermissionsData> {
  const { data } = await api.get<{ data: PermissionsData }>(BASE)
  return data.data
}

/** Saves the changed cells: { role: { page: allowed } }. */
export async function savePermissions(
  changes: Record<string, Record<string, boolean>>,
): Promise<PermissionsData> {
  const { data } = await api.put<{ data: PermissionsData }>(BASE, { changes })
  return data.data
}

/** Every role back to its default access. */
export async function resetPermissions(): Promise<PermissionsData> {
  const { data } = await api.post<{ data: PermissionsData }>(`${BASE}/reset`)
  return data.data
}
