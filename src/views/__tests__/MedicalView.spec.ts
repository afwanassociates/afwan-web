import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import MedicalView from '../MedicalView.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useToast } from '@/composables/useToast'
import { addDays } from '@/lib/dates'
import SearchSelect from '@/components/SearchSelect.vue'
import { listPassports } from '@/api/passports'
import { useAuthStore } from '@/stores/auth'
import { makePassport, makeUser } from '@/test/helpers'
import { WORKFLOW_CONFIG } from '@/test/workflowFixtures'
import type { PassportEntry, PassportFilters } from '@/types/passport'
import type { Role } from '@/types/auth'

vi.mock('@/api/passports', () => ({
  listPassports: vi.fn(),
  getPassport: vi.fn(),
  updateEntryMode: vi.fn(),
  downloadMedicalCsv: vi.fn(async () => 'medical-pending-03-12-2026.csv'),
}))
// The standard validity comes from the settings (120 days here, to prove it is not hardcoded).
vi.mock('@/api/countries', () => ({
  fetchCountries: vi.fn(async () => []),
  fetchDefaults: vi.fn(async () => ({
    default_company_country_code: 'MY',
    default_passport_country_code: 'MY',
    medical_validity_days: 120,
    medical_expiring_soon_days: 14,
  })),
}))
vi.mock('@/api/medical', () => ({
  recordMedicalResult: vi.fn(),
  cancelMedicalResult: vi.fn(),
  updateMedicalDate: vi.fn(),
  updateMedicalSlip: vi.fn(),
}))
vi.mock('@/api/medicalCenters', () => ({
  searchMedicalCenters: vi.fn(async () => []),
  createMedicalCenter: vi.fn(),
}))
vi.mock('@/api/workflow', () => ({
  fetchWorkflowConfig: vi.fn(async () => WORKFLOW_CONFIG),
  fetchWorkflowSummary: vi.fn(async () => ({
    steps: [
      { key: 'passport', label: 'Passport', enabled: true, order: 1 },
      { key: 'medical', label: 'Medical', enabled: true, order: 2 },
      { key: 'flight', label: 'Flight', enabled: true, order: 6 },
    ],
    stages: { passport: { total: 1, not_started: 1 }, medical: { total: 3, pending: 2, unfit: 1 } },
    step1: { total_all: 5, total_active: 4, incomplete: 0 },
    step2: { not_started: 1, pending: 2, fit: 1, expiring_soon: 0, expired: 0, unfit: 1 },
    step3: { enabled: false, ready: 0 },
    completed: 3,
  })),
}))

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

const CENTER = { id: 2, name: 'Gulf Medical Center' }
const PENDING = makePassport({
  id: 60,
  medical_slip: { date: '2026-10-01', medical_center: CENTER },
  medical_center: CENTER,
})
const NO_CENTER = makePassport({
  id: 61,
  medical_slip: { date: '2026-10-02', medical_center: null },
  medical_center: null,
})

const TABS = ['pending', 'fit', 'expiring_soon', 'expired', 'unfit'] as const

let wrapper: VueWrapper
let router: Router

async function mountMedical(path = '/medical', role: Role = 'data_entry') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role })
  const Empty = { template: '<div />' }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/medical', name: 'medical', component: MedicalView },
      { path: '/passports', name: 'passports', component: Empty },
      { path: '/passports/:id', name: 'passport-detail', component: Empty },
      { path: '/passports/:id/edit', name: 'passport-edit', component: Empty },
      { path: '/process', name: 'process', component: Empty },
      { path: '/:step', name: 'step-page', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [pinia, router] } })
  await flushPromises()
}

const lastFilters = (): PassportFilters => {
  const calls = vi.mocked(listPassports).mock.calls
  return calls[calls.length - 1]![0]
}
const headers = () => wrapper.findAll('thead th').map((th) => th.text().trim())

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listPassports).mockResolvedValue(page([PENDING, NO_CENTER]))
})
afterEach(() => wrapper.unmount())

/** Opens a row's "⋯" menu (teleported to <body>) and returns its item labels. */
async function rowMenuItems(row: {
  get: (s: string) => { trigger: (e: string) => Promise<void> }
}) {
  await row.get('[data-row-menu]').trigger('click')
  await flushPromises()
  const items = [...document.body.querySelectorAll('[data-row-menu-items] [role="menuitem"]')].map(
    (el) => el.textContent?.trim() ?? '',
  )
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await flushPromises()
  return items
}

describe('Medical page', () => {
  it('shows no scan copy UI (lists only ever get has_scan)', async () => {
    await mountMedical()

    expect(wrapper.find('[data-scan-card]').exists()).toBe(false)
    expect(wrapper.find('tbody img, tbody object').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/scan copy/i)
  })

  it('shows the config-driven step bar with counts, but no "Completed" and no per-row stepper', async () => {
    await mountMedical()

    const bar = wrapper.get('nav[aria-label="Workflow steps"]')
    expect(bar.find('[data-step="passport"]').exists()).toBe(true)
    expect(
      bar.find('[data-step="medical"] [aria-current="step"]').exists() ||
        bar.find('[aria-current="step"]').exists(),
    ).toBe(true)
    expect(bar.find('[data-step="completed"]').exists()).toBe(false)
    expect(bar.find('[data-completed]').exists()).toBe(false)
    expect(bar.text()).not.toContain('Completed')
    expect(wrapper.find('tbody [data-mode="compact"]').exists()).toBe(false)
    expect(wrapper.find('tbody [data-state]').exists()).toBe(false)
  })

  it('Pending has search, company, medical centre and medical dates; result tabs have search, company and reference', async () => {
    await mountMedical()

    const labels = () =>
      wrapper
        .get('[role="search"]')
        .findAll('label')
        .map((l) => l.text().trim())
    expect(labels()).toEqual([
      'Search',
      'Filter by company',
      'Filter by medical centre',
      'Medical date from',
      'Medical date to',
    ])
    expect(wrapper.get('[role="search"]').find('select').exists()).toBe(false)

    await wrapper.get('#medical-tab-fit').trigger('click')
    await flushPromises()
    expect(labels()).toEqual(['Search', 'Filter by company', 'Search reference'])
    expect(wrapper.text()).not.toMatch(/Company country|Sort by|Any company|All countries/)
  })

  it('keeps the five tabs', async () => {
    await mountMedical()

    expect(wrapper.findAll('[role="tab"]')).toHaveLength(5)
  })

  it('asks for the tab in medical mode, with no sort (the API orders it)', async () => {
    await mountMedical('/medical?tab=unfit')

    const filters = lastFilters()
    expect(filters).toEqual(
      expect.objectContaining({ mode: 'medical', medical_status: 'unfit', page: 1 }),
    )
    expect(filters.sort).toBeUndefined()
    expect(filters.direction).toBeUndefined()
    expect(filters.company_id).toBeUndefined()
    expect(filters).not.toHaveProperty('company_country_code')
  })

  describe('company and reference searches', () => {
    const DESERT = { id: 3, name: 'Desert Rose', country_code: 'SA' }
    const companyFilter = () =>
      wrapper
        .findAllComponents(SearchSelect)
        .find((c) => (c.props() as Record<string, unknown>).label === 'Filter by company')!

    it('filters by company id 1 (it used to be dropped like page 1)', async () => {
      await mountMedical('/medical?tab=fit')

      companyFilter().vm.$emit('update:modelValue', { ...DESERT, id: 1, name: 'Sunway' })
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({ tab: 'fit', company_id: '1' })
      expect(lastFilters()).toEqual(expect.objectContaining({ company_id: 1 }))
    })

    it('choosing a company reloads the list with ?company_id=; clearing removes it', async () => {
      await mountMedical('/medical?tab=fit&q=rahim&page=2')
      const calls = vi.mocked(listPassports).mock.calls.length

      companyFilter().vm.$emit('update:modelValue', DESERT)
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({ tab: 'fit', q: 'rahim', company_id: '3' })
      // Regression: company_id used to count as an old key, so the list never reloaded.
      expect(vi.mocked(listPassports).mock.calls.length).toBe(calls + 1)
      expect(lastFilters()).toEqual(
        expect.objectContaining({ medical_status: 'fit', q: 'rahim', company_id: 3, page: 1 }),
      )

      companyFilter().vm.$emit('update:modelValue', null)
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({ tab: 'fit', q: 'rahim' })
      expect(lastFilters().company_id).toBeUndefined()
    })

    it('sends ?reference= on the result tabs (debounced)', async () => {
      vi.useFakeTimers()
      try {
        await mountMedical('/medical?tab=fit&q=rahim')

        await wrapper.get('input[data-reference-search]').setValue('green')
        await vi.advanceTimersByTimeAsync(200)
        expect(router.currentRoute.value.query).toEqual({ tab: 'fit', q: 'rahim' })

        await vi.advanceTimersByTimeAsync(150)
        await flushPromises()
        expect(router.currentRoute.value.query).toEqual({
          tab: 'fit',
          q: 'rahim',
          reference: 'green',
        })
        expect(lastFilters()).toEqual(
          expect.objectContaining({
            mode: 'medical',
            medical_status: 'fit',
            q: 'rahim',
            reference: 'green',
          }),
        )
      } finally {
        vi.useRealTimers()
      }
    })

    it('are read from the URL and kept when switching tabs', async () => {
      await mountMedical('/medical?tab=fit&company_id=3&reference=green')
      expect(lastFilters()).toEqual(expect.objectContaining({ company_id: 3, reference: 'green' }))
      expect(wrapper.get<HTMLInputElement>('input[data-reference-search]').element.value).toBe(
        'green',
      )

      await wrapper.get('#medical-tab-expired').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({
        tab: 'expired',
        company_id: '3',
        reference: 'green',
      })
      expect(lastFilters()).toEqual(
        expect.objectContaining({ medical_status: 'expired', company_id: 3, reference: 'green' }),
      )
    })

    it('the reference (x) button clears only that search', async () => {
      await mountMedical('/medical?tab=unfit&company_id=3&reference=green&q=rahim')

      await wrapper.get('button[data-clear-reference]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ tab: 'unfit', q: 'rahim', company_id: '3' })
    })

    it('drops the old sort, company text and country parameters', async () => {
      await mountMedical(
        '/medical?sort=valid_until:asc&company=desert&company_id=3&company_country_code=MY&q=x',
      )
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ q: 'x', company_id: '3' })
      expect(lastFilters()).toEqual(expect.objectContaining({ q: 'x', company_id: 3 }))
      expect(lastFilters()).not.toHaveProperty('company')
    })

    it('says no passports match when a search finds nothing', async () => {
      vi.mocked(listPassports).mockResolvedValue(page([]))
      await mountMedical('/medical?company_id=99')

      const empty = wrapper.get('[data-empty]').text()
      expect(empty).toContain('No passports match these searches.')
      expect(empty).toContain('company, medical centre and date searches')
    })
  })

  describe('columns', () => {
    it.each(TABS)(
      '%s: no Country or Waiting; Reference and Medical center present',
      async (tab) => {
        await mountMedical(tab === 'pending' ? '/medical' : `/medical?tab=${tab}`)

        expect(headers()).not.toContain('Country')
        expect(headers()).not.toContain('Waiting')
        expect(headers()).toContain('Reference')
        expect(headers()).toContain('Medical center')
      },
    )

    it('shows the medical center name, or "-" when there is none', async () => {
      await mountMedical()

      const rows = wrapper.findAll('tr[data-row]')
      expect(rows[0]!.text()).toContain('Gulf Medical Center')
      const cells = rows[1]!.findAll('td').map((td) => td.text())
      expect(cells[headers().indexOf('Medical center')]).toBe('-')
      expect(rows[0]!.text()).toContain('Star') // the reference
    })

    it('shows No. first, Passport name and Passport number as two columns, plus Medical date', async () => {
      await mountMedical()

      expect(headers().slice(0, 3)).toEqual(['No.', 'Passport name', 'Passport number'])
      expect(headers()).toContain('Medical date')
      const row = wrapper.get('tr[data-row]')
      expect(row.get('[data-cell="passport_name"]').text()).toBe('MD RAHIM')
      expect(row.get('[data-cell="passport_number"]').text()).toBe('AB1234567')
      expect(row.get('[data-cell="entry_no"]').text()).toBe('7')
    })

    it('Medical date shows DD-MM-YYYY on the result tabs, "-" when not entered', async () => {
      vi.mocked(listPassports).mockResolvedValue(
        page([
          makePassport({ id: 70, medical_status: 'expired', medical_date: '2026-09-15' }),
          makePassport({ id: 71, medical_status: 'expired', medical_date: null }),
        ]),
      )
      await mountMedical('/medical?tab=expired')

      const cells = wrapper.findAll('td[data-column="medical_date"]').map((td) => td.text())
      expect(cells).toEqual(['15-09-2026', '-'])
    })

    it.each(['fit', 'expiring_soon', 'expired', 'unfit'] as const)(
      '%s tab is read-only: no result or date actions',
      async (tab) => {
        await mountMedical(`/medical?tab=${tab}`)

        const row = wrapper.get('tr[data-row]')
        expect(row.find('button[data-result]').exists()).toBe(false)
        expect(row.find('[data-enter-medical-date]').exists()).toBe(false)
        expect(row.find('[data-edit-medical-date]').exists()).toBe(false)
        expect(row.find('[data-retest]').exists()).toBe(false)
      },
    )
  })

  it('keeps loading and error states', async () => {
    vi.mocked(listPassports).mockRejectedValueOnce(
      Object.assign(new Error('boom'), { isAxiosError: true, response: { status: 500, data: {} } }),
    )
    await mountMedical()

    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
  })

  describe('Pending: medical date, then Fit / Unfit', () => {
    const fitButton = () => wrapper.get<HTMLButtonElement>('tr[data-row] button[data-result="fit"]')
    const unfitButton = () =>
      wrapper.get<HTMLButtonElement>('tr[data-row] button[data-result="unfit"]')

    it('Fit and Unfit are enabled without a medical date (it is entered in step 1 of Fit)', async () => {
      vi.mocked(listPassports).mockResolvedValue(page([PENDING]))
      await mountMedical()

      expect(fitButton().element.disabled).toBe(false)
      expect(unfitButton().element.disabled).toBe(false)
      expect(fitButton().element.parentElement!.getAttribute('title')).toBeNull()
      expect(wrapper.get('tr[data-row]').text()).toContain('Not added')
    })

    it('unfit without a medical date is still a simple confirm', async () => {
      const { recordMedicalResult } = await import('@/api/medical')
      vi.mocked(listPassports).mockResolvedValue(page([PENDING]))
      vi.mocked(recordMedicalResult).mockResolvedValue({} as never)
      await mountMedical()

      await unfitButton().trigger('click')
      const dialog = wrapper.findComponent(ConfirmDialog)
      expect(dialog.findAll('input, textarea, select')).toHaveLength(0)
      await dialog
        .findAll('button')
        .find((b) => b.text() === 'Confirm')!
        .trigger('click')
      await flushPromises()

      expect(recordMedicalResult).toHaveBeenCalledWith(60, 'unfit')
    })

    it('shows the medical date read-only: it is entered in the medical slip modal', async () => {
      vi.mocked(listPassports).mockResolvedValue(
        page([PENDING, { ...PENDING, id: 61, medical_date: '2026-10-05' }]),
      )
      await mountMedical()

      const cells = wrapper.findAll('td[data-column="medical_date"]').map((td) => td.text())
      expect(cells).toEqual(['Not added', '05-10-2026'])
      expect(wrapper.find('tbody input[type="date"]').exists()).toBe(false)
    })

    it('unfit: a tiny confirm dialog (no fields), then the row moves to the Unfit tab', async () => {
      const { recordMedicalResult } = await import('@/api/medical')
      const dated = { ...PENDING, medical_date: '2026-10-05' }
      const moved = { ...dated, medical_status: 'unfit' as const }
      vi.mocked(listPassports).mockImplementation(async (f: PassportFilters) =>
        vi.mocked(recordMedicalResult).mock.calls.length === 0
          ? f.medical_status === 'pending'
            ? page([dated])
            : page([])
          : f.medical_status === 'unfit'
            ? page([moved])
            : page([]),
      )
      vi.mocked(recordMedicalResult).mockResolvedValue({} as never)
      await mountMedical()

      await wrapper.get('tr[data-row] button[data-result="unfit"]').trigger('click')
      const dialog = wrapper.findComponent(ConfirmDialog)
      expect(dialog.text()).toContain('Mark MD RAHIM as UNFIT?')
      expect(dialog.findAll('input, textarea, select')).toHaveLength(0)
      await dialog
        .findAll('button')
        .find((b) => b.text() === 'Confirm')!
        .trigger('click')
      await flushPromises()

      expect(recordMedicalResult).toHaveBeenCalledWith(60, 'unfit')
      expect(wrapper.findAll('tr[data-row]')).toHaveLength(0)
      await wrapper.get('#medical-tab-unfit').trigger('click')
      await flushPromises()
      expect(wrapper.findAll('tr[data-row]')).toHaveLength(1)
    })

    it('Cancel closes the confirm dialog without saving', async () => {
      const { recordMedicalResult } = await import('@/api/medical')
      vi.mocked(listPassports).mockResolvedValue(page([{ ...PENDING, medical_date: '2026-10-05' }]))
      await mountMedical()

      await unfitButton().trigger('click')
      await wrapper
        .findComponent(ConfirmDialog)
        .findAll('button')
        .find((b) => b.text() === 'Cancel')!
        .trigger('click')
      await flushPromises()

      expect(recordMedicalResult).not.toHaveBeenCalled()
      expect(wrapper.findAll('tr[data-row]')).toHaveLength(1)
    })

    it('keeps "Edit slip" on pending rows, in the row\'s "⋯" menu', async () => {
      await mountMedical()

      expect(wrapper.find('tr[data-row] button[data-edit-slip]').exists()).toBe(false)
      expect(await rowMenuItems(wrapper.get('tr[data-row]'))).toContain('Edit slip')
    })

    describe('Unfit and Expired tabs', () => {
      const UNFIT_ROW = makePassport({
        id: 70,
        medical_status: 'unfit',
        medical_date: '2026-09-22',
        current_medical: {
          id: 9,
          medical_date: '2026-09-22',
          result: 'unfit',
          valid_until: null,
          days_left: null,
          remarks: null,
          recorded_by: null,
          created_at: '',
        } as PassportEntry['current_medical'],
        can: { update: true, record_medical: true, return: true, undo_return: false },
      })

      for (const tabKey of ['unfit', 'expired'] as const) {
        it(`${tabKey}: one "Return to owner", a Re-test and Edit for the operations head`, async () => {
          vi.mocked(listPassports).mockResolvedValue(page([UNFIT_ROW]))
          await mountMedical(`/medical?tab=${tabKey}`, 'operation_head')

          const row = wrapper.get('tr[data-row]')
          expect(await rowMenuItems(row)).toEqual(['Return to owner'])
          expect(row.get('button[data-retest]').text()).toContain('Re-test')
          expect(row.find('a[href$="/edit"]').exists()).toBe(true)
        })
      }

      it('still one "Return to owner" when the row has no Re-test or Edit', async () => {
        vi.mocked(listPassports).mockResolvedValue(
          page([
            {
              ...UNFIT_ROW,
              current_medical: null,
              can: { ...UNFIT_ROW.can, update: false },
            },
          ]),
        )
        await mountMedical('/medical?tab=unfit', 'operation_head')

        expect(await rowMenuItems(wrapper.get('tr[data-row]'))).toEqual(['Return to owner'])
      })

      it('Re-test opens the re-test form for that passport', async () => {
        vi.mocked(listPassports).mockResolvedValue(page([UNFIT_ROW]))
        await mountMedical('/medical?tab=unfit', 'operation_head')

        await wrapper.get('tr[data-row] button[data-retest]').trigger('click')
        await flushPromises()

        const form = wrapper.get('form[data-retest-dialog]')
        expect(form.text()).toContain('(Unfit, 22-09-2026)')
      })

      it('data entry gets no Re-test and no Return', async () => {
        vi.mocked(listPassports).mockResolvedValue(
          page([{ ...UNFIT_ROW, can: { ...UNFIT_ROW.can, return: false } }]),
        )
        await mountMedical('/medical?tab=unfit', 'data_entry')

        const row = wrapper.get('tr[data-row]')
        expect(row.find('button[data-retest]').exists()).toBe(false)
        // No Return to owner: no "⋯" menu at all on this tab.
        expect(row.find('[data-row-menu]').exists()).toBe(false)
      })
    })

    it('accounts is read-only: no action buttons', async () => {
      await mountMedical()
      useAuthStore().user = makeUser({ role: 'accounts' })
      await flushPromises()

      const row = wrapper.get('tr[data-row]')
      expect(row.findAll('button, a[href$="/edit"]')).toHaveLength(0)
    })
  })

  it('the old Record Medical Result modal no longer exists', () => {
    const components = import.meta.glob('../../components/*.vue')
    expect(Object.keys(components).some((path) => path.includes('RecordMedicalModal'))).toBe(false)
    expect(Object.keys(components).some((path) => path.includes('MedicalDateCell'))).toBe(false)
  })

  describe('Fit: issue and expiry dates', () => {
    const DATED = { ...PENDING, medical_date: '2026-10-05' }
    const fitForm = () => wrapper.get('[data-fit-dialog]')
    const issue = () => fitForm().get<HTMLInputElement>('[data-fit-field="issue_date"] input')
    const expiry = () => fitForm().get<HTMLInputElement>('[data-fit-field="expiry_date"] input')

    async function openFit() {
      vi.mocked(listPassports).mockResolvedValue(page([DATED]))
      await mountMedical()
      await wrapper.get('tr[data-row] button[data-result="fit"]').trigger('click')
      await flushPromises()
    }

    it('asks for both dates, prefilled: issue = medical date, expiry = + the settings days', async () => {
      await openFit()

      expect(wrapper.text()).toContain('Mark MD RAHIM as FIT?')
      expect(fitForm().text()).toContain('Medical issue date')
      expect(fitForm().text()).toContain('Expiry date')
      expect(issue().element.value).toBe('2026-10-05')
      expect(expiry().element.value).toBe(addDays('2026-10-05', 120))
      expect(fitForm().text()).toContain('standard 120 days')
      // Moving the issue date moves the prefilled expiry with it.
      await issue().setValue('2026-10-01')
      expect(expiry().element.value).toBe('2027-01-29')
    })

    it('requires both dates and an expiry after the issue date', async () => {
      const { recordMedicalResult } = await import('@/api/medical')
      await openFit()

      await issue().setValue('')
      await expiry().setValue('')
      await fitForm().trigger('submit')
      expect(fitForm().text()).toContain('Enter the medical issue date.')
      expect(fitForm().text()).toContain('Enter the expiry date.')

      await issue().setValue('2026-10-05')
      await expiry().setValue('2026-10-05')
      await fitForm().trigger('submit')
      expect(fitForm().text()).toContain('The expiry date must be after the issue date.')
      expect(recordMedicalResult).not.toHaveBeenCalled()
    })

    it('shows a hint when the validity differs from the standard', async () => {
      await openFit()
      expect(fitForm().find('[data-validity-hint]').exists()).toBe(false)

      await expiry().setValue('2027-04-05')
      expect(fitForm().get('[data-validity-hint]').text()).toContain(
        'standard validity is 120 days',
      )
    })

    it('saves the dates; the row moves to the Fit tab (not Calling) with a toast to mark it', async () => {
      const { recordMedicalResult } = await import('@/api/medical')
      vi.mocked(recordMedicalResult).mockResolvedValue({} as never)
      await openFit()
      const fitted = { ...DATED, medical_status: 'fit' as const, issue_date: '2026-10-05' }
      vi.mocked(listPassports).mockImplementation(async (f: PassportFilters) =>
        f.medical_status === 'fit' ? page([fitted]) : page([]),
      )

      await fitForm().trigger('submit')
      await flushPromises()

      expect(recordMedicalResult).toHaveBeenCalledWith(60, 'fit', {
        issue_date: '2026-10-05',
        expiry_date: addDays('2026-10-05', 120),
      })
      expect(useToast().toasts.value.map((t) => t.message)).toContain(
        'AB1234567: Moved to Fit - mark Online to send it to Calling',
      )
      expect(wrapper.findAll('tr[data-row]')).toHaveLength(0) // gone from Pending
      await wrapper.get('#medical-tab-fit').trigger('click')
      await flushPromises()
      // On Fit, unmarked: it waits for the Online mark (it is not in Calling yet).
      expect(wrapper.find('tr[data-row] button[data-mark="online"]').exists()).toBe(true)
    })

    it("shows the API's 422 messages under the fields", async () => {
      const { recordMedicalResult } = await import('@/api/medical')
      const { httpError } = await import('@/test/helpers')
      vi.mocked(recordMedicalResult).mockRejectedValue(
        httpError(422, { errors: { issue_date: ['The issue date cannot be in the future.'] } }),
      )
      await openFit()

      await fitForm().trigger('submit')
      await flushPromises()
      expect(fitForm().text()).toContain('The issue date cannot be in the future.')
    })
  })

  describe('Fit step 1: medical date and center (saved on its own)', () => {
    const step1 = () => wrapper.get('[data-fit-step1]')
    const dateInput = () => step1().get<HTMLInputElement>('[data-fit-field="medical_date"] input')

    async function openFit(row: PassportEntry = PENDING) {
      vi.mocked(listPassports).mockResolvedValue(page([row]))
      await mountMedical()
      await wrapper.get('tr[data-row] button[data-result="fit"]').trigger('click')
      await flushPromises()
    }

    it('opens on step 1 when the medical date is missing; step 2 is not shown', async () => {
      await openFit()

      expect(wrapper.get('[data-fit-step]').text()).toContain('Step 1 of 2')
      expect(step1().text()).toContain('Medical date')
      expect(step1().text()).toContain('Medical center')
      expect(wrapper.find('[data-fit-dialog]').exists()).toBe(false)
    })

    it('requires the date (not in the future) and the center', async () => {
      const { updateMedicalDate } = await import('@/api/medical')
      const { addDays, businessToday } = await import('@/lib/dates')
      await openFit(NO_CENTER)

      await step1().trigger('submit')
      await flushPromises()
      expect(step1().text()).toContain('Enter the medical date.')
      expect(step1().text()).toContain('Choose the medical center.')

      expect(dateInput().attributes('max')).toBe(businessToday())
      await dateInput().setValue(addDays(businessToday(), 1))
      await step1().trigger('submit')
      await flushPromises()
      expect(step1().text()).toContain('The medical date cannot be in the future.')
      expect(updateMedicalDate).not.toHaveBeenCalled()
      expect(wrapper.find('[data-fit-dialog]').exists()).toBe(false)
    })

    it('Save & continue saves the date and center, reloads the list, then shows step 2', async () => {
      const { updateMedicalDate, recordMedicalResult } = await import('@/api/medical')
      vi.mocked(updateMedicalDate).mockResolvedValue({ ...PENDING, medical_date: '2026-10-05' })
      await openFit()
      const loads = vi.mocked(listPassports).mock.calls.length

      await dateInput().setValue('2026-10-05')
      await step1().trigger('submit')
      await flushPromises()

      expect(updateMedicalDate).toHaveBeenCalledWith(60, '2026-10-05', CENTER.id)
      expect(recordMedicalResult).not.toHaveBeenCalled()
      expect(vi.mocked(listPassports).mock.calls.length).toBeGreaterThan(loads)
      expect(wrapper.get('[data-fit-step]').text()).toContain('Step 2 of 2')
      const details = wrapper.get('[data-fit-details]').text()
      expect(details).toContain('05-10-2026')
      expect(details).toContain(CENTER.name)
      expect(
        wrapper.get<HTMLInputElement>('[data-fit-field="issue_date"] input').element.value,
      ).toBe('2026-10-05')
    })

    it('keeps step 2 hidden when saving step 1 fails', async () => {
      const { updateMedicalDate } = await import('@/api/medical')
      const { httpError } = await import('@/test/helpers')
      vi.mocked(updateMedicalDate).mockRejectedValue(
        httpError(422, {
          errors: {
            medical_center_id: ['The selected medical centre does not exist or is inactive.'],
          },
        }),
      )
      await openFit()

      await dateInput().setValue('2026-10-05')
      await step1().trigger('submit')
      await flushPromises()

      expect(step1().text()).toContain('The selected medical centre does not exist or is inactive.')
      expect(wrapper.find('[data-fit-dialog]').exists()).toBe(false)
    })

    it('opens on step 2 when both are saved; Change goes back to step 1', async () => {
      const { updateMedicalDate } = await import('@/api/medical')
      await openFit({ ...PENDING, medical_date: '2026-10-05' })

      expect(wrapper.find('[data-fit-dialog]').exists()).toBe(true)
      await wrapper.get('[data-fit-change-details]').trigger('click')
      expect(dateInput().element.value).toBe('2026-10-05')

      // Unchanged: back to step 2 without saving again.
      await step1().trigger('submit')
      await flushPromises()
      expect(updateMedicalDate).not.toHaveBeenCalled()
      expect(wrapper.find('[data-fit-dialog]').exists()).toBe(true)
    })

    it.each(['data_entry', 'operation_head'] as const)(
      'offers "Add new medical center" to %s',
      async (role) => {
        vi.mocked(listPassports).mockResolvedValue(page([PENDING]))
        await mountMedical('/medical', role)
        await wrapper.get('tr[data-row] button[data-result="fit"]').trigger('click')
        await flushPromises()

        const center = wrapper
          .findAllComponents(SearchSelect)
          .find((c) => c.attributes('data-fit-field') === 'medical_center')!
        expect((center.props() as { addLabel?: string }).addLabel).toBe('Add new medical center')
      },
    )

    it('opens on step 1 when the date is saved but the center is not', async () => {
      await openFit({ ...NO_CENTER, medical_date: '2026-10-05' })

      expect(dateInput().element.value).toBe('2026-10-05')
      expect(wrapper.find('[data-fit-dialog]').exists()).toBe(false)
    })
  })

  describe('Fit tab: mark Online', () => {
    const FIT_BASE = {
      medical_status: 'fit' as const,
      medical_date: '2026-09-01',
      medical_slip_date: '2026-08-25',
      issue_date: '2026-09-02',
      valid_until: '2026-12-02',
      entry_mode: null,
      has_calling_record: false,
      can: { update: true, delete: true, record_medical: true },
    }
    const A = makePassport({ id: 70, passport_number: 'FT0000070', ...FIT_BASE })
    const B = makePassport({ id: 71, passport_number: 'FT0000071', ...FIT_BASE })
    const rows = () => wrapper.findAll('tr[data-row]')
    const rowOf = (number: string) => rows().find((r) => r.text().includes(number))
    const toasts = () => useToast().toasts.value
    const lastFilters = (): PassportFilters => {
      const calls = vi.mocked(listPassports).mock.calls
      return calls[calls.length - 1]![0]
    }

    beforeEach(() => {
      useToast().toasts.value = []
      vi.mocked(listPassports).mockResolvedValue(page([A, B]))
    })

    it.each(['fit', 'expiring_soon'])(
      '%s: the columns, and a single Online button as the only action (no Edit, Delete or chips)',
      async (tab) => {
        await mountMedical(`/medical?tab=${tab}`)

        expect(headers()).toEqual([
          'No.',
          'Passport name',
          'Passport number',
          'Reference',
          'Company',
          'Recruitment Agent',
          'Medical center',
          'Issue date',
          'Days left',
          'Actions',
        ])
        const actions = rowOf('FT0000070')!.get('[data-actions]')
        expect(actions.findAll('a, button').map((b) => b.text().replace(/\s+FT\d+$/, ''))).toEqual([
          'Online',
        ])
        expect(wrapper.text()).not.toMatch(/key-?in/i)
        expect(wrapper.find('[role="group"] button[data-mark]').exists()).toBe(false) // no segmented control
        expect(wrapper.find('[data-mark-chips], [data-mark-chip]').exists()).toBe(false)
        expect(wrapper.text()).not.toMatch(/Not marked|Change|Clear mark/)
        expect(lastFilters()).not.toHaveProperty('mark')
        const cells = rowOf('FT0000070')!
          .findAll('td')
          .map((td) => td.text())
        expect(cells[headers().indexOf('Issue date')]).toBe('02-09-2026')
      },
    )

    it('ignores an old ?mark= in links: the param is never sent', async () => {
      await mountMedical('/medical?tab=fit&mark=online')

      expect(lastFilters()).not.toHaveProperty('mark')
    })

    it('marking removes the row at once and refreshes the counts', async () => {
      const { updateEntryMode } = await import('@/api/passports')
      const { fetchWorkflowSummary } = await import('@/api/workflow')
      let finish: (value: PassportEntry) => void = () => {}
      vi.mocked(updateEntryMode).mockImplementation(
        () => new Promise((resolve) => (finish = resolve)),
      )
      await mountMedical('/medical?tab=fit')
      const summaryCalls = vi.mocked(fetchWorkflowSummary).mock.calls.length

      await rowOf('FT0000070')!.get('button[data-mark="online"]').trigger('click')
      // Optimistic: gone before the API answers.
      expect(rowOf('FT0000070')).toBeUndefined()
      expect(updateEntryMode).toHaveBeenCalledWith(70, 'online')

      vi.mocked(listPassports).mockResolvedValue(page([B]))
      finish({ ...A, entry_mode: { value: 'online', label: 'Online' } })
      await flushPromises()

      expect(rowOf('FT0000070')).toBeUndefined()
      expect(vi.mocked(fetchWorkflowSummary).mock.calls.length).toBeGreaterThan(summaryCalls)
      const toast = toasts().find((t) => t.message.includes('Moved to Calling'))!
      expect(toast.message).toBe('FT0000070: Moved to Calling / Work Permit (Online)')
    })

    it('only ever sends "online" as the mark', async () => {
      const { updateEntryMode } = await import('@/api/passports')
      vi.mocked(updateEntryMode).mockResolvedValue({
        ...A,
        entry_mode: { value: 'online', label: 'Online' },
      })
      await mountMedical('/medical?tab=fit')
      await rowOf('FT0000070')!.get('button[data-mark="online"]').trigger('click')
      await flushPromises()

      const sent = vi.mocked(updateEntryMode).mock.calls.map(([, mode]) => mode)
      expect(sent).toEqual(['online'])
    })

    it('ignores a second click while the request is running', async () => {
      const { updateEntryMode } = await import('@/api/passports')
      vi.mocked(updateEntryMode).mockImplementation(() => new Promise(() => {}))
      vi.mocked(listPassports).mockResolvedValue(page([A]))
      await mountMedical('/medical?tab=fit')

      const button = rowOf('FT0000070')!.get('button[data-mark="online"]')
      await button.trigger('click')
      await button.trigger('click')

      expect(updateEntryMode).toHaveBeenCalledTimes(1)
    })

    it('data entry marks Online but gets no Undo (nobody can undo)', async () => {
      const { updateEntryMode } = await import('@/api/passports')
      vi.mocked(updateEntryMode).mockResolvedValue({
        ...A,
        entry_mode: { value: 'online', label: 'Online' },
      } as PassportEntry)
      await mountMedical('/medical?tab=fit')

      await rowOf('FT0000070')!.get('button[data-mark="online"]').trigger('click')
      await flushPromises()

      const toast = toasts().find((t) => t.message.includes('Moved to Calling'))!
      expect(toast).toBeDefined()
      expect(toast.action).toBeUndefined()
    })

    it('an error puts the row back and shows the message', async () => {
      const { updateEntryMode } = await import('@/api/passports')
      const { httpError } = await import('@/test/helpers')
      vi.mocked(updateEntryMode).mockRejectedValue(
        httpError(422, {
          errors: {
            entry_mode: [
              'Only a passport with a fit medical that has not expired can be marked Online.',
            ],
          },
        }),
      )
      await mountMedical('/medical?tab=fit')

      await rowOf('FT0000070')!.get('button[data-mark="online"]').trigger('click')
      await flushPromises()

      expect(rows().map((r) => r.text().includes('FT0000070'))).toEqual([true, false])
      expect(toasts().map((t) => t.message)).toContain(
        'Only a passport with a fit medical that has not expired can be marked Online.',
      )
    })

    it('shows the new empty text on the Fit tab', async () => {
      vi.mocked(listPassports).mockResolvedValue(page([]))
      await mountMedical('/medical?tab=fit')

      expect(wrapper.get('[data-empty]').text()).toContain('No fit passports waiting to be marked.')
    })

    it('Expired has no mark buttons', async () => {
      vi.mocked(listPassports).mockResolvedValue(
        page([makePassport({ ...FIT_BASE, medical_status: 'expired' })]),
      )
      await mountMedical('/medical?tab=expired')

      expect(wrapper.find('button[data-mark]').exists()).toBe(false)
    })

    it('accounts sees no buttons at all', async () => {
      await mountMedical('/medical?tab=fit')
      useAuthStore().user = makeUser({ role: 'accounts' })
      await flushPromises()

      expect(wrapper.findAll('tbody button, tbody a[href$="/edit"]')).toHaveLength(0)
    })
  })

  it('exports the tab as CSV (next to Search filter), with the same searches and agent', async () => {
    const { downloadMedicalCsv } = await import('@/api/passports')
    await mountMedical('/medical?agent=2&q=karim')

    // Right after the Search filter button.
    const button = wrapper.get('[data-filter-bar] button[data-export]')
    await button.trigger('click')
    await flushPromises()
    expect(downloadMedicalCsv).toHaveBeenCalledWith(
      expect.objectContaining({ medical_status: 'pending', q: 'karim', recruitment_agent_id: 2 }),
    )
  })

  it("has no Clear searches button; the agent dropdown's × goes back to All agents", async () => {
    await mountMedical('/medical?agent=2&q=karim')

    expect(wrapper.findAll('button').some((b) => b.text() === 'Clear searches')).toBe(false)
    const clear = wrapper.get('[data-agent-search]').get('button')
    expect(clear.text()).toContain('Clear Recruitment agent')
    await clear.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.agent).toBeUndefined()
  })

  it('has the agent toolbar and a Search filter button; it shows the search fields', async () => {
    await mountMedical('/medical')

    // The agent toolbar: one dropdown (All agents by default).
    expect(wrapper.find('[data-agent-filter] [data-agent-search]').exists()).toBe(true)
    // Two boxes on one row: the Search filter button is outside the agent toolbar.
    expect(wrapper.find('[data-agent-filter] [data-filters-toggle]').exists()).toBe(false)
    expect(wrapper.find('[data-filter-bar] [data-filters-toggle]').exists()).toBe(true)
    const bar = wrapper.get('[data-filter-bar]')
    const toggle = bar.get('[data-filters-toggle]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.get('#medical-filters').attributes('style')).toContain('display: none')

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('#medical-filters').attributes('style') ?? '').not.toContain('display: none')
  })

  it('opens the search fields when a search is already in use', async () => {
    await mountMedical('/medical?q=karim')

    expect(wrapper.get('#medical-filters').attributes('style') ?? '').not.toContain('display: none')
    expect(wrapper.get('[data-filters-count]').text()).toBe('1')
  })

  describe('Undo / cancel a result (the operations head)', () => {
    async function markUnfit(role: Role) {
      const { recordMedicalResult } = await import('@/api/medical')
      vi.mocked(listPassports).mockResolvedValue(page([{ ...PENDING, medical_date: '2026-10-05' }]))
      vi.mocked(recordMedicalResult).mockResolvedValue({} as never)
      useToast().toasts.value = []
      await mountMedical('/medical', role)
      await wrapper.get('tr[data-row] button[data-result="unfit"]').trigger('click')
      await wrapper
        .findComponent(ConfirmDialog)
        .findAll('button')
        .find((b) => b.text() === 'Confirm')!
        .trigger('click')
      await flushPromises()
      return useToast().toasts.value.find((t) => t.message.includes('marked UNFIT'))!
    }

    it('gives the operations head an Undo that cancels the result', async () => {
      const { cancelMedicalResult } = await import('@/api/medical')
      vi.mocked(cancelMedicalResult).mockResolvedValue()
      const toast = await markUnfit('operation_head')

      expect(toast.action?.label).toBe('Undo')
      await toast.action!.run()
      await flushPromises()
      expect(cancelMedicalResult).toHaveBeenCalledWith(60)
    })

    it('gives data entry no Undo', async () => {
      const toast = await markUnfit('data_entry')
      expect(toast.action).toBeUndefined()
    })

    it('has "Cancel result" in the row menu when the API allows it', async () => {
      vi.mocked(listPassports).mockResolvedValue(
        page([
          makePassport({
            id: 71,
            passport_number: 'FT0000071',
            medical_status: 'unfit',
            can: { update: true, record_medical: true, cancel_medical_result: true },
          }),
        ]),
      )
      await mountMedical('/medical?tab=unfit', 'operation_head')

      expect(await rowMenuItems(wrapper.get('tr[data-row]'))).toContain(
        'Cancel result (back to Pending)',
      )
    })
  })
})
