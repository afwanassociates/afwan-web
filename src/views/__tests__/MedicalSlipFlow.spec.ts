import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import MedicalView from '../MedicalView.vue'
import PassportListView from '../PassportListView.vue'
import { listPassports } from '@/api/passports'
import { useAuthStore } from '@/stores/auth'
import { makePassport, makeUser, notStartedPassport } from '@/test/helpers'
import { WORKFLOW_CONFIG } from '@/test/workflowFixtures'
import type { Role } from '@/types/auth'
import type { PassportEntry, PassportFilters } from '@/types/passport'

vi.mock('@/api/passports', () => ({
  listPassports: vi.fn(),
  getPassport: vi.fn(),
  deletePassport: vi.fn(),
}))
vi.mock('@/api/medical', () => ({
  updateMedicalSlip: vi.fn(),
  recordMedicalResult: vi.fn(),
  updateMedicalDate: vi.fn(),
}))
vi.mock('@/api/medicalCenters', () => ({
  searchMedicalCenters: vi.fn(async () => [{ id: 3, name: 'Meem Medical Center' }]),
  createMedicalCenter: vi.fn(),
}))
vi.mock('@/api/workflow', () => ({
  fetchWorkflowConfig: vi.fn(async () => WORKFLOW_CONFIG),
  fetchWorkflowSummary: vi.fn(async () => ({
    steps: [],
    step1: { total_all: 2, total_active: 2, incomplete: 0 },
    step2: { not_started: 1, pending: 1, fit: 0, expiring_soon: 0, expired: 0, unfit: 0 },
    step3: { enabled: false, ready: 0 },
  })),
}))
vi.mock('@/api/countries', () => ({
  fetchCountries: vi.fn(async () => []),
  fetchDefaults: vi.fn(async () => ({
    default_company_country_code: 'MY',
    default_passport_country_code: null,
  })),
}))
vi.mock('@/api/companies', () => ({ searchCompanies: vi.fn(async () => []) }))
vi.mock('@/api/references', () => ({ searchReferences: vi.fn(async () => []) }))

const page = (data: PassportEntry[]) => ({
  data,
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 15,
    total: data.length,
    from: 1,
    to: data.length,
  },
})

/** Just created: no medical slip, so medical "not started". */
const NEW_PASSPORT = makePassport({ id: 50, passport_number: 'NW5000001', ...notStartedPassport() })
/** After the slip date is saved: medical pending. */
const WITH_SLIP = makePassport({
  id: 50,
  passport_number: 'NW5000001',
  medical_slip: { date: '2026-10-05', medical_center: null },
  medical_status: 'pending',
  current_stage: 'medical',
  stage_status: 'pending',
})

let wrapper: VueWrapper

async function mountAt(path: string, role: Role = 'data_entry') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role })
  const Empty = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/passports', name: 'passports', component: PassportListView },
      { path: '/medical', name: 'medical', component: MedicalView },
      { path: '/passports/new', name: 'passport-new', component: Empty },
      { path: '/agent-groups', name: 'agent-groups', component: Empty },
      { path: '/passports/:id', name: 'passport-detail', component: Empty },
      { path: '/passports/:id/edit', name: 'passport-edit', component: Empty },
      { path: '/all-passports', name: 'all-passports', component: Empty },
      { path: '/process', name: 'process', component: Empty },
      { path: '/:step', name: 'step-page', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [pinia, router] } })
  await flushPromises()
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => wrapper.unmount())

describe('a new passport', () => {
  it('appears in the Passport list (stage passport), without a single "Add medical slip"', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([NEW_PASSPORT]))
    await mountAt('/passports')

    expect(listPassports).toHaveBeenCalledWith(expect.objectContaining({ stage: 'passport' }))
    expect(wrapper.findAll('tr[data-row]')).toHaveLength(1)
    // Slips are added by ticking passports on Ready for Medical (user, 2026-12-27).
    expect(wrapper.find('[data-slip-action]').exists()).toBe(false)
  })

  it('is not listed in Medical → Pending', async () => {
    // Pending asks the API for slip-entered passports only…
    vi.mocked(listPassports).mockImplementation(async (filters: PassportFilters) =>
      // …and even if a not-started passport came back, the tab would not show it.
      filters.medical_status === 'pending' ? page([NEW_PASSPORT]) : page([]),
    )
    await mountAt('/medical')

    expect(listPassports).toHaveBeenCalledWith(
      expect.objectContaining({ medical_status: 'pending' }),
    )
    expect(wrapper.text()).not.toContain('NW5000001')
    expect(wrapper.find('[data-empty]').exists()).toBe(true)
    // The tab counts Pending only; not-started passports are not mentioned on this page.
    expect(wrapper.get('#medical-tab-pending [data-tab-count]').text()).toBe('1')
    expect(wrapper.find('[data-not-started-hint]').exists()).toBe(false)
  })

  it('lists slip-entered passports in Medical → Pending with the date and Fit / Unfit actions', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([WITH_SLIP]))
    await mountAt('/medical')

    const pending = wrapper.get('tr[data-row]')
    expect(pending.text()).toContain('NW5000001')
    expect(pending.text()).toContain('05-10-2026') // the slip date
    expect(pending.text()).toContain('Not added')
    expect(pending.find('button[data-result="fit"]').exists()).toBe(true)
  })
})

describe('the Medical page keeps its tabs', () => {
  it('shows the five tabs', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([WITH_SLIP]))
    await mountAt('/medical')

    expect(wrapper.findAll('[role="tab"]').map((t) => t.text().replace(/\s*\S+$/, ''))).toEqual([
      'Pending medical',
      'Fit (valid)',
      'Expiring soon',
      'Expired',
      'Unfit',
    ])
  })
})
