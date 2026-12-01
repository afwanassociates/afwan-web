import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ReturnedPassportsView from '../ReturnedPassportsView.vue'
import { bulkUndoPassportReturns, listReturnedPassports, undoPassportReturn } from '@/api/passports'
import { useAuthStore } from '@/stores/auth'
import { makePassport, makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'
import type { ReturnedPassport } from '@/types/passport'

vi.mock('@/api/passports', () => ({
  listReturnedPassports: vi.fn(),
  undoPassportReturn: vi.fn(),
  bulkUndoPassportReturns: vi.fn(),
  downloadReturnedPassportsCsv: vi.fn(),
}))
vi.mock('@/api/reports', () => ({ fetchCompanyReport: vi.fn(async () => ({ data: [] })) }))
vi.mock('@/api/companies', () => ({ searchCompanies: vi.fn(async () => []) }))
vi.mock('@/api/workflow', () => ({
  fetchWorkflowSummary: vi.fn(async () => null),
  fetchWorkflowConfig: vi.fn(async () => null),
}))

function row(canUndo: boolean): ReturnedPassport {
  return {
    id: 3,
    passport: { id: 20, entry_no: 12, passport_name: 'KARIM MIAH', passport_number: 'NW1234567' },
    reference: { id: 4, name: 'Abdul Agency' },
    company: { id: 5, name: 'Gulf Builders' },
    return_date: '2026-10-28',
    receiver_name: 'Rahim',
    receiver_phone: '01711000000',
    receiver_id_no: '1990123456789',
    remarks: null,
    stage: 'visa',
    stage_label: 'Visa',
    returned_by: { id: 1, name: 'Head One' },
    returned_at: '2026-10-28T06:00:00Z',
    can_undo: canUndo,
  }
}

const page = (
  data: ReturnedPassport[],
  referenceCounts: { reference_id: number | null; count: number }[] = [],
) => ({
  data,
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    reference_counts: referenceCounts,
    current_page: 1,
    last_page: 1,
    per_page: 15,
    total: data.length,
    from: 1,
    to: data.length,
  },
})

let wrapper: VueWrapper

async function mountAs(
  role: Role,
  canUndo: boolean,
  rows?: ReturnedPassport[],
  path = '/returned',
) {
  vi.mocked(listReturnedPassports).mockResolvedValue(page(rows ?? [row(canUndo)]) as never)
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role })
  const Empty = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/returned', name: 'returned-passports', component: ReturnedPassportsView },
      { path: '/passports/:id', name: 'passport-detail', component: Empty },
    ],
  })
  await router.push(path)
  wrapper = mount(
    { template: '<RouterView />' },
    { global: { plugins: [pinia, router] }, attachTo: document.body },
  )
  await flushPromises()
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => wrapper?.unmount())

describe('Returned Passports', () => {
  it('lists who collected each passport, read-only for accounts', async () => {
    await mountAs('accounts', false)

    const text = wrapper.get('tr[data-row]').text()
    for (const value of [
      'KARIM MIAH',
      'NW1234567',
      'Gulf Builders',
      'Visa',
      '28-10-2026',
      'Rahim',
      '01711000000',
      '1990123456789',
      'Head One',
    ])
      expect(text).toContain(value)
    // The reference is the heading row above its passports.
    expect(wrapper.get('[data-reference-group="4"]').text()).toContain('Abdul Agency')
    expect(wrapper.find('button[data-undo-return]').exists()).toBe(false)
    // Accounts cannot open the passport page.
    expect(wrapper.get('tr[data-row]').find('a').exists()).toBe(false)
  })

  it('lets the operations head undo a return', async () => {
    vi.mocked(undoPassportReturn).mockResolvedValue(makePassport({ id: 20 }))
    await mountAs('operation_head', true)

    await wrapper.get('button[data-undo-return]').trigger('click')
    await flushPromises()
    const dialog = wrapper.get('dialog')
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Undo return')!
      .trigger('click')
    await flushPromises()

    expect(undoPassportReturn).toHaveBeenCalledWith(20)
    expect(listReturnedPassports).toHaveBeenCalledTimes(2)
  })
})

describe('Returned Passports: undo many', () => {
  const second: ReturnedPassport = {
    ...row(true),
    id: 4,
    passport: { id: 21, entry_no: 13, passport_name: 'RAHIM MIA', passport_number: 'NW7654321' },
    reference: { id: 9, name: 'Karim Mia' },
  }

  it('lets the operations head tick returns and undo them together', async () => {
    vi.mocked(bulkUndoPassportReturns).mockResolvedValue({
      updated: [
        { id: 20, passport_number: 'NW1234567', passport_name: 'KARIM MIAH' },
        { id: 21, passport_number: 'NW7654321', passport_name: 'RAHIM MIA' },
      ],
      skipped: [],
    })
    await mountAs('operation_head', true, [row(true), second])

    expect(wrapper.find('[data-bulk-undo-return]').exists()).toBe(false)
    await wrapper.get('[data-select-all]').setValue(true)
    expect(wrapper.get('[data-bulk-undo-return]').text()).toContain('2 ticked')

    await wrapper.get('[data-bulk-undo-return] [data-selection-run]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-undo-references]')?.textContent).toContain(
      'Abdul Agency (1), Karim Mia (1)',
    )
    const confirm = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Undo returns',
    )!
    confirm.click()
    await flushPromises()

    expect(bulkUndoPassportReturns).toHaveBeenCalledWith([20, 21])
    expect(undoPassportReturn).not.toHaveBeenCalled()
    expect(wrapper.find('[data-bulk-undo-return]').exists()).toBe(false)
  })

  it('shows no tick boxes to other roles', async () => {
    await mountAs('accounts', false, [row(false), second])

    expect(wrapper.find('[data-select-all]').exists()).toBe(false)
    expect(wrapper.find('[data-select-row]').exists()).toBe(false)
  })

  it('puts the title in the header bar, Search filter on the left and Export CSV on the right', async () => {
    const { pageHeading } = await import('@/composables/usePageHeading')
    await mountAs('data_entry', false)

    expect(pageHeading.value).toEqual({
      title: 'Returned Passports',
      subtitle: 'Passports handed back to their owners. Newest return first.',
    })
    const buttons = wrapper.get('[data-toolbar]').findAll('button')
    expect(buttons[0]!.text()).toContain('Search filter')
    expect(buttons[buttons.length - 1]!.text()).toContain('Export CSV')

    const panel = wrapper.get('[data-filters]')
    expect(panel.attributes('style')).toContain('display: none')
    await wrapper.get('[data-filters-toggle]').trigger('click')
    expect(panel.attributes('style') ?? '').not.toContain('display: none')
    for (const label of ['Search', 'Filter by company', 'Filter by reference', 'Returned from'])
      expect(panel.text()).toContain(label)
  })

  it('lists reference-wise: one heading per reference with its count', async () => {
    const shamim = { id: 7, name: 'Shamim Ahmed' }
    const rows = [
      { ...row(false), id: 1, reference: { id: 4, name: 'Abdul Agency' } },
      { ...row(false), id: 2, reference: shamim, passport: { ...row(false).passport, id: 21 } },
      { ...row(false), id: 3, reference: shamim, passport: { ...row(false).passport, id: 22 } },
      { ...row(false), id: 4, reference: null, passport: { ...row(false).passport, id: 23 } },
    ] as ReturnedPassport[]
    vi.mocked(listReturnedPassports).mockResolvedValue(
      page(rows, [
        { reference_id: 4, count: 1 },
        { reference_id: 7, count: 5 },
        { reference_id: null, count: 1 },
      ]) as never,
    )
    const pinia = createPinia()
    setActivePinia(pinia)
    useAuthStore().user = makeUser({ role: 'data_entry' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/returned', name: 'returned-passports', component: ReturnedPassportsView },
        { path: '/passports/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/returned')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [pinia, router] } })
    await flushPromises()

    const groups = wrapper.findAll('[data-reference-group]').map((g) => g.text())
    expect(groups).toHaveLength(3)
    expect(groups[0]).toMatch(/Abdul Agency\s*1 returned/)
    expect(groups[1]).toMatch(/Shamim Ahmed\s*5 returned/)
    expect(groups[2]).toMatch(/No reference\s*1 returned/)
    expect(wrapper.findAll('tr[data-row]')).toHaveLength(4)
  })

  it('shows the chosen company and reference when the page opens with them (reload, Back, a link)', async () => {
    await mountAs('data_entry', false, undefined, '/returned?company_id=5&reference_id=4')

    expect(listReturnedPassports).toHaveBeenLastCalledWith(
      expect.objectContaining({ company_id: 5, reference_id: 4 }),
    )
    expect(wrapper.get<HTMLInputElement>('[data-company-filter] input').element.value).toBe(
      'Gulf Builders',
    )
    expect(wrapper.get<HTMLInputElement>('[data-reference-filter] input').element.value).toBe(
      'Abdul Agency',
    )
    expect(wrapper.get('[data-filters-count]').text()).toBe('2')
  })

  it('finds the company name with the lookup when no row is listed', async () => {
    const { searchCompanies } = await import('@/api/companies')
    vi.mocked(searchCompanies).mockResolvedValueOnce([
      { id: 9, name: 'Sunway Construction' } as never,
    ])
    await mountAs('data_entry', false, [], '/returned?company_id=9')

    expect(wrapper.get<HTMLInputElement>('[data-company-filter] input').element.value).toBe(
      'Sunway Construction',
    )
  })

  it('says when "Returned to" is before "Returned from", without asking the server', async () => {
    await mountAs(
      'data_entry',
      false,
      undefined,
      '/returned?date_from=2026-11-20&date_to=2026-11-10',
    )

    expect(wrapper.get('[data-date-error]').text()).toContain(
      'The "Returned to" date must be on or after the "Returned from" date.',
    )
    expect(listReturnedPassports).not.toHaveBeenCalled()
  })

  it('filters by company id 1 (Sunway; it used to be dropped like page 1)', async () => {
    const { default: SearchSelect } = await import('@/components/SearchSelect.vue')
    await mountAs('data_entry', false)

    const company = wrapper
      .findAllComponents(SearchSelect)
      .find((c) => (c.props() as Record<string, unknown>).label === 'Filter by company')!
    company.vm.$emit('update:modelValue', { id: 1, name: 'Sunway Construction Sdn Bhd' })
    await flushPromises()

    expect(listReturnedPassports).toHaveBeenLastCalledWith(
      expect.objectContaining({ company_id: 1, page: 1 }),
    )
  })
})
