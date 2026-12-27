import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentGroupsView from '../AgentGroupsView.vue'
import { deleteAgentGroup } from '@/api/agents'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { Role } from '@/types/auth'
import type { AgentGroupRow } from '@/types/agents'

const row = (overrides: Partial<AgentGroupRow>): AgentGroupRow => ({
  id: 1,
  group_no: 1,
  name: 'Bangladesh_Group_1',
  assigned_date: '2026-12-10',
  agent: { id: 5, code: 'AG-005', name: 'Bangladesh One Overseas Ltd.', rl_number: '1781' },
  passports_count: 39,
  sent_count: 39,
  created_by: null,
  created_at: '2026-12-10T07:24:00Z',
  ...overrides,
})

vi.mock('@/api/agents', () => ({
  listAgentGroups: vi.fn(async (): Promise<AgentGroupRow[]> => [
    row({
      id: 2,
      group_no: 2,
      name: 'Bangladesh_Group_2',
      passports_count: 79,
      sent_count: 99,
      breakdown: [
        { status: 'returned', label: 'Returned to owner', count: 20 },
        { status: 'waiting_slip', label: 'Waiting for medical slip', count: 79 },
      ],
    }),
    row({}),
    row({ id: 3, group_no: 3, name: 'Bangladesh_Group_3', passports_count: 0, sent_count: 51 }),
    row({
      id: 4,
      group_no: 1,
      name: 'Bangladesh_One_Final_1',
      is_final: true,
      assigned_date: '2026-12-20',
      slip_date_from: '2026-12-20',
      slip_date_to: '2026-12-21',
      passports_count: 35,
      sent_count: 35,
    }),
  ]),
  deleteAgentGroup: vi.fn(async () => undefined),
}))

let wrapper: VueWrapper

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

async function mountAs(role: Role) {
  setActivePinia(createPinia())
  useAuthStore().user = makeUser({ role })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'agent-groups', component: AgentGroupsView },
      { path: '/p', name: 'passports', component: { template: '<div />' } },
      { path: '/g/:id', name: 'agent-group-print', component: { template: '<div />' } },
      { path: '/g/:id/page', name: 'agent-group', component: { template: '<div />' } },
    ],
  })
  await router.push('/')
  wrapper = mount(AgentGroupsView, { global: { plugins: [router] } })
  await flushPromises()
}

describe('AgentGroupsView', () => {
  it('shows every passport sent, then where they are now (user, 2026-12-26)', async () => {
    await mountAs('data_entry')
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0]!.get('[data-sent]').text()).toBe('99')
    expect(rows[0]!.find('[data-existing]').exists()).toBe(false)
    expect(rows[0]!.get('[data-breakdown] .font-semibold').text()).toBe('Returned to owner: 20')
    expect(rows[0]!.find('[data-left]').exists()).toBe(false)
    expect(rows[1]!.get('[data-sent]').text()).toBe('39')
    expect(rows[1]!.find('[data-existing]').exists()).toBe(false)
  })

  it("shows where each group's passports are now and links to the group page", async () => {
    await mountAs('data_entry')
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0]!.get('[data-breakdown]').text()).toContain('Returned to owner: 20')
    expect(rows[0]!.get('[data-breakdown]').text()).toContain('Waiting for medical slip: 79')
    expect(rows[0]!.get('[data-group-link]').attributes('href')).toBe('/g/2/page')
    // The whole-group button is gone: chosen passports are sent back on the group page.
    expect(wrapper.find('[data-back-to-office]').exists()).toBe(false)
  })

  it('has no Show filter; an empty group shows without a print view, with Delete (user, 2026-12-27)', async () => {
    await mountAs('data_entry')
    expect(wrapper.find('[data-show]').exists()).toBe(false)
    const names = () => wrapper.findAll('[data-group-link]').map((a) => a.text())
    expect(names()).toEqual(['Bangladesh_Group_2', 'Bangladesh_Group_1', 'Bangladesh_Group_3'])
    const empty = wrapper.get('[data-group="3"]')
    expect(empty.find('[data-print-view]').exists()).toBe(false)
    expect(empty.find('[data-delete-group]').exists()).toBe(true)
  })

  it('lists final groups on their own tab, never with a Delete (user, 2026-12-27)', async () => {
    await mountAs('data_entry')
    const names = () => wrapper.findAll('[data-group-link]').map((a) => a.text())
    expect(names()).not.toContain('Bangladesh_One_Final_1')

    await wrapper.get('[data-tab="final"]').trigger('click')
    await flushPromises()
    expect(names()).toEqual(['Bangladesh_One_Final_1'])
    expect(wrapper.get('thead').text()).toContain('Slip date')
    // Slips on two days: first – last.
    expect(wrapper.get('[data-group="4"] [data-group-date]').text()).toBe('20/12/2026 – 21/12/2026')
    expect(wrapper.find('[data-delete-group]').exists()).toBe(false)
  })

  it('deletes a not-final group with nothing left with the agent', async () => {
    await mountAs('data_entry')
    await wrapper.get('[data-group="3"] [data-delete-group]').trigger('click')
    await flushPromises()
    const confirm = wrapper.findAll('button').find((b) => b.text() === 'Delete')!
    await confirm.trigger('click')
    await flushPromises()
    expect(deleteAgentGroup).toHaveBeenCalledWith(3)
  })
})
