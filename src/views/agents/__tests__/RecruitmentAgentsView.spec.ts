import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import RecruitmentAgentsView from '../RecruitmentAgentsView.vue'
import { setPerPage } from '@/composables/usePerPage'
import type { RecruitmentAgent } from '@/types/agents'

vi.mock('@/api/agents', () => ({
  listAgents: vi.fn(async (): Promise<RecruitmentAgent[]> =>
    Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      code: `AG-${String(i + 1).padStart(3, '0')}`,
      name: `Agency ${i + 1}`,
      rl_number: `RL-${5000 + i + 1}`,
      is_own: false,
      phone: null,
      address: null,
      notes: null,
      is_active: true,
      current_count: 0,
      counted_count: 0,
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
    })),
  ),
  updateAgent: vi.fn(),
}))

let wrapper: VueWrapper
let router: Router
afterEach(() => wrapper?.unmount())

async function mountPage(path = '/staff/agents') {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/staff/agents', component: RecruitmentAgentsView },
      { path: '/staff/agents/report', name: 'agent-report', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
  await flushPromises()
}

describe('Recruitment Agents', () => {
  it('pages the agents', async () => {
    setPerPage(15)
    await mountPage()

    expect(wrapper.findAll('tr[data-agent]')).toHaveLength(15)
    expect(wrapper.get('[data-agents-pager]').text()).toContain('Showing 1–15 of 20 agents')

    await router.replace('/staff/agents?page=2')
    await flushPromises()
    expect(wrapper.findAll('tr[data-agent]')).toHaveLength(5)
  })

  it('a new search starts from page 1, paging the matches', async () => {
    setPerPage(15)
    await mountPage('/staff/agents?page=2')

    await wrapper.get('input[type="search"]').setValue('Agency 1')
    await flushPromises()
    expect(router.currentRoute.value.query.page).toBeUndefined()
    // Agency 1 and 10–19.
    expect(wrapper.findAll('tr[data-agent]')).toHaveLength(11)
  })
})
