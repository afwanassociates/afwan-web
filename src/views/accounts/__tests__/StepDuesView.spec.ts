import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import StepDuesView from '../StepDuesView.vue'
import { fetchStepDues } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { StepDueCell, StepDues } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({ fetchStepDues: vi.fn() }))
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
    },
    {
      reference: { id: 5, code: 'PT-0005', name: 'RATAN BHAIRAB', rl_number: null },
      company: { id: 1, name: 'LNN TRADE WIND HDN/BHD', country_code: 'MY' },
      has_steps: false,
      passports: 2,
      steps: {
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
    },
  ],
  totals: {
    steps: {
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
  },
}

let wrapper: VueWrapper

beforeEach(async () => {
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  vi.mocked(fetchStepDues).mockResolvedValue(REPORT)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: StepDuesView },
      { path: '/report', name: 'payment-report', component: { template: '<div />' } },
      { path: '/rates', name: 'accounts-party-rates', component: { template: '<div />' } },
    ],
  })
  await router.push('/')
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('StepDuesView', () => {
  it('lays out each reference and company like the agent sheet', async () => {
    expect(fetchStepDues).toHaveBeenCalledWith({ reference_id: undefined, company_id: undefined })
    const heads = wrapper.findAll('thead tr:first-child th').map((th) => th.text())
    expect(heads).toEqual([
      'Agent ID',
      'Agent name',
      'Company',
      'Fit',
      'Calling',
      'Visa',
      'Flight',
      'Total due',
    ])

    const row = wrapper.get('[data-row="7-1"]')
    const value = (key: string) => row.get(`[data-cell="${key}"]`).text()
    expect(value('medical-qty')).toBe('5')
    expect(value('medical-rate')).toBe('1,00,000.00')
    expect(value('medical-due')).toBe('0')
    expect(value('calling-total')).toBe('7,50,000.00')
    expect(value('calling-paid')).toBe('4,50,100.00')
    expect(value('calling-due')).toBe('2,99,900.00')
    expect(value('due')).toBe('2,99,900.00')
    expect(wrapper.get('[data-total-due]').text()).toBe('8,79,900.00')
  })

  it('marks a reference without step amounts, and money waiting for approval', () => {
    const row = wrapper.get('[data-row="5-1"]')
    expect(row.get('[data-no-steps]').text()).toBe('No step amounts: whole price due')
    expect(row.get('[data-cell="medical-rate"]').text()).toBe('—')
    expect(row.get('[data-cell="due"]').text()).toContain('20,000.00 waiting approval')
  })
})
