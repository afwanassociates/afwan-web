import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentReportView from '../AgentReportView.vue'
import { fetchAgentReport, fetchAgentReportPassports } from '@/api/agents'
import type { AgentReport, AgentReportPassport } from '@/types/agents'

vi.mock('@/api/agents', () => ({
  fetchAgentReport: vi.fn(),
  fetchAgentReportPassports: vi.fn(async () => ({ data: [], agent: null })),
}))

const BUCKETS = {
  not_started: 1,
  medical_pending: 0,
  fit: 0,
  unfit: 0,
  calling: 2,
  visa: 0,
  bmet: 1,
  flight: 3,
  completed: 4,
  returned: 0,
}

const REPORT: AgentReport = {
  agents: [
    {
      id: 1,
      code: 'AG-001',
      name: 'Tania Treaders ltd',
      rl_number: 'RL-2201',
      is_own: false,
      is_active: true,
      current: 11,
      counted: 9,
      waiting_approval: 1,
      waiting_decision: 0,
      buckets: BUCKETS,
    },
  ],
  no_agent: { current: 0, waiting_approval: 0, buckets: { ...BUCKETS, completed: 0 } },
  buckets: Object.keys(BUCKETS) as AgentReport['buckets'],
}

let wrapper: VueWrapper
afterEach(() => wrapper?.unmount())

describe('Agent report', () => {
  it('shows every step from entry to flight, without Counted or Waiting approval', async () => {
    vi.mocked(fetchAgentReport).mockResolvedValue(REPORT)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/staff/agents/report', component: AgentReportView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/staff/agents/report')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()

    const headers = wrapper.findAll('thead th').map((th) => th.text())
    expect(headers).toEqual([
      'Agent',
      'RL No.',
      'Now',
      'No slip yet',
      'Medical pending',
      'Fit',
      'Unfit',
      'Calling',
      'Visa',
      'BMET',
      'Flight pending',
      'Flight done',
      'Returned',
    ])
    expect(wrapper.text()).not.toContain('Counted')
    expect(wrapper.text()).not.toContain('Waiting approval')
    expect(wrapper.get('[data-report-agent="1"]').text()).toContain('4')
    // The headers stay at the top and the No agent row at the bottom while the table scrolls.
    expect(wrapper.get('[data-table-scroll]').classes()).toContain('overflow-auto')
    expect(wrapper.get('[data-agent-table] thead').classes()).toContain('sticky')
    // The Totals row (every agent + No agent) stays at the bottom.
    expect(wrapper.get('[data-agent-table] tfoot').classes()).toContain('sticky')
    const totals = wrapper.get('[data-agent-totals]')
    const sum = [...REPORT.agents, REPORT.no_agent].reduce((n, row) => n + row.current, 0)
    expect(totals.get('[data-total="current"]').text()).toBe(String(sum))
    expect(totals.text()).toContain('+ No agent')
  })

  it('opens the passports right under the agent, pages them, and hides on Hide or a click elsewhere', async () => {
    const { setPerPage } = await import('@/composables/usePerPage')
    setPerPage(15)
    vi.mocked(fetchAgentReport).mockResolvedValue(REPORT)
    const fits: AgentReportPassport[] = Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      entry_no: i + 1,
      passport_name: `Person ${i + 1}`,
      passport_number: `A${i + 1}`,
      reference: null,
      company: null,
      bucket: 'fit',
      assignment: {
        id: i + 1,
        status: 'approved',
        assigned_date: '2026-11-01',
        ended_date: null,
        is_current: true,
        count_decision: null,
        counted: false,
      },
    }))
    vi.mocked(fetchAgentReportPassports).mockResolvedValue({
      data: fits,
      agent: REPORT.agents[0],
    } as never)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/staff/agents/report', component: AgentReportView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/staff/agents/report')
    wrapper = mount(
      { template: '<div><RouterView /><p data-outside>outside</p></div>' },
      { global: { plugins: [router] }, attachTo: document.body },
    )
    await flushPromises()

    await router.replace('/staff/agents/report?agent=1&bucket=fit')
    await flushPromises()
    const agentRow = wrapper.get('[data-report-agent="1"]').element
    const panelRow = wrapper.get('[data-passports-row]').element
    expect(agentRow.nextElementSibling).toBe(panelRow)
    expect(wrapper.findAll('[data-agent-passports] tbody tr')).toHaveLength(15)
    expect(wrapper.get('[data-agent-passports]').text()).toContain('Showing 1–15 of 20')

    await router.replace('/staff/agents/report?agent=1&bucket=fit&page=2')
    await flushPromises()
    expect(wrapper.findAll('[data-agent-passports] tbody tr')).toHaveLength(5)

    await wrapper.get('[data-hide-passports]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-agent-passports]').exists()).toBe(false)

    await router.replace('/staff/agents/report?agent=1&bucket=fit')
    await flushPromises()
    expect(wrapper.find('[data-agent-passports]').exists()).toBe(true)
    ;(wrapper.get('[data-outside]').element as HTMLElement).click()
    await flushPromises()
    expect(wrapper.find('[data-agent-passports]').exists()).toBe(false)
  })

  it('pages the agents and keeps the page while passports open', async () => {
    const { setPerPage } = await import('@/composables/usePerPage')
    setPerPage(15)
    const agents = Array.from({ length: 20 }, (_, i) => ({
      ...REPORT.agents[0]!,
      id: i + 1,
      code: `AG-${i + 1}`,
      name: `Agent ${i + 1}`,
    }))
    vi.mocked(fetchAgentReport).mockResolvedValue({ ...REPORT, agents })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/staff/agents/report', component: AgentReportView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/staff/agents/report')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()

    expect(wrapper.findAll('[data-report-agent]')).toHaveLength(15)
    expect(wrapper.get('[data-agents-pager]').text()).toContain('Showing 1–15 of 20 agents')

    await router.replace('/staff/agents/report?agents_page=2')
    await flushPromises()
    expect(wrapper.findAll('[data-report-agent]')).toHaveLength(5)
    expect(wrapper.find('[data-report-none]').exists()).toBe(true)

    await wrapper.get('[data-report-agent="18"] button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ agents_page: '2', agent: '18' })
    expect(wrapper.findAll('[data-report-agent]')).toHaveLength(5)
  })
})
