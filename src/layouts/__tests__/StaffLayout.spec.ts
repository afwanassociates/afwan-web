import { describe, it, expect, afterEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import StaffLayout from '../StaffLayout.vue'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import { WORKFLOW_CONFIG } from '@/test/workflowFixtures'
import type { Role } from '@/types/auth'

vi.mock('@/api/accounts', () => ({
  fetchApprovalSummary: vi.fn(async () => ({ pending: 2, returned_mine: 1, is_approver: true })),
}))
vi.mock('@/api/agents', () => ({
  fetchAgentApprovalCount: vi.fn(async () => 3),
  fetchAgentChangeCount: vi.fn(async () => 1),
}))
vi.mock('@/api/reports', () => ({
  fetchReportSummary: vi.fn(async () => ({ total: 25, returned: 4 })),
}))
vi.mock('@/api/workflow', () => ({
  fetchWorkflowSummary: vi.fn(async () => ({
    steps: [],
    step1: { total_all: 24, total_active: 20, incomplete: 3 },
    step2: { not_started: 12, pending: 7, fit: 5, expiring_soon: 1, expired: 2, unfit: 4 },
    step3: { enabled: false, ready: 0 },
    // The badge is the Pending tab's count (step_tabs), not the stage's.
    stages: { calling: { total: 5, waiting: 9, in_process: 1, rejected: 1 } },
    step_tabs: { calling: { pending: 3, permitted: 2 } },
  })),
  fetchWorkflowConfig: vi.fn(async () => WORKFLOW_CONFIG),
}))

let wrapper: VueWrapper

const Empty = { template: '<div />' }
const ROUTE_NAMES = [
  'settings-countries',
  'home',
  'login',
  'staff-super-admin',
  'staff-admin',
  'staff-data-entry',
  'staff-accounts',
  'staff-accounts-head',
  'staff-operation-head',
  'staff-users',
  'passports',
  'passport-new',
  'all-passports',
  'returned-passports',
  'medical',
  'unfit',
  'companies',
  'reference-report',
  'admin-companies',
  'admin-references',
  'admin-medical-centers',
  'accounts-parties',
  'accounts-cash-summary',
  'accounts-owner-loans',
  'accounts-approvals',
  'payment-report',
  'accounts-party-rates',
  'accounts-agent-payments',
  'accounts-malaysia-agent-payments',
  'accounts-malaysia-agents',
  'accounts-bank-accounts',
  'accounts-expense-types',
  'recruitment-agents',
  'agent-approvals',
  'agent-report',
  'agent-changes',
]

/** Pages whose menu item is highlighted by their real address (a report group's tabs). */
const REAL_PATHS: Record<string, string> = {
  companies: '/reports/companies',
  'reference-report': '/reports/references',
  'agent-report': '/staff/agents/report',
}

async function mountAs(role: Role, path = '/home') {
  const pinia = createPinia()
  setActivePinia(pinia)
  const auth = useAuthStore()
  auth.user = makeUser({ role })
  auth.isReady = true
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      ...ROUTE_NAMES.map((name) => ({
        path: REAL_PATHS[name] ?? `/${name}`,
        name,
        component: Empty,
      })),
      { path: '/:step', name: 'step-page', component: Empty },
      { path: '/admin/settings', name: 'settings', component: Empty },
      { path: '/admin/settings/countries', name: 'settings-page', component: Empty },
    ],
  })
  await router.push(path)
  wrapper = mount(StaffLayout, { global: { plugins: [pinia, router] } })
}

const navLabels = () =>
  wrapper.findAll('nav[aria-label="Staff portal"] a').map((a) => a.find('[data-label]').text())

afterEach(() => wrapper.unmount())

describe('StaffLayout menu', () => {
  it.each(['data_entry', 'accounts'] as const)('hides "Settings" from %s', async (role) => {
    await mountAs(role)

    expect(navLabels()).not.toContain('Settings')
  })

  it('shows "Settings" to the super admin only, not the admin', async () => {
    await mountAs('super_admin')
    expect(navLabels()).toContain('Settings')
    wrapper.unmount()

    await mountAs('admin')
    expect(navLabels()).not.toContain('Settings')
    expect(navLabels()).not.toContain('Users')
  })

  it('shows the company name as text at the top of the sidebar, with no logo image', async () => {
    await mountAs('admin')

    expect(wrapper.get('[data-brand]').text()).toBe('Afwan Associates Ltd')
    expect(wrapper.find('aside img').exists()).toBe(false)
  })

  it('links "Settings" to the settings overview and highlights it on every settings page', async () => {
    await mountAs('super_admin', '/admin/settings/countries')

    const settings = wrapper
      .findAll('nav[aria-label="Staff portal"] a')
      .find((a) => a.text() === 'Settings')!
    expect(settings.attributes('href')).toBe('/admin/settings')
    expect(settings.attributes('aria-current')).toBe('page')
    expect(settings.classes()).toContain('bg-white/15')
  })

  it.each([
    [
      'super_admin',
      [
        'Dashboard',
        'Payment Report',
        'Passport Report',
        'All Passports',
        'Returned Passports',
        'Approvals',
        'Users',
        'Settings',
      ],
    ],
    [
      'admin',
      [
        'Dashboard',
        'Payment Report',
        'Passport Report',
        'All Passports',
        'Returned Passports',
        'Approvals',
      ],
    ],
    [
      'data_entry',
      [
        'Dashboard',
        'Passport Report',
        'All Passports',
        'Returned Passports',
        'Add Passport',
        'Passport Entry List',
        'Medical',
        'Calling / Work Permit',
        'Visa',
        'BMET Clearance',
        'Flight',
      ],
    ],
    [
      'operation_head',
      [
        'Dashboard',
        'Passport Report',
        'All Passports',
        'Returned Passports',
        'Add Passport',
        'Passport Entry List',
        'Medical',
        'Calling / Work Permit',
        'Visa',
        'BMET Clearance',
        'Flight',
        'Recruitment Agent Approvals',
        'Companies',
        'References',
        'Medical Centers',
        'Recruitment Agents',
        'Users',
      ],
    ],
    [
      'accounts',
      [
        'Dashboard',
        'Payment Report',
        'Passport Report',
        'All Passports',
        'Returned Passports',
        'Party / Owner',
        'Cash Management',
        'Owner loans',
        'My entries',
      ],
    ],
    [
      'accounts_head',
      [
        'Dashboard',
        'Payment Report',
        'Passport Report',
        'All Passports',
        'Returned Passports',
        'Party / Owner',
        'Party Rates',
        'Cash Management',
        'Owner loans',
        'Malaysia Agents',
        'Bank Accounts',
        'Expense Types',
        'Approvals',
        'Agent Change',
        'Users',
      ],
    ],
  ] as const)('shows %s one "Dashboard" and its own screens', async (role, labels) => {
    await mountAs(role)

    expect(navLabels()).toEqual(labels)
  })

  it.each(['super_admin', 'admin', 'data_entry', 'accounts'] as const)(
    'shows %s one "Passport Report" link, highlighted on each of its tabs',
    async (role) => {
      for (const path of ['/reports/companies', '/reports/references', '/staff/agents/report']) {
        await mountAs(role, path)
        const link = wrapper
          .findAll('nav[aria-label="Staff portal"] a')
          .find((a) => a.find('[data-label]').text() === 'Passport Report')!
        // The first tab (user, 2026-12-21: Reference, Processing Agent, then Company).
        expect(link.attributes('href')).toBe('/reports/references')
        expect(link.attributes('aria-current')).toBe('page')
        wrapper.unmount()
      }
      await mountAs(role)
    },
  )

  it.each([
    ['operation_head', true],
    ['accounts_head', false],
    ['admin', false],
    ['super_admin', false],
    ['data_entry', false],
    ['accounts', false],
  ] as const)(
    '"Companies", "References" and "Medical Centers" in the sidebar for %s: %s',
    async (role, shown) => {
      await mountAs(role)

      const hrefs = wrapper
        .findAll('nav[aria-label="Staff portal"] a')
        .map((a) => a.attributes('href'))
      expect(hrefs.includes('/admin-companies')).toBe(shown)
      expect(hrefs.includes('/admin-references')).toBe(shown)
      expect(hrefs.includes('/admin-medical-centers')).toBe(shown)
    },
  )

  it('shows the four steps as top-level items right after Medical, with no "Process" heading', async () => {
    await mountAs('data_entry')
    await flushPromises()

    const nav = wrapper.get('nav[aria-label="Staff portal"]')
    expect(nav.text()).not.toMatch(/\bprocess\b/i)
    expect(nav.find('[data-group]').exists()).toBe(false)
    // Every item is a direct child of the one list, like Medical.
    const items = nav.findAll(':scope > ul > li > a')
    const labels = items.map((a) => a.get('[data-label]').text())
    const medical = labels.indexOf('Medical')
    expect(labels.slice(medical, medical + 5)).toEqual([
      'Medical',
      'Calling / Work Permit',
      'Visa',
      'BMET Clearance',
      'Flight',
    ])
    const hrefs = items.map((a) => a.attributes('href'))
    expect(hrefs.slice(medical + 1, medical + 5)).toEqual(['/calling', '/visa', '/bmet', '/flight'])
    // Same link classes and badge as Medical.
    const medicalLink = items[medical]!
    const calling = items[medical + 1]!
    expect(calling.classes()).toEqual(medicalLink.classes())
    expect(calling.get('[data-badge]').text()).toBe('3 pending')
    expect(calling.get('[data-badge]').classes()).toEqual(medicalLink.get('[data-badge]').classes())
  })

  it('opens Cash Management on its Summary tab (user, 2026-12-24)', async () => {
    await mountAs('accounts')
    const link = wrapper
      .findAll('nav[aria-label="Staff portal"] a')
      .find((a) => a.text().includes('Cash Management'))!
    expect(link.attributes('href')).toBe('/accounts-cash-summary')
  })

  it('highlights the open step page only', async () => {
    await mountAs('data_entry', '/visa')
    await flushPromises()

    const link = (href: string) => wrapper.get(`nav[aria-label="Staff portal"] a[href="${href}"]`)
    expect(link('/visa').attributes('aria-current')).toBe('page')
    expect(link('/visa').classes()).toContain('bg-white/15')
    expect(link('/calling').attributes('aria-current')).toBeUndefined()
    expect(link('/medical').attributes('aria-current')).toBeUndefined()
  })

  it.each([
    ['super_admin', '/staff-super-admin'],
    ['admin', '/staff-admin'],
    ['data_entry', '/staff-data-entry'],
    ['accounts', '/staff-accounts'],
  ] as const)('links "Dashboard" to the %s dashboard only', async (role, href) => {
    await mountAs(role)

    const dashboard = wrapper.findAll('nav[aria-label="Staff portal"] a')[0]!
    expect(dashboard.attributes('href')).toBe(href)
  })

  it.each(['data_entry', 'accounts', 'admin', 'super_admin'] as const)(
    'shows the passport counts on "All Passports" (returned left out) and "Returned Passports" for %s',
    async (role) => {
      await mountAs(role)
      await flushPromises()

      const link = (label: string) =>
        wrapper
          .findAll('nav[aria-label="Staff portal"] a')
          .find((a) => a.find('[data-label]').text() === label)!
      expect(link('All Passports').find('[data-badge]').text()).toBe('21 passports')
      expect(link('Returned Passports').find('[data-badge]').text()).toBe('4 returned')
    },
  )

  it('shows the pending count on "Medical" (Unfit is a tab of Medical, not a menu item)', async () => {
    await mountAs('data_entry')
    await flushPromises()

    const link = (label: string) =>
      wrapper
        .findAll('nav[aria-label="Staff portal"] a')
        .find((a) => a.find('[data-label]').text() === label)!
    expect(link('Medical').find('[data-badge]').text()).toBe('7 pending')
    // Passport Entry List: the passports still waiting for a medical slip.
    expect(link('Passport Entry List').find('[data-badge]').text()).toBe(
      '12 waiting for a medical slip',
    )
    expect(navLabels()).not.toContain('Unfit Passports')
  })
  it('puts Companies, References, Medical Centers, Recruitment Agents and Users in a Manage dropdown for the operations head', async () => {
    await mountAs('operation_head')

    const toggle = wrapper.get('[data-nav-group="manage"]')
    const group = wrapper.get('#nav-group-manage')
    expect(toggle.text()).toBe('Manage')
    expect(wrapper.find('[data-nav-group="master-data"]').exists()).toBe(false)
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(group.attributes('style')).toContain('display: none')

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(group.attributes('style') ?? '').not.toContain('display: none')
    expect(group.findAll('[data-label]').map((l) => l.text())).toEqual([
      'Companies',
      'References',
      'Medical Centers',
      'Recruitment Agents',
      'Users',
    ])
  })

  it('puts Payment Report first in the Reports dropdown (super admin, admin, accounts head)', async () => {
    for (const role of ['super_admin', 'admin', 'accounts_head'] as const) {
      await mountAs(role)
      await wrapper.get('[data-nav-group="reports"]').trigger('click')
      expect(wrapper.get('#nav-group-reports').findAll('[data-label]')[0]!.text()).toBe(
        'Payment Report',
      )
      wrapper.unmount()
    }
    await mountAs('operation_head')
    await wrapper.get('[data-nav-group="reports"]').trigger('click')
    expect(wrapper.get('#nav-group-reports').text()).not.toContain('Payment Report')
  })

  it('opens the first Payment Report tab the role may open', async () => {
    const href = () => wrapper.get('#nav-group-reports').findAll('a')[0]!.attributes('href')
    await mountAs('accounts_head')
    await wrapper.get('[data-nav-group="reports"]').trigger('click')
    expect(href()).toBe('/payment-report')
    wrapper.unmount()

    // Accounts staff have the two agent tabs only.
    await mountAs('accounts')
    await wrapper.get('[data-nav-group="reports"]').trigger('click')
    expect(href()).toBe('/accounts-agent-payments')
  })

  it('puts Passport Report in the Reports dropdown under Dashboard', async () => {
    await mountAs('operation_head')

    const toggle = wrapper.get('[data-nav-group="reports"]')
    expect(toggle.text()).toBe('Reports')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(
      wrapper
        .get('#nav-group-reports')
        .findAll('[data-label]')
        .map((l) => l.text()),
    ).toEqual(['Passport Report'])
    // Not loose in the menu any more.
    expect(wrapper.findAll('nav > ul > li > a [data-label]').map((l) => l.text())).not.toContain(
      'Passport Report',
    )
  })

  it('keeps the Reports dropdown open on one of its pages', async () => {
    await mountAs('operation_head', '/staff/agents/report')

    expect(wrapper.get('[data-nav-group="reports"]').attributes('aria-expanded')).toBe('true')
  })

  it('keeps the Manage dropdown open on one of its pages', async () => {
    await mountAs('operation_head', '/admin-companies')

    expect(wrapper.get('[data-nav-group="manage"]').attributes('aria-expanded')).toBe('true')
  })

  it('puts Change password and Logout in the profile dropdown, for every role', async () => {
    for (const role of [
      'data_entry',
      'operation_head',
      'accounts_head',
      'accounts',
      'admin',
    ] as const) {
      await mountAs(role)
      const menu = wrapper.get('[data-profile-menu]')
      expect(menu.attributes('style')).toContain('display: none')

      await wrapper.get('[data-profile-toggle]').trigger('click')
      expect(wrapper.get('[data-profile-toggle]').attributes('aria-expanded')).toBe('true')
      expect(menu.attributes('style') ?? '').not.toContain('display: none')
      // Only the two actions: no name / role block inside the menu.
      expect(menu.findAll('[role="menuitem"]').map((b) => b.text())).toEqual([
        'Change password',
        'Logout',
      ])
      expect(menu.find('[data-change-password-open]').text()).toBe('Change password')
      expect(menu.find('[data-logout]').text()).toBe('Logout')
      wrapper.unmount()
    }

    // The super admin: Logout only (their password is reset with the existing feature).
    await mountAs('super_admin')
    await wrapper.get('[data-profile-toggle]').trigger('click')
    expect(wrapper.find('[data-profile-menu] [data-change-password-open]').exists()).toBe(false)
    expect(wrapper.get('[data-profile-menu] [data-logout]').text()).toBe('Logout')
  })

  it('opens the Change password dialog from the menu and closes the menu', async () => {
    await mountAs('operation_head')
    await wrapper.get('[data-profile-toggle]').trigger('click')
    await wrapper.get('[data-change-password-open]').trigger('click')

    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-profile-toggle]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-change-password]').exists()).toBe(true)
  })

  it('closes the menu on a click outside it', async () => {
    await mountAs('data_entry')
    await wrapper.get('[data-profile-toggle]').trigger('click')

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-profile-toggle]').attributes('aria-expanded')).toBe('false')
  })

  it("shows the pages the user's permissions allow (Settings → Permissions)", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const auth = useAuthStore()
    // An admin given Agent Approvals and Companies, without the reports.
    auth.user = makeUser({ role: 'admin', permissions: ['agents.approvals', 'manage.companies'] })
    auth.isReady = true
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        ...ROUTE_NAMES.map((name) => ({ path: `/${name}`, name, component: Empty })),
        { path: '/:step', name: 'step-page', component: Empty },
        { path: '/admin/settings', name: 'settings', component: Empty },
      ],
    })
    await router.push('/home')
    wrapper = mount(StaffLayout, { global: { plugins: [pinia, router] } })

    const labels = navLabels()
    expect(labels).toContain('Recruitment Agent Approvals')
    expect(labels).toContain('Companies')
    expect(labels).not.toContain('References')
    expect(labels).not.toContain('Passport Report')
    expect(labels).not.toContain('All Passports')
    expect(wrapper.find('[data-nav-group="reports"]').exists()).toBe(false)
  })

  it('hides the passport flow pages taken away (Settings → Permissions)', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const auth = useAuthStore()
    auth.user = makeUser({
      role: 'data_entry',
      permissions: ['flow.entry_list', 'flow.step.calling', 'report.companies'],
    })
    auth.isReady = true
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        ...ROUTE_NAMES.map((name) => ({ path: `/${name}`, name, component: Empty })),
        { path: '/:step', name: 'step-page', component: Empty },
        { path: '/admin/settings', name: 'settings', component: Empty },
      ],
    })
    await router.push('/home')
    wrapper = mount(StaffLayout, { global: { plugins: [pinia, router] } })
    await flushPromises()

    const labels = navLabels()
    expect(labels).toContain('Passport Entry List')
    expect(labels).not.toContain('Add Passport')
    expect(labels).not.toContain('Medical')
  })
})

describe('StaffLayout menu links', () => {
  // The menu test's own router lists these names; each must be a real page, or the menu's
  // link throws and the whole staff layout goes blank (user, 2026-12-14: the accounts head's
  // dashboard showed nothing while Bank Accounts had a link but no route).
  it('points only at pages the app has', async () => {
    const { default: appRouter } = await import('@/router')
    expect(ROUTE_NAMES.filter((name) => !appRouter.hasRoute(name))).toEqual([])
  })
})
