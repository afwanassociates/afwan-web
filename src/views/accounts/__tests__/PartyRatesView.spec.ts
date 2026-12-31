import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PartyRatesView from '../PartyRatesView.vue'
import {
  fetchPassportRates,
  fetchStepRates,
  saveCompanyRate,
  saveReferenceRate,
  saveStepRates,
} from '@/api/accounts'
import { fetchCompanyReport, fetchReportReferences } from '@/api/reports'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { PassportRates } from '@/types/accounts'
import type { CompanyReport } from '@/types/report'

vi.mock('@/api/accounts', () => ({
  fetchPassportRates: vi.fn(),
  saveCompanyRate: vi.fn(),
  saveReferenceRate: vi.fn(),
  fetchStepRates: vi.fn(),
  saveStepRates: vi.fn(),
  fetchSlipCharge: vi.fn(async () => 3700),
  saveSlipCharge: vi.fn(async (amount: number) => amount),
}))
vi.mock('@/api/reports', () => ({ fetchCompanyReport: vi.fn(), fetchReportReferences: vi.fn() }))

const company = (id: number, name: string, rate: number | null, noPrice = 0) => ({
  id,
  name,
  country_code: 'MY',
  is_active: true,
  rate,
  passports: 3,
  no_price: noPrice,
})

const RATES: PassportRates = {
  companies: [company(2, 'Top Glove', 45000), company(1, 'IOI Corporation', null, 3)],
  references: [
    {
      reference: { id: 7, code: 'PT-0003', name: 'Abdul Malek' },
      company: { id: 2, name: 'Top Glove', country_code: 'MY' },
      rate: 40000,
      company_rate: 45000,
    },
  ],
}

let wrapper: VueWrapper
let router: Router
const body = () => document.body

async function mountView(path = '/') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: PartyRatesView }],
  })
  await router.push(path)
  wrapper = mount(
    { template: '<RouterView />' },
    { global: { plugins: [pinia, router] }, attachTo: document.body },
  )
  await flushPromises()
}

/** Types into a dropdown of the open dialog and picks the option containing `text`. */
async function choose(field: string, query: string, text: string) {
  const input = body().querySelector<HTMLInputElement>(`dialog[open] [${field}] input`)!
  input.value = query
  input.dispatchEvent(new Event('input'))
  await new Promise((resolve) => setTimeout(resolve, 350))
  await flushPromises()
  ;[...body().querySelectorAll<HTMLElement>('[role="option"]')]
    .find((o) => o.textContent?.includes(text))!
    .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await flushPromises()
}

function typePrice(value: string) {
  const price = body().querySelector<HTMLInputElement>('dialog[open] [data-price-input]')!
  price.value = value
  price.dispatchEvent(new Event('input'))
}
const clickDialog = (action: string) =>
  body().querySelector<HTMLButtonElement>(`dialog[open] [data-action="${action}"]`)!.click()

beforeEach(() => {
  vi.mocked(fetchPassportRates).mockResolvedValue(RATES)
  vi.mocked(saveCompanyRate).mockResolvedValue({ filled: 3, updated: 0, kept: 0 })
  vi.mocked(saveReferenceRate).mockResolvedValue({ filled: 0, updated: 0, kept: 0 })
  vi.mocked(fetchStepRates).mockResolvedValue([
    {
      id: 1,
      reference: { id: 7, code: 'PT-0003', name: 'Abdul Malek' },
      company: null,
      steps: { medical: 10000, calling: 15000, visa: 0 },
      passports: 4,
      price_low: 40000,
      price_high: 40000,
    },
  ])
  vi.mocked(saveStepRates).mockResolvedValue({ returned: 0 })
  vi.mocked(fetchReportReferences).mockResolvedValue([
    { id: 8, name: 'Karim Travels', type: 'agency', type_label: 'Agency' },
  ])
  vi.mocked(fetchCompanyReport).mockResolvedValue({
    data: [{ id: 1, name: 'IOI Corporation', country_code: 'MY' }],
  } as unknown as CompanyReport)
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('PartyRatesView', () => {
  it('opens on the party rates tab and switches tabs in the URL', async () => {
    await mountView()
    expect(wrapper.get('[data-tab="party"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[data-tab="party"]').text()).toContain('1')
    expect(wrapper.find('[data-panel="standard"]').exists()).toBe(false)
    expect(wrapper.get('[data-unpriced]').text()).toContain('3 passports have no price yet')

    const row = wrapper.get('[data-party-rate="7-2"]')
    expect(row.text()).toContain('Abdul Malek')
    expect(row.text()).toContain('40,000.00')
    expect(row.get('[data-difference]').text()).toBe('5,000.00 less')

    await wrapper.get('[data-tab="standard"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'standard' })
    expect(wrapper.find('[data-panel="party"]').exists()).toBe(false)
    expect(wrapper.get('[data-standard-summary]').text()).toBe(
      '1 of 2 companies have a standard rate.',
    )
  })

  it('adds a party rate: choose the party and the company, type the rate', async () => {
    await mountView()
    await wrapper.get('[data-add-party-rate]').trigger('click')
    await flushPromises()

    typePrice('38000')
    clickDialog('save')
    await flushPromises()
    expect(body().textContent).toContain('Choose the party.')

    await choose('data-new-party', 'kar', 'Karim Travels')
    await choose('data-new-company', 'ioi', 'IOI Corporation')
    clickDialog('save')
    await flushPromises()
    expect(saveReferenceRate).toHaveBeenCalledWith(8, 1, 38000, false)
    expect(fetchPassportRates).toHaveBeenCalledTimes(2)
  })

  it('edits or removes a party rate from its row', async () => {
    await mountView()
    await wrapper.get('[data-party-rate="7-2"] [data-edit-party-rate]').trigger('click')
    await flushPromises()
    expect(body().querySelector('dialog[open] [data-new-party]')).toBeNull()
    clickDialog('remove')
    await flushPromises()
    expect(saveReferenceRate).toHaveBeenCalledWith(7, 2, null, false)
  })

  it('adds a standard rate and edits one on the standard rates tab', async () => {
    await mountView('/?tab=standard')
    expect(wrapper.get('[data-company="1"] [data-standard-rate]').text()).toBe('Not set')

    await wrapper.get('[data-add-standard-rate]').trigger('click')
    await flushPromises()
    await choose('data-new-company', 'ioi', 'IOI Corporation')
    typePrice('45000')
    clickDialog('save')
    await flushPromises()
    expect(saveCompanyRate).toHaveBeenCalledWith(1, 45000, false)

    await wrapper.get('[data-company="2"] [data-edit-standard-rate]').trigger('click')
    await flushPromises()
    expect(body().querySelector<HTMLInputElement>('dialog[open] [data-price-input]')!.value).toBe(
      '45000',
    )
    clickDialog('remove')
    await flushPromises()
    expect(saveCompanyRate).toHaveBeenCalledWith(2, null, false)
  })

  it('pages the standard rates (15 per page by default), and a search starts on page 1', async () => {
    const many = Array.from({ length: 20 }, (_, i) => company(i + 1, `Company ${i + 1}`, 1000))
    vi.mocked(fetchPassportRates).mockResolvedValue({ companies: many, references: [] })
    await mountView('/?tab=standard')

    const rows = () => body().querySelectorAll('[data-standard-rates] tbody tr[data-company]')
    expect(rows()).toHaveLength(15)
    expect(body().textContent).toContain('Showing 1–15 of 20 companies')
    expect(body().textContent).toContain('Page 1 of 2')

    await router.push('/?tab=standard&page=2')
    await flushPromises()
    expect(rows()).toHaveLength(5)
    expect(body().textContent).toContain('Showing 16–20 of 20 companies')

    const filter = body().querySelector<HTMLInputElement>('#standard-filter')!
    filter.value = 'Company 1'
    filter.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(router.currentRoute.value.query.page).toBeUndefined()
    // Company 1 and Company 10–19.
    expect(rows()).toHaveLength(11)
  })

  it('keeps passport step payments on their own tab, one per party, apart from the party rate', async () => {
    await mountView()
    expect(wrapper.get('[data-tab="steps"]').text()).toContain('1')
    // The party rate row has no step amounts.
    expect(wrapper.find('[data-party-rate="7-2"] [data-step]').exists()).toBe(false)

    await wrapper.get('[data-tab="steps"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'steps' })
    const row = wrapper.get('[data-step-rate="7"]')
    expect(row.get('[data-step="medical"]').text()).toBe('10,000.00')
    expect(row.get('[data-step="flight"]').text()).toBe('15,000.00')
    expect(row.text()).toContain('4')

    await row.get('[data-edit-step-rate]').trigger('click')
    await flushPromises()
    // No company: it is the same for all the party's companies.
    expect(body().querySelector('dialog[open] [data-field="company"]')).toBeNull()
    const flight = () => body().querySelector('dialog[open] [data-flight]')!.textContent
    expect(step('medical').value).toBe('10000')
    step('visa').value = '20,000'
    step('visa').dispatchEvent(new Event('input'))
    await flushPromises()
    expect(flight()).toContain('more than the lowest passport price (40,000.00)')
    clickDialog('save')
    await flushPromises()
    expect(saveStepRates).not.toHaveBeenCalled()

    step('visa').value = '5000'
    step('visa').dispatchEvent(new Event('input'))
    await flushPromises()
    expect(flight()).toContain('Flight: 10,000.00 (the rest of 40,000.00)')
    clickDialog('save')
    await flushPromises()
    expect(saveStepRates).toHaveBeenCalledWith(
      7,
      null,
      { medical: 10000, calling: 15000, visa: 5000 },
      false,
    )
    expect(fetchStepRates).toHaveBeenCalledTimes(3)
  })

  it('adds a passport step payment for all companies (company empty), and removes one', async () => {
    await mountView('/?tab=steps')
    expect(wrapper.get('[data-step-rate="7"] [data-company]').text()).toBe('All companies')
    await wrapper.get('[data-add-step-rate]').trigger('click')
    await flushPromises()
    await choose('data-new-party', 'kar', 'Karim Travels')
    step('medical').value = '5000'
    step('medical').dispatchEvent(new Event('input'))
    clickDialog('save')
    await flushPromises()
    expect(saveStepRates).toHaveBeenCalledWith(
      8,
      null,
      { medical: 5000, calling: 0, visa: 0 },
      false,
    )

    await wrapper.get('[data-step-rate="7"] [data-edit-step-rate]').trigger('click')
    await flushPromises()
    clickDialog('remove')
    await flushPromises()
    expect(saveStepRates).toHaveBeenLastCalledWith(7, null, null, false)
  })

  it('adds a passport step payment for one company of a party (user, 2026-12-15)', async () => {
    await mountView('/?tab=steps')
    await wrapper.get('[data-add-step-rate]').trigger('click')
    await flushPromises()
    await choose('data-new-party', 'kar', 'Karim Travels')
    // No step payment yet for this company: no "already has" note.
    await choose('data-new-company', 'ioi', 'IOI Corporation')
    expect(body().querySelector('dialog[open] [data-has-steps]')).toBeNull()
    step('medical').value = '8000'
    step('medical').dispatchEvent(new Event('input'))
    step('calling').value = '12000'
    step('calling').dispatchEvent(new Event('input'))
    clickDialog('save')
    await flushPromises()
    expect(saveStepRates).toHaveBeenCalledWith(
      8,
      1,
      { medical: 8000, calling: 12000, visa: 0 },
      false,
    )
  })
})

function step(key: string) {
  return body().querySelector<HTMLInputElement>(`dialog[open] [data-step="${key}"]`)!
}
