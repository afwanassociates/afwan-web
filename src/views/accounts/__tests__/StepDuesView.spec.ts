import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import StepDuesView from '../StepDuesView.vue'
import { fetchStepDues, fetchStepPassports } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { StepDueCell, StepDues } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchStepDues: vi.fn(), fetchStepPassports: vi.fn() }))
vi.mock('@/api/reports', () => ({
  fetchReportReferences: vi.fn(async () => []),
  fetchCompanyReport: vi.fn(async () => ({ data: [] })),
}))

const cell = (qty: number, rate: number | null, total: number, paid: number): StepDueCell => ({
  qty,
  rate,
  total,
  paid,
  due: total - paid,
})

/** Row 4 of the agent sheet: AL DUHARY, 5 fit, 5 at calling, paid 5,00,000 + 4,50,100. */
const REPORT: StepDues = {
  steps: [
    { key: 'slip', label: 'MYGRAM slip' },
    { key: 'medical', label: 'Fit' },
    { key: 'calling', label: 'Calling' },
    { key: 'visa', label: 'Visa' },
    { key: 'flight', label: 'Flight' },
  ],
  data: [
    {
      reference: { id: 7, code: 'PT-0007', name: 'AL DUHARY', rl_number: null },
      company: { id: 1, name: 'LNN TRADE WIND HDN/BHD', country_code: 'MY' },
      has_steps: true,
      passports: 5,
      steps: {
        slip: cell(0, null, 0, 0),
        medical: cell(5, 100000, 500000, 500000),
        calling: cell(5, 150000, 750000, 450100),
        visa: cell(0, 300000, 0, 0),
        flight: cell(0, null, 0, 0),
      },
      total: 1250000,
      paid: 950100,
      waiting: 0,
      due: 299900,
      ahead: 0,
      balance: {
        received: 1000000,
        waiting: 0,
        refunded: 50000,
        charged: 1250000,
        other: 0,
        balance: -300000,
      },
    },
    {
      reference: { id: 5, code: 'PT-0005', name: 'RATAN BHAIRAB', rl_number: null },
      company: { id: 1, name: 'LNN TRADE WIND HDN/BHD', country_code: 'MY' },
      has_steps: false,
      passports: 2,
      steps: {
        slip: cell(2, 3700, 7400, 0),
        medical: cell(2, null, 0, 0),
        calling: cell(0, null, 0, 0),
        visa: cell(0, null, 0, 0),
        flight: cell(0, null, 0, 0),
      },
      total: 600000,
      paid: 20000,
      waiting: 20000,
      due: 580000,
      ahead: 0,
      balance: null,
    },
  ],
  totals: {
    steps: {
      slip: { qty: 2, total: 7400, paid: 0, due: 7400 },
      medical: { qty: 7, total: 500000, paid: 500000, due: 0 },
      calling: { qty: 5, total: 750000, paid: 450100, due: 299900 },
      visa: { qty: 0, total: 0, paid: 0, due: 0 },
      flight: { qty: 0, total: 0, paid: 0, due: 0 },
    },
    total: 1850000,
    paid: 970100,
    waiting: 20000,
    due: 879900,
    ahead: 0,
    received: 1000000,
    balance: -300000,
  },
}

let wrapper: VueWrapper

beforeEach(async () => {
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  vi.mocked(fetchStepDues).mockResolvedValue(REPORT)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: StepDuesView }],
  })
  await router.push('/')
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

const heads = () => wrapper.findAll('thead th').map((th) => th.text())
const cells = (row: string) => wrapper.get(`[data-row="${row}"]`)
const value = (row: string, key: string) => cells(row).get(`[data-cell="${key}"]`).text()

describe('StepDuesView', () => {
  it('starts on all steps: passports per step, then total, paid and due', () => {
    expect(fetchStepDues).toHaveBeenCalledWith({ reference_id: undefined, company_id: undefined })
    expect(wrapper.findAll('[data-step]').map((b) => b.text())).toEqual([
      'All',
      'MYGRAM slip 2',
      'Fit 7',
      'Calling 5',
      'Visa 0',
      'Flight 0',
    ])
    expect(heads()).toEqual([
      'Agent',
      'Company',
      'MYGRAM slip',
      'Fit',
      'Calling',
      'Visa',
      'Flight',
      'Total',
      'Paid',
      'Due',
      'Received',
      'Balance',
    ])
    expect(cells('7-1').get('[data-company]').text()).toBe('LNN TRADE WIND HDN/BHD')
    expect(value('7-1', 'medical-qty')).toBe('5')
    expect(value('7-1', 'visa-qty')).toBe('0')
    expect(value('5-1', 'slip-qty')).toBe('2')
    expect(value('7-1', 'total')).toBe('12,50,000')
    expect(value('7-1', 'paid')).toBe('9,50,100')
    expect(value('7-1', 'due')).toBe('2,99,900')
    expect(wrapper.get('[data-total-total]').text()).toBe('18,50,000')
    expect(wrapper.get('[data-total-paid]').text()).toBe('9,70,100')
    expect(wrapper.get('[data-total-due]').text()).toBe('8,79,900')
  })

  it("shows the reference's received and balance once, on its first row (user, 2026-12-31)", () => {
    expect(value('7-1', 'received')).toBe('10,00,000')
    expect(value('7-1', 'balance')).toBe('3,00,000 due')
    expect(value('5-1', 'received')).toBe('')
    expect(value('5-1', 'balance')).toBe('')
    expect(wrapper.get('[data-total-received]').text()).toBe('10,00,000')
    expect(wrapper.get('[data-total-balance]').text()).toBe('3,00,000 due')
  })

  it('shows one step with its rate and its own totals', async () => {
    await wrapper.get('[data-step="calling"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-step="calling"]').attributes('aria-pressed')).toBe('true')
    expect(heads()).toEqual([
      'Agent',
      'Company',
      'Passports',
      'Rate',
      'Total',
      'Paid',
      'Due',
      'Received',
      'Balance',
    ])
    // Only who reached it.
    expect(wrapper.findAll('[data-row]')).toHaveLength(1)
    expect(['qty', 'rate', 'total', 'paid', 'due'].map((k) => value('7-1', k))).toEqual([
      '5',
      '1,50,000',
      '7,50,000',
      '4,50,100',
      '2,99,900',
    ])
    expect(wrapper.get('[data-total-qty]').text()).toBe('5')
    expect(wrapper.get('[data-total-due]').text()).toBe('2,99,900')

    await wrapper.get('[data-step="visa"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-empty]').text()).toBe('No passport has reached Visa yet.')

    await wrapper.get('[data-step="all"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-row]')).toHaveLength(2)
  })

  it('marks a reference without step amounts, and money waiting for approval', async () => {
    expect(cells('5-1').get('[data-no-steps]').text()).toBe('No step amounts: whole price due')
    expect(value('5-1', 'due')).toContain('20,000 waiting approval')

    // Its money has no split by step.
    await wrapper.get('[data-step="medical"]').trigger('click')
    await flushPromises()
    expect(value('5-1', 'qty')).toBe('2')
    expect(['rate', 'total', 'paid', 'due'].map((k) => value('5-1', k))).toEqual([
      '—',
      '—',
      '—',
      '—',
    ])
  })

  it('shows the passports behind a count in a window, to print or export', async () => {
    vi.mocked(fetchStepPassports).mockResolvedValue([
      {
        id: 31,
        entry_no: 1113,
        passport_name: 'MD KARIM, "BABU"',
        passport_number: 'A01234567',
        reference: { id: 7, code: 'PT-0007', name: 'AL DUHARY' },
        company: { id: 1, name: 'LNN TRADE WIND HDN/BHD' },
      },
      {
        id: 32,
        entry_no: 1114,
        passport_name: 'RAHIM UDDIN',
        passport_number: 'A07654321',
        reference: { id: 7, code: 'PT-0007', name: 'AL DUHARY' },
        company: { id: 1, name: 'LNN TRADE WIND HDN/BHD' },
      },
    ])
    // A count of 0 opens nothing; the Total row's counts are not buttons.
    expect(cells('7-1').find('[data-cell="visa-qty"] button').exists()).toBe(false)
    expect(wrapper.find('[data-totals] button').exists()).toBe(false)

    await cells('7-1').get('[data-cell="calling-qty"] button').trigger('click')
    await flushPromises()
    expect(fetchStepPassports).toHaveBeenCalledWith({
      reference_id: 7,
      company_id: 1,
      step: 'calling',
    })
    const dialog = wrapper.get('[data-step-passports]')
    expect(dialog.get('h2').text()).toBe('Calling: 2 passports')
    expect(dialog.get('[data-step-passports-subtitle]').text()).toBe(
      'AL DUHARY (PT-0007) · LNN TRADE WIND HDN/BHD',
    )
    // The step's money in one short line, as on the report's Calling for this row.
    expect(
      dialog.get('[data-step-payment]').text().replace(/\s+/g, ' ').replace(/ ?· ?/g, ' · '),
    ).toBe('Calling: 5 passports × 1,50,000 = 7,50,000 · Paid 4,50,100 · Due 2,99,900')
    expect(dialog.get('[data-payment-due]').classes()).toContain('text-red-700')
    expect(dialog.findAll('thead th').map((th) => th.text())).toEqual([
      '#',
      'No.',
      'Name',
      'Passport number',
      'Reference',
      'Company',
    ])
    expect(
      dialog
        .findAll('[data-step-passport]')[0]!
        .findAll('td')
        .map((td) => td.text()),
    ).toEqual([
      '1',
      '1113',
      'MD KARIM, "BABU"',
      'A01234567',
      'AL DUHARY (PT-0007)',
      'LNN TRADE WIND HDN/BHD',
    ])

    // Export CSV: the same rows, quoted where needed.
    let csv: Blob | undefined
    URL.createObjectURL = vi.fn((blob: Blob) => {
      csv = blob
      return 'blob:csv'
    })
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await dialog.get('[data-export]').trigger('click')
    expect(click).toHaveBeenCalled()
    const text = await csv!.text()
    expect(text.replace(/^\ufeff/, '').split('\r\n')).toEqual([
      '#,No.,Name,Passport number,Reference,Company',
      '1,1113,"MD KARIM, ""BABU""",A01234567,AL DUHARY (PT-0007),LNN TRADE WIND HDN/BHD',
      '2,1114,RAHIM UDDIN,A07654321,AL DUHARY (PT-0007),LNN TRADE WIND HDN/BHD',
    ])
    click.mockRestore()

    // The X closes it.
    await dialog.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-step-passports]').exists()).toBe(false)
  })

  it('hides Export CSV when the role may not export', async () => {
    vi.mocked(fetchStepPassports).mockResolvedValue([])
    useAuthStore().user = makeUser({ role: 'accounts_head', permissions: [] })
    await cells('7-1').get('[data-cell="medical-qty"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-step-passports] [data-export]').exists()).toBe(false)
    expect(wrapper.find('[data-step-passports] [data-print-list]').exists()).toBe(true)
  })

  it('shows the whole price for a reference without step amounts', async () => {
    vi.mocked(fetchStepPassports).mockResolvedValue([])
    await cells('5-1').get('[data-cell="medical-qty"] button').trigger('click')
    await flushPromises()
    expect(
      wrapper.get('[data-step-payment]').text().replace(/\s+/g, ' ').replace(/ ?· ?/g, ' · '),
    ).toBe('Fit: 2 passports, whole price = 6,00,000 · Paid 20,000 · Due 5,80,000')
  })

  it('scrolls the rows in a box of their own, with the headings and totals in it to pin', () => {
    const box = wrapper.get('[data-table-scroll]')
    expect(box.attributes('tabindex')).toBe('0')
    expect(box.find('thead').exists()).toBe(true)
    expect(box.find('tfoot [data-total-due]').exists()).toBe(true)
  })

  it('shows the slip charge even for a party without step amounts (user, 2026-12-31)', async () => {
    await wrapper.get('[data-step="slip"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-row="7-1"]').exists()).toBe(false)
    expect(value('5-1', 'qty')).toBe('2')
    expect(value('5-1', 'rate')).toBe('3,700')
    expect(value('5-1', 'total')).toBe('7,400')
    expect(value('5-1', 'due')).toContain('7,400')
  })
})
