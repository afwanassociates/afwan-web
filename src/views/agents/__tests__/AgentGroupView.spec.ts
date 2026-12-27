import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentGroupView from '../AgentGroupView.vue'
import { bulkRequestAgentUndo, fetchAgentGroupPassports } from '@/api/agents'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'
import type { AgentGroupPassports } from '@/types/agents'

const passport = (
  id: number,
  overrides: Partial<AgentGroupPassports['passports'][number]>,
): AgentGroupPassports['passports'][number] => ({
  id,
  entry_no: id,
  passport_name: `Person ${id}`,
  passport_number: `A0000${id}`,
  reference: 'Karim',
  company: null,
  medical_slip_date: null,
  status: 'waiting_slip',
  status_label: 'Waiting for medical slip',
  can_send_back: true,
  send_back_blocker: null,
  ...overrides,
})

const group = (): AgentGroupPassports => ({
  id: 2,
  name: 'Bangladesh_Group_2',
  assigned_date: '2026-12-10',
  agent: { id: 5, code: 'AG-005', name: 'Bangladesh One', rl_number: '1781' },
  created_by: 'Rana',
  breakdown: [
    { status: 'returned', label: 'Returned to owner', count: 1 },
    { status: 'slip_issued', label: 'Medical slip issued', count: 1 },
    { status: 'waiting_slip', label: 'Waiting for medical slip', count: 2 },
  ],
  passports: [
    passport(11, {}),
    passport(12, {
      latest_status: {
        stage: 'medical',
        stage_label: 'Medical',
        status: 'fit',
        status_label: 'Fit',
        text: 'Medical fit - mark Online',
        tone: 'amber',
        date: '2026-12-02',
      },
    }),
    passport(13, {
      status: 'slip_issued',
      status_label: 'Medical slip issued',
      medical_slip_date: '2026-12-20',
      can_send_back: false,
      send_back_blocker: 'The medical slip is issued.',
    }),
    passport(14, {
      status: 'returned',
      status_label: 'Returned to owner',
      can_send_back: false,
      latest_status: {
        stage: 'medical',
        stage_label: 'Medical',
        status: 'pending',
        status_label: 'Pending',
        text: 'Medical: Pending',
        tone: 'amber',
        date: '2026-11-23',
      },
    }),
  ],
})

vi.mock('@/api/agents', () => ({
  fetchAgentGroupPassports: vi.fn(),
  bulkRequestAgentUndo: vi.fn(),
}))

let wrapper: VueWrapper

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

async function mountAs(role: Role) {
  vi.mocked(fetchAgentGroupPassports).mockResolvedValue(group())
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role })
  const stub = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/g/:id', name: 'agent-group', component: AgentGroupView },
      { path: '/', name: 'agent-groups', component: stub },
      { path: '/g/:id/print', name: 'agent-group-print', component: stub },
      { path: '/p/:id', name: 'passport-detail', component: stub },
    ],
  })
  await router.push('/g/2')
  wrapper = mount(AgentGroupView, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
}

describe('AgentGroupView', () => {
  it('lists every passport sent with where it is now (user, 2026-12-26)', async () => {
    await mountAs('data_entry')
    expect(fetchAgentGroupPassports).toHaveBeenCalledWith(2)
    expect(wrapper.get('h1').text()).toBe('Bangladesh_Group_2')
    expect(wrapper.get('[data-breakdown]').text()).toContain('Returned to owner 1')
    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
    expect(wrapper.get('[data-passport="13"] [data-status]').text()).toBe('Medical slip issued')
    // Returned to owner, and the step it was at: slip entered, no result (user, 2026-12-26).
    expect(wrapper.get('[data-passport="14"] [data-latest]').text()).toContain(
      'Medical slip issued',
    )
    expect(
      wrapper.get('[data-passport="12"] [data-latest] [data-tone]').attributes('data-tone'),
    ).toBe('green')
    expect(wrapper.get('[data-passport="13"] [data-blocker]').text()).toBe(
      'The medical slip is issued.',
    )
  })

  it('ticks only passports that can go back, and sends the ticked ones', async () => {
    vi.mocked(bulkRequestAgentUndo).mockResolvedValue({
      updated: [{ id: 11 }],
      skipped: [],
    } as never)
    await mountAs('data_entry')
    expect(wrapper.findAll('[data-tick]')).toHaveLength(2)
    expect(wrapper.find('[data-passport="13"] [data-tick]').exists()).toBe(false)
    expect(wrapper.get('[data-back-to-office]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-passport="11"] [data-tick]').setValue(true)
    expect(wrapper.get('[data-back-to-office]').text()).toBe('Back to office (1)')
    await wrapper.get('[data-back-to-office]').trigger('click')
    await flushPromises()
    const reason = document.body.querySelector('textarea') as HTMLTextAreaElement
    expect(reason.value).toBe('Back to office from Bangladesh One')
    const confirm = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Send for approval',
    )!
    confirm.click()
    await flushPromises()
    expect(bulkRequestAgentUndo).toHaveBeenCalledWith([11], 'Back to office from Bangladesh One')
    expect(fetchAgentGroupPassports).toHaveBeenCalledTimes(2)
  })

  it('tick all takes every passport that can go back', async () => {
    await mountAs('data_entry')
    await wrapper.get('[data-tick-all]').trigger('change')
    expect(wrapper.get('[data-back-to-office]').text()).toBe('Back to office (2)')
  })

  it('offers no tick boxes to the operations head (who approves)', async () => {
    await mountAs('operation_head')
    expect(wrapper.find('[data-tick]').exists()).toBe(false)
    expect(wrapper.find('[data-back-to-office]').exists()).toBe(false)
    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
  })
})
