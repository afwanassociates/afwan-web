import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULTS, PERMISSION_KEYS, can, canOpenPage } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'

beforeEach(() => setActivePinia(createPinia()))

describe('permissions', () => {
  it('has a default for every page and action', () => {
    for (const key of PERMISSION_KEYS) expect(DEFAULTS[key]).toBeDefined()
  })

  it('uses the defaults when the user has no list (older API)', () => {
    useAuthStore().user = makeUser({ role: 'operation_head' })
    expect(can('passport.return')).toBe(true)
    expect(can('agents.assign')).toBe(false)
    expect(canOpenPage('data_entry', 'agents.assign')).toBe(true)
    expect(canOpenPage('super_admin', 'agents.approvals')).toBe(false)
  })

  it("follows the signed-in user's own list", () => {
    useAuthStore().user = makeUser({ role: 'data_entry', permissions: ['passport.return'] })
    expect(can('passport.return')).toBe(true)
    // Taken away: not in the list, even though it is a data entry default.
    expect(can('agents.assign')).toBe(false)
    expect(can('reports.export')).toBe(false)
  })

  it('is false when nobody is signed in', () => {
    expect(can('reports.export')).toBe(false)
  })
})
