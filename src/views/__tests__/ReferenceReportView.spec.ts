import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import ReferenceReportView from '../ReferenceReportView.vue'
import ReferenceView from '../ReferenceView.vue'
import { searchReferences } from '@/api/references'
import {
  downloadReferenceReportCsv,
  fetchAllReferencePassports,
  fetchReferencePassports,
  fetchReferenceReport,
  fetchReportReferences,
} from '@/api/reports'
import { downloadCsvRows, printPage } from '@/lib/printList'
import { useAuthStore } from '@/stores/auth'
import { httpError, makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'
import type { CompanyCounts, ReferenceReport, ReferenceReportRow } from '@/types/report'

vi.mock('@/api/reports', () => ({
  fetchReferenceReport: vi.fn(),
  downloadReferenceReportCsv: vi.fn(async () => 'reference-report-27-10-2026.csv'),
  fetchReferencePassports: vi.fn(),
  fetchAllReferencePassports: vi.fn(),
  downloadReferencePassportsCsv: vi.fn(async () => 'reference-abdul-karim-passports.csv'),
  fetchCompanyReport: vi.fn(async () => ({ data: [] })),
  fetchReportReferences: vi.fn(async () => []),
}))
vi.mock('@/lib/printList', async (original) => ({
  ...(await original<typeof import('@/lib/printList')>()),
  downloadCsvRows: vi.fn(),
  printPage: vi.fn(),
}))
vi.mock('@/api/companies', () => ({ searchCompanies: vi.fn(async () => []) }))
vi.mock('@/api/references', () => ({ searchReferences: vi.fn(async () => []) }))

const COUNTS: CompanyCounts = {
  total: 4,
  medical_fit: 2,
  medical_unfit: 1,
  medical_pending: 0,
  not_started: 1,
  ready_for_medical: 0,
  calling_done: 2,
  visa_done: 1,
  bmet_done: 1,
  flight_done: 1,
  in_process: 2,
  returned: 0,
}

function row(overrides: Partial<ReferenceReportRow>): ReferenceReportRow {
  return {
    id: 1,
    name: 'Abdul Karim',
    type: 'person',
    type_label: 'Person',
    phone: '01711-000000',
    is_active: true,
    ...COUNTS,
    ...overrides,
  }
}

const REPORT: ReferenceReport = {
  data: [
    row({ id: 1 }),
    row({ id: 2, name: 'Sea Star Overseas', type: 'agency', type_label: 'Agency', phone: null }),
  ],
  totals: { ...COUNTS, total: 8, in_process: 4 },
  filters: { reference: null, company: null },
  meta: { current_page: 1, last_page: 1, per_page: 50, total: 2 },
}

/** A page of passports for the lists (two pages of one). */
function passportsPage(page = 1, lastPage = 2) {
  return {
    data: [
      {
        id: 100 + page,
        entry_no: page,
        passport_name: `Passport ${page}`,
        passport_number: `A000${page}`,
        reference: { id: 1, name: 'Abdul Karim' },
        company: { id: 5, name: 'Gulf Star' },
        latest_status: { label: 'Medical pending', tone: 'amber' },
      },
    ],
    links: { first: null, last: null, prev: null, next: null },
    meta: {
      current_page: page,
      last_page: lastPage,
      per_page: 15,
      total: lastPage,
      from: page,
      to: page,
    },
  } as unknown as Awaited<ReturnType<typeof fetchReferencePassports>>
}

let wrapper: VueWrapper
let router: Router

async function mountAs(role: Role, path = '/reports/references', component = ReferenceReportView) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const auth = useAuthStore()
  auth.user = makeUser({ role })
  auth.isReady = true
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/reports/references', name: 'reference-report', component: ReferenceReportView },
      {
        path: '/reports/references/:id',
        name: 'reference-report-detail',
        component: ReferenceView,
      },
    ],
  })
  await router.push(path)
  wrapper = mount(component, { global: { plugins: [pinia, router] } })
  await flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchReferenceReport).mockResolvedValue(REPORT)
})
afterEach(() => wrapper.unmount())

describe('Reference report', () => {
  it('shows each passport once per reference, where it is now, without quota or balance', async () => {
    await mountAs('accounts')

    const headers = wrapper.findAll('thead th').map((th) => th.text().replace(/[↑↓]/g, '').trim())
    expect(headers).toEqual([
      'Reference',
      'Total',
      'Left over',
      'Ready for medical',
      'Medical slip',
      'Medical fit',
      'Calling done',
      'Visa done',
      'BMET done',
      'Flight done',
      'In process',
      'Returned',
      'Unfit',
    ])
    expect(wrapper.get('[data-count-note]').text()).toContain('Each passport is counted once')
    expect(wrapper.text()).not.toContain('Balance')
    expect(wrapper.text()).not.toContain('Quota')
    const first = wrapper.get('[data-reference-row="1"]')
    expect(first.text()).toContain('Abdul Karim')
    expect(first.text()).toContain('01711-000000')
    expect(first.text()).not.toContain('Person')
    expect(first.get('[data-count="total"]').text()).toBe('4')
    expect(wrapper.get('[data-totals] [data-total="total"]').text()).toBe('8')
    expect(wrapper.get('[data-totals]').text()).toContain('All 2 references')
  })

  it('shows the passports left over (waiting for an agent), ready for medical and medical pending', async () => {
    vi.mocked(fetchReferenceReport).mockResolvedValue({
      ...REPORT,
      data: [
        row({ id: 1, not_started: 5, ready_for_medical: 4, medical_pending: 3 }),
        row({ id: 2, name: 'Sea Star' }),
      ],
      totals: { ...REPORT.totals, not_started: 6, ready_for_medical: 4, medical_pending: 3 },
    })
    await mountAs('accounts')

    expect(wrapper.get('[data-reference-row="1"] [data-count="not_started"]').text()).toBe('5')
    expect(wrapper.get('[data-reference-row="1"] [data-count="ready_for_medical"]').text()).toBe(
      '4',
    )
    expect(wrapper.get('[data-totals] [data-total="ready_for_medical"]').text()).toBe('4')
    expect(wrapper.get('[data-reference-row="1"] [data-count="medical_pending"]').text()).toBe('3')
    expect(wrapper.get('[data-totals] [data-total="not_started"]').text()).toBe('6')

    await wrapper.get('[data-sort="not_started"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.sort).toBe('-not_started')
  })

  it('lists the passports behind a number in a dialog, page by page', async () => {
    vi.mocked(fetchReferenceReport).mockResolvedValue({
      ...REPORT,
      data: [row({ id: 1, medical_pending: 2 }), row({ id: 2, name: 'Sea Star' })],
      totals: { ...REPORT.totals, medical_pending: 2 },
    })
    vi.mocked(fetchReferencePassports).mockImplementation(async (_id, params) =>
      passportsPage(params?.page ?? 1),
    )
    await mountAs('accounts', '/reports/references?company_id=5')

    await wrapper
      .get('[data-reference-row="1"] [data-count="medical_pending"] [data-show-passports]')
      .trigger('click')
    await flushPromises()
    // A number does not open the reference page.
    expect(router.currentRoute.value.name).toBe('reference-report')
    expect(fetchReferencePassports).toHaveBeenLastCalledWith(1, {
      page: 1,
      per_page: 15,
      place: 'medical_pending',
      company_id: 5,
    })
    const dialog = wrapper.get('[data-place-passports]')
    expect(wrapper.text()).toContain('Abdul Karim — Medical slip')
    expect(dialog.text()).toContain('Passport 1')
    expect(dialog.get('[data-group="5"]').text()).toContain('Gulf Star')
    expect(dialog.get('[data-showing]').text()).toBe('Showing 1–1 of 2')

    await dialog.get('[data-next]').trigger('click')
    await flushPromises()
    expect(fetchReferencePassports).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ page: 2 }),
    )
    expect(wrapper.get('[data-place-passports]').text()).toContain('Passport 2')

    // Zero is not a link.
    expect(
      wrapper
        .find('[data-reference-row="2"] [data-count="medical_pending"] [data-show-passports]')
        .exists(),
    ).toBe(false)
  })

  it('exports and prints every passport behind a number, under the reference name and RL', async () => {
    vi.mocked(fetchReferenceReport).mockResolvedValue({
      ...REPORT,
      data: [row({ id: 1, code: 'PT-0001', rl_number: '1234', medical_pending: 2 })],
      filters: { reference: null, company: { id: 5, name: 'Gulf Star', country_code: 'MY' } },
    })
    vi.mocked(fetchReferencePassports).mockImplementation(async (_id, params) =>
      passportsPage(params?.page ?? 1),
    )
    await mountAs('accounts', '/reports/references?company_id=5')
    await wrapper
      .get('[data-reference-row="1"] [data-count="medical_pending"] [data-show-passports]')
      .trigger('click')
    await flushPromises()

    // Export CSV: both pages, 300 a page, not only the one shown.
    await wrapper.get('[data-place-passports] [data-export]').trigger('click')
    await flushPromises()
    expect(fetchReferencePassports).toHaveBeenCalledWith(1, {
      page: 2,
      per_page: 300,
      place: 'medical_pending',
      company_id: 5,
    })
    const [fileName, headings, rows] = vi.mocked(downloadCsvRows).mock.calls[0]!
    expect(fileName).toMatch(/^reference-pt-0001-medical-slip-\d\d-\d\d-\d{4}\.csv$/)
    expect(headings).toEqual([
      '#',
      'No.',
      'Name',
      'Passport no',
      'Reference',
      'Company',
      'Latest status',
    ])
    expect(rows.map((r) => r.slice(0, 4))).toEqual([
      ['1', '1', 'Passport 1', 'A0001'],
      ['2', '2', 'Passport 2', 'A0002'],
    ])

    // Print: the reference's name, code and RL number, then the list; no summary.
    await wrapper.get('[data-place-passports] [data-print-list]').trigger('click')
    await flushPromises()
    const [title, body] = vi.mocked(printPage).mock.calls[0]!
    expect(title).toBe('Abdul Karim')
    expect(body).toContain('<h1>Abdul Karim</h1>')
    expect(body).toContain('PT-0001 · RL 1234')
    expect(body).toContain('Company: Gulf Star · Passports: Medical slip')
    expect(body).toContain('Passport List (2)')
    expect(body).not.toContain('Account Summary')
  })

  it("lists every reference's passports from a totals number", async () => {
    vi.mocked(fetchAllReferencePassports).mockResolvedValue(passportsPage(1, 1))
    await mountAs('admin', '/reports/references?type=agency')

    await wrapper
      .get('[data-totals] [data-total="in_process"] [data-show-passports]')
      .trigger('click')
    await flushPromises()
    expect(fetchAllReferencePassports).toHaveBeenCalledWith(
      expect.objectContaining({ place: 'in_process', type: 'agency', page: 1 }),
    )
    expect(wrapper.text()).toContain('All references — In process')
    // The Reference column, since the passports are of many references.
    expect(wrapper.get('[data-place-passports]').text()).toContain('Abdul Karim')
  })

  it('keeps the column headers and the totals in view while the table scrolls', async () => {
    await mountAs('accounts')
    expect(wrapper.get('[data-table-scroll]').classes()).toContain('overflow-auto')
    expect(wrapper.get('[data-report-table] thead').classes()).toContain('sticky')
    expect(wrapper.get('[data-report-table] tfoot').classes()).toContain('sticky')
  })

  it('reads the type, sort and page from the URL and sorts by a column', async () => {
    await mountAs('admin', '/reports/references?type=agency&sort=-total&page=2')

    expect(fetchReferenceReport).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'agency', sort: '-total', page: 2 }),
    )
    await wrapper.get('button[data-sort="in_process"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ type: 'agency', sort: '-in_process' })
  })

  it('filters by type and clears the filters', async () => {
    await mountAs('data_entry')

    await wrapper.get('select[data-type-filter]').setValue('person')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ type: 'person' })
    expect(fetchReferenceReport).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'person' }),
    )

    await wrapper.get('[data-clear-filters]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('uses the data-entry lookup for the passport team and the report options for others', async () => {
    await mountAs('operation_head')
    await wrapper.get('[data-reference-filter] input').setValue('kar')
    await new Promise((resolve) => setTimeout(resolve, 350))
    await flushPromises()
    expect(searchReferences).toHaveBeenCalled()
    wrapper.unmount()

    await mountAs('accounts_head')
    await wrapper.get('[data-reference-filter] input').setValue('kar')
    await new Promise((resolve) => setTimeout(resolve, 350))
    await flushPromises()
    expect(fetchReportReferences).toHaveBeenCalled()
  })

  it('opens a reference from its name only', async () => {
    vi.mocked(fetchReferencePassports).mockResolvedValue({
      data: [],
      links: { first: null, last: null, prev: null, next: null },
      meta: { current_page: 1, last_page: 1, per_page: 15, total: 0, from: null, to: null },
    })
    await mountAs('super_admin')

    // Only the name opens it: a click elsewhere on the row does nothing.
    await wrapper.get('[data-reference-row="2"] td').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('reference-report')

    await wrapper.get('[data-reference-row="2"] [data-reference-link]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('reference-report-detail')
    expect(router.currentRoute.value.params.id).toBe('2')
  })

  it('exports the report with the same filters', async () => {
    await mountAs('accounts', '/reports/references?type=person&sort=name')

    await wrapper.get('button[data-export]').trigger('click')
    await flushPromises()
    expect(downloadReferenceReportCsv).toHaveBeenCalledWith({
      reference_id: undefined,
      company_id: undefined,
      type: 'person',
      sort: 'name',
    })
  })

  it('shows an error with a retry button', async () => {
    vi.mocked(fetchReferenceReport).mockRejectedValueOnce(httpError(500))
    await mountAs('accounts')

    expect(wrapper.find('[data-error]').exists()).toBe(true)
    await wrapper.get('[data-error] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-reference-row="1"]').exists()).toBe(true)
  })
})

describe('Reference page', () => {
  beforeEach(() => {
    vi.mocked(fetchReferencePassports).mockResolvedValue({
      data: [],
      links: { first: null, last: null, prev: null, next: null },
      meta: { current_page: 1, last_page: 1, per_page: 15, total: 0, from: null, to: null },
    })
  })

  it('shows the reference, its counts and its passports, with an export', async () => {
    vi.mocked(fetchReferenceReport).mockResolvedValue({ ...REPORT, data: [row({ id: 9 })] })
    await mountAs('accounts', '/reports/references/9', ReferenceView)

    expect(fetchReferencePassports).toHaveBeenCalledWith(9, { page: 1, per_page: 15 })
    expect(wrapper.get('h1').text()).toBe('Abdul Karim')
    expect(wrapper.get('[data-header]').text()).toContain('Person · 01711-000000')
    expect(wrapper.get('[data-mini="total"]').text()).toContain('4')
    expect(wrapper.find('[data-balance]').exists()).toBe(false)
  })

  it('lists the passports company-wise, and a count card filters them', async () => {
    vi.mocked(fetchReferenceReport).mockResolvedValue({ ...REPORT, data: [row({ id: 9 })] })
    const passport = (id: number, company: { id: number; name: string } | null) => ({
      ...passportsPage(1, 1).data[0]!,
      id,
      passport_name: `Passport ${id}`,
      company,
      workflow: { steps: [] },
    })
    vi.mocked(fetchReferencePassports).mockResolvedValue({
      ...passportsPage(1, 1),
      data: [
        passport(1, { id: 5, name: 'Alpha Works' }),
        passport(2, { id: 5, name: 'Alpha Works' }),
        passport(3, { id: 6, name: 'Gulf Star' }),
        passport(4, null),
      ],
      group_by: 'company',
      group_counts: [
        { id: 5, count: 7 },
        { id: 6, count: 1 },
        { id: null, count: 2 },
      ],
    } as unknown as Awaited<ReturnType<typeof fetchReferencePassports>>)
    await mountAs('accounts', '/reports/references/9', ReferenceView)

    // One heading per company, with its count over every page; then its passports.
    const headings = wrapper.findAll('[data-group]').map((g) =>
      g
        .findAll('span')
        .map((t) => t.text())
        .join(' '),
    )
    expect(headings).toEqual([
      'Alpha Works 7 passports',
      'Gulf Star 1 passport',
      'No company 2 passports',
    ])
    expect(wrapper.find('[data-companies]').exists()).toBe(false)

    await wrapper.get('[data-mini="in_process"] button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.place).toBe('in_process')
    expect(fetchReferencePassports).toHaveBeenLastCalledWith(9, {
      page: 1,
      per_page: 15,
      place: 'in_process',
    })
    expect(wrapper.get('[data-list-filter]').text()).toContain('In process')

    await wrapper.get('[data-show-all]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-list-filter]').exists()).toBe(false)
    expect(router.currentRoute.value.query.place).toBeUndefined()
  })

  it('says when the reference does not exist', async () => {
    vi.mocked(fetchReferencePassports).mockRejectedValue(httpError(404))
    await mountAs('admin', '/reports/references/404', ReferenceView)

    expect(wrapper.find('[data-not-found]').exists()).toBe(true)
  })
})
