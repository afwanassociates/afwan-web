import { describe, expect, it, vi } from 'vitest'
import router from '@/router'
import { PASSPORT_TABS, PAYMENT_TABS } from '@/lib/reportTabs'

vi.mock('@/lib/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  CURRENT_USER_PATH: '/api/user',
}))

/** The tab group a page sits in: the layout route's tabs, or none. */
const tabsOf = (path: string) => {
  const match = router.resolve(path)
  const layout = match.matched.find((r) => r.props.default && 'tabs' in (r.props.default as object))
  return {
    name: match.name,
    tabs: (layout?.props.default as { tabs?: unknown } | undefined)?.tabs ?? null,
  }
}

describe('report tab groups (real routes)', () => {
  it.each([
    ['/reports/companies', 'companies'],
    ['/reports/references', 'reference-report'],
    ['/staff/agents/report', 'agent-report'],
  ])('keeps %s, now a Passport Report tab', (path, name) => {
    expect(tabsOf(path)).toEqual({ name, tabs: PASSPORT_TABS })
  })

  it.each([
    ['/payment-report', 'payment-report'],
    ['/payment-report/steps', 'payment-report-steps'],
    ['/payment-report/passports', 'payment-report-passports'],
    ['/accounts/agents', 'accounts-agent-payments'],
    ['/accounts/malaysia-agent-payments', 'accounts-malaysia-agent-payments'],
  ])('keeps %s, a Payment Report tab', (path, name) => {
    expect(tabsOf(path)).toEqual({ name, tabs: PAYMENT_TABS })
  })

  it.each([
    ['/reports/companies/4', 'company-report'],
    ['/reports/references/9', 'reference-report-detail'],
    ['/accounts/agents/3', 'accounts-agent-ledger'],
  ])('leaves %s outside the tabs', (path, name) => {
    expect(tabsOf(path)).toEqual({ name, tabs: null })
  })

  it('still sends /reports to the Company Report', () => {
    expect(router.resolve('/reports').matched.slice(-1)[0]?.redirect).toEqual({ name: 'companies' })
  })

  it('keeps each tab permission on its page', () => {
    for (const tab of [...PASSPORT_TABS, ...PAYMENT_TABS])
      expect(router.resolve({ name: tab.name }).meta.permission).toBe(tab.permission)
  })
})
