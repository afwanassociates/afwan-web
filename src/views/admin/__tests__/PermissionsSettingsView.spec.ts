import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PermissionsSettingsView from '../PermissionsSettingsView.vue'
import { fetchPermissions, resetPermissions, savePermissions } from '@/api/permissions'
import type { PermissionsData } from '@/api/permissions'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'

vi.mock('@/api/permissions', () => ({
  fetchPermissions: vi.fn(),
  savePermissions: vi.fn(),
  resetPermissions: vi.fn(),
}))

const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'operation_head', label: 'Operations Head' },
] as PermissionsData['roles']

function data(adminApprovals = false): PermissionsData {
  return {
    roles: ROLES,
    pages: [
      {
        key: 'report.companies',
        label: 'Company Report',
        group: 'Reports',
        roles: {
          admin: { allowed: true, default: true },
          operation_head: { allowed: true, default: true },
        },
      },
      {
        key: 'agents.approvals',
        label: 'Recruitment Agent Approvals',
        group: 'Recruitment agents',
        roles: {
          admin: { allowed: adminApprovals, default: false },
          operation_head: { allowed: true, default: true },
        },
      },
    ],
    changes: adminApprovals
      ? [
          {
            role: 'admin',
            permission: 'agents.approvals',
            label: 'Recruitment Agent Approvals',
            allowed: true,
            user: 'Super One',
            created_at: '2026-12-01 10:00:00',
          },
        ]
      : [],
  }
}

let wrapper: VueWrapper

async function mountPage() {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  auth.user = makeUser({ role: 'super_admin' })
  auth.fetchUser = vi.fn(async () => {}) as never
  wrapper = mount(PermissionsSettingsView, { attachTo: document.body })
  await flushPromises()
}

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('Settings → Permissions', () => {
  it('shows every page by group with a tick box per role, ticked as saved', async () => {
    vi.mocked(fetchPermissions).mockResolvedValue(data())
    await mountPage()

    const headers = wrapper.findAll('thead th').map((th) => th.text())
    expect(headers).toEqual(['Page', 'Admin', 'Operations Head'])
    expect(wrapper.text()).toContain('Reports')
    expect(wrapper.text()).toContain('Recruitment agents')
    const box = (cell: string) =>
      wrapper.get<HTMLInputElement>(`[data-permission-cell="${cell}"]`).element
    expect(box('admin|report.companies').checked).toBe(true)
    expect(box('admin|agents.approvals').checked).toBe(false)
    expect(wrapper.find('[data-permission-changed]').exists()).toBe(false)
  })

  it('saves only the changed boxes, and marks access that is not the default', async () => {
    vi.mocked(fetchPermissions).mockResolvedValue(data())
    vi.mocked(savePermissions).mockResolvedValue(data(true))
    await mountPage()

    await wrapper.get('[data-permission-cell="admin|agents.approvals"]').setValue(true)
    expect(wrapper.text()).toContain('1 unsaved change(s).')
    expect(wrapper.find('[data-permission-changed]').exists()).toBe(true)
    await wrapper.get('[data-permissions-save]').trigger('click')
    await flushPromises()

    expect(savePermissions).toHaveBeenCalledWith({ admin: { 'agents.approvals': true } })
    expect(wrapper.text()).toContain('No unsaved changes.')
    expect(wrapper.get('[data-permission-changes]').text()).toContain('Super One')
  })

  it('resets every role to the defaults after asking', async () => {
    vi.mocked(fetchPermissions).mockResolvedValue(data(true))
    vi.mocked(resetPermissions).mockResolvedValue(data())
    await mountPage()

    await wrapper.get('[data-permissions-reset]').trigger('click')
    await flushPromises()
    const reset = [...document.body.querySelectorAll('dialog button')].find(
      (b) => b.textContent?.trim() === 'Reset',
    ) as HTMLButtonElement
    reset.click()
    await flushPromises()

    expect(resetPermissions).toHaveBeenCalled()
    expect(
      wrapper.get<HTMLInputElement>('[data-permission-cell="admin|agents.approvals"]').element
        .checked,
    ).toBe(false)
  })

  it('shows "—" where a role cannot be given an action (it does not reach that screen)', async () => {
    const withAction = data()
    withAction.pages.push({
      key: 'passport.return',
      label: 'Return passports to their owners',
      group: 'Passport actions',
      roles: {
        admin: { allowed: false, default: false, available: false },
        operation_head: { allowed: true, default: true, available: true },
      },
    })
    vi.mocked(fetchPermissions).mockResolvedValue(withAction)
    await mountPage()

    expect(wrapper.find('[data-permission-unavailable="admin|passport.return"]').exists()).toBe(
      true,
    )
    expect(wrapper.find('[data-permission-cell="admin|passport.return"]').exists()).toBe(false)
    expect(wrapper.find('[data-permission-cell="operation_head|passport.return"]').exists()).toBe(
      true,
    )
  })

  it('shows each page with its actions right under it, and labels shared actions', async () => {
    const role = (allowed: boolean) => ({ allowed, default: allowed, available: true })
    const roles = { admin: role(false), operation_head: role(true) }
    vi.mocked(fetchPermissions).mockResolvedValue({
      roles: ROLES,
      changes: [],
      pages: [
        { key: 'flow.medical', label: 'Medical', group: 'Passport flow', kind: 'page', roles },
        {
          key: 'medical.result',
          label: 'Medical date and Fit / Unfit result',
          group: 'Passport flow',
          kind: 'action',
          parent: 'flow.medical',
          roles,
        },
        { key: 'flow.step.visa', label: 'Visa', group: 'Passport flow', kind: 'page', roles },
        {
          key: 'steps.record',
          label: 'Record step actions',
          group: 'Passport flow',
          kind: 'action',
          parent: 'flow.steps',
          roles,
        },
      ],
    })
    await mountPage()

    const rows = wrapper
      .findAll('tbody tr')
      .map(
        (tr) =>
          tr.attributes('data-permission-kind') ??
          (tr.attributes('data-permission-label') !== undefined ? 'label' : 'group'),
      )
    expect(rows).toEqual(['group', 'page', 'action', 'page', 'label', 'action'])
    expect(wrapper.get('[data-permission-row="medical.result"]').text()).toContain('↳')
    expect(wrapper.get('[data-permission-label]').text()).toBe('On every step page')
  })
})
