import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentPaymentsView from '../AgentPaymentsView.vue'
import { listAgentPayments } from '@/api/agents'
import { setPerPage } from '@/composables/usePerPage'
import type { AgentPaymentsRow } from '@/types/agents'

vi.mock('@/api/agents', () => ({ listAgentPayments: vi.fn() }))

const ROWS = Array.from(
  { length: 20 },
  (_, i) =>
    ({
      id: i + 1,
      code: `AG-${i + 1}`,
      name: `Agent ${i + 1}`,
      rl_number: `RL-${i + 1}`,
      is_own: false,
      is_active: true,
      counted_passports: 2,
      total_paid: 1000,
      pending_amount: 0,
      pending_count: 0,
      average_per_passport: 500,
    }) as unknown as AgentPaymentsRow,
)

let wrapper: VueWrapper
afterEach(() => wrapper?.unmount())

describe('Agent payments', () => {
  it('shows the totals as cards and pages the agents', async () => {
    setPerPage(15)
    vi.mocked(listAgentPayments).mockResolvedValue(ROWS)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/accounts/agents', component: AgentPaymentsView },
        { path: '/a/:id', name: 'accounts-agent-ledger', component: { template: '<div />' } },
      ],
    })
    await router.push('/accounts/agents')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()

    expect(wrapper.get('[data-total="counted"]').text()).toContain('40')
    expect(wrapper.get('[data-total="paid"]').text()).toContain('Total paid')
    expect(wrapper.findAll('[data-agent-payments]')).toHaveLength(15)
    expect(wrapper.get('[data-agents-pager]').text()).toContain('Showing 1–15 of 20 agents')

    await router.replace('/accounts/agents?page=2')
    await flushPromises()
    expect(wrapper.findAll('[data-agent-payments]')).toHaveLength(5)
  })
})
