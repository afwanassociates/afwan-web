import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ClearancePrintView from '../ClearancePrintView.vue'
import { cancelSettlementEntry, fetchClearance } from '@/api/accounts'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'
import type { ClearanceDetail } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({
  fetchClearance: vi.fn(),
  cancelSettlementEntry: vi.fn(),
}))

function clearance(overrides: Partial<ClearanceDetail> = {}): ClearanceDetail {
  const passport = (id: number) => ({
    id,
    entry_no: id,
    passport_name: `WORKER ${id}`,
    passport_number: `A${id}`,
    kind: 'done' as const,
    stage_label: 'Visa done',
    price: 50000,
    company: 'Al Noor',
    paid: 50000,
    refunded: 0,
    receipts: [{ no: 'CR-2026-0010', date: '2026-11-01', amount: 33333.33 }],
    refunds: [],
    moves: [{ no: 'PM-2026-0003', date: '2026-12-10', amount: 16666.67 }],
  })
  return {
    id: 4,
    clearance_no: 'CL-2026-0001',
    date: '2026-12-10',
    amount: 100000,
    status: 'approved',
    status_label: 'Approved',
    return_reason: null,
    prepared_by: 'Rahim',
    approved_by: 'Accounts Head',
    approved_at: '2026-12-10T12:00:00.000000Z',
    party: {
      id: 5,
      code: 'PT-0005',
      name: 'Karim Traders',
      kind_label: 'Agency',
      rl_number: '1234',
      mobile: '01711000000',
      address: 'Dhaka',
    },
    note: null,
    returned_by: null,
    cancelled_by: null,
    cancelled_at: null,
    cancel_reason: null,
    move: {
      id: 9,
      move_no: 'PM-2026-0003',
      date: '2026-12-10',
      amount: 33333.34,
      note: null,
      status: 'approved',
      status_label: 'Approved',
      return_reason: null,
      cancel_reason: null,
      clearance: { id: 4, clearance_no: 'CL-2026-0001' },
      prepared_by: 'Rahim',
      approved_by: 'Accounts Head',
      lines: [
        { passport_entry_id: 1, entry_no: 1, passport_name: 'WORKER 1', amount: 16666.67 },
        { passport_entry_id: 2, entry_no: 2, passport_name: 'WORKER 2', amount: 16666.67 },
        { passport_entry_id: 3, entry_no: 3, passport_name: 'WORKER 3', amount: -16666.67 },
        { passport_entry_id: 4, entry_no: 4, passport_name: 'WORKER 4', amount: -16666.67 },
      ],
    },
    passports: [passport(1), passport(2)],
    ...overrides,
  }
}

let wrapper: VueWrapper

async function mountView(data: ClearanceDetail, role: Role = 'accounts_head') {
  useAuthStore().user = makeUser({ role })
  vi.mocked(fetchClearance).mockResolvedValue(data)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/c/:id', component: ClearancePrintView }],
  })
  await router.push('/c/4')
  wrapper = mount(
    { template: '<RouterView />' },
    { global: { plugins: [router] }, attachTo: document.body },
  )
  await flushPromises()
}

beforeEach(() => setActivePinia(createPinia()))

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('ClearancePrintView', () => {
  it('prints the clearance letter: party, passports fully paid, and the adjustment', async () => {
    await mountView(clearance())

    expect(fetchClearance).toHaveBeenCalledWith(4)
    const page = wrapper.get('[data-print-document]')
    expect(page.get('[data-number]').text()).toBe('CL-2026-0001')
    expect(page.get('[data-party]').text()).toContain('Karim Traders')
    expect(page.text()).toContain('RL 1234')
    expect(page.get('[data-statement]').text()).toContain('2 passports')
    expect(page.get('[data-statement]').text()).toContain('fully settled')
    expect(page.get('[data-passport="1"]').text()).toContain('Receipts: CR-2026-0010')
    expect(page.get('[data-passport="1"]').text()).toContain('Adjusted: PM-2026-0003')
    expect(page.get('[data-total-price]').text()).toBe('1,00,000.00')
    expect(page.get('[data-total-paid]').text()).toBe('1,00,000.00')
    expect(page.get('[data-move]').text()).toContain('(#3 ৳ 16,666.67, #4 ৳ 16,666.67)')
    expect(page.get('[data-move]').text()).toContain('No new cash was received.')
    expect(wrapper.find('[data-print]').exists()).toBe(true)
    expect(wrapper.find('[data-cancel]').exists()).toBe(false)
  })

  it('shows a waiting clearance as a draft, for the approver to read', async () => {
    await mountView(clearance({ status: 'pending', approved_by: null, approved_at: null }))

    expect(wrapper.find('[data-print-document]').exists()).toBe(true)
    expect(wrapper.text()).toContain('DRAFT — CL-2026-0001')
    expect(wrapper.find('[data-print]').exists()).toBe(false)
  })

  it('lets the super admin cancel an approved clearance, with a reason', async () => {
    vi.mocked(cancelSettlementEntry).mockResolvedValue(undefined)
    await mountView(clearance(), 'super_admin')

    await wrapper.get('[data-cancel]').trigger('click')
    await flushPromises()
    const reason = document.body.querySelector<HTMLTextAreaElement>(
      '[data-field="reason"] textarea',
    )!
    reason.value = 'Wrong passports cleared'
    reason.dispatchEvent(new Event('input'))
    document.body.querySelector<HTMLButtonElement>('[data-action="return"]')!.click()
    await flushPromises()

    expect(cancelSettlementEntry).toHaveBeenCalledWith('clearances', 4, 'Wrong passports cleared')
    expect(fetchClearance).toHaveBeenCalledTimes(2)
  })
})
