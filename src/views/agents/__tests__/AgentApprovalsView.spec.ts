import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import AgentApprovalsView from '../AgentApprovalsView.vue'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import {
  approveReference,
  bulkApproveAgentUndo,
  downloadAgentApprovalsCsv,
  listAgentApprovals,
  listAgentUndoRequests,
  listPendingReferences,
  rejectAgentUndo,
} from '@/api/agents'

vi.mock('@/api/agents', () => ({
  listAgentApprovals: vi.fn(),
  approveAgentAssignment: vi.fn(),
  bulkApproveAgentAssignments: vi.fn(),
  returnAgentAssignment: vi.fn(),
  downloadAgentApprovalsCsv: vi.fn(async () => 'agent-approvals.csv'),
  listPendingReferences: vi.fn(async () => []),
  approveReference: vi.fn(async () => ({ updated: [{ id: 7 }], skipped: [] })),
  fetchAgentApprovalCount: vi.fn(async () => 0),
  fetchAgentUndoRequestCount: vi.fn(async () => 1),
  fetchAgentChangeCount: vi.fn(async () => 0),
  listAgentUndoRequests: vi.fn(),
  listApprovalAgentCounts: vi.fn(async () => [
    { id: 1, code: 'AG-001', name: 'Own Company', rl_number: 'RL-1', is_own: true, count: 4 },
    { id: 2, code: 'AG-002', name: 'Karim Overseas', rl_number: 'RL-2', is_own: false, count: 3 },
  ]),
  bulkApproveAgentUndo: vi.fn(async () => ({ updated: [{ id: 7 }], skipped: [] })),
  rejectAgentUndo: vi.fn(async () => ({})),
}))

const ROW = {
  id: 7,
  passport_entry_id: 3,
  agent: { id: 1, code: 'AG-001', name: 'Tania Treaders ltd', rl_number: 'RL-2201' },
  assigned_date: '2026-11-19',
  ended_date: null,
  remark: null,
  status: 'returned',
  status_label: 'Returned for correction',
  is_current: false,
  approved_at: null,
  returned_at: null,
  return_reason: 'Wrong agent',
  count_decision: null,
  decision_note: null,
  passport: {
    id: 3,
    entry_no: 3,
    passport_name: 'HELLO',
    passport_number: 'A1',
    bucket: 'not_started',
  },
  can: { approve: false },
}

let wrapper: VueWrapper
afterEach(() => wrapper?.unmount())

describe('Agent Approvals: Export CSV', () => {
  it('exports the tab that is open (Waiting for approval, then Returned)', async () => {
    vi.mocked(listAgentApprovals).mockResolvedValue({
      data: [ROW],
      meta: { current_page: 1, last_page: 1, per_page: 200, total: 1, from: 1, to: 1 },
    } as never)
    setActivePinia(createPinia())
    useAuthStore().user = makeUser({ role: 'operation_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: AgentApprovalsView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()

    await wrapper.get('[data-export]').trigger('click')
    await flushPromises()
    expect(downloadAgentApprovalsCsv).toHaveBeenLastCalledWith('pending', undefined, undefined)

    await wrapper.get('[data-tab="returned"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-export]').trigger('click')
    await flushPromises()
    expect(downloadAgentApprovalsCsv).toHaveBeenLastCalledWith('returned', undefined, undefined)
  })

  it('pages the list like the other lists: Showing, Rows per page, Previous / Next', async () => {
    vi.mocked(listAgentApprovals).mockResolvedValue({
      data: [ROW],
      meta: { current_page: 1, last_page: 3, per_page: 15, total: 31, from: 1, to: 15 },
    } as never)
    setActivePinia(createPinia())
    useAuthStore().user = makeUser({ role: 'operation_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: AgentApprovalsView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/?tab=returned')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()

    expect(listAgentApprovals).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'returned', page: 1, per_page: 15 }),
    )
    const pager = wrapper.get('[data-pager]')
    expect(pager.text()).toContain('Showing 1–15 of 31')
    expect(pager.text()).toContain('Page 1 of 3')
    expect(pager.find('select').exists()).toBe(true)

    await pager
      .findAll('a')
      .find((a) => a.text() === 'Next')!
      .trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'returned', page: '2' })
    expect(listAgentApprovals).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'returned', page: 2 }),
    )
  })

  it('approves reference-wise: pick a reference, then Approve all of it', async () => {
    vi.mocked(listAgentApprovals).mockResolvedValue({
      data: [{ ...ROW, status: 'pending', can: { approve: true } }],
      meta: { current_page: 1, last_page: 1, per_page: 15, total: 1, from: 1, to: 1 },
    } as never)
    vi.mocked(listPendingReferences).mockResolvedValue([
      { id: 4, name: 'Shamim Ahmed', code: 'PT-0004', pending: 3 },
      { id: 5, name: 'Abdul Halim', code: 'PT-0005', pending: 1 },
    ])
    setActivePinia(createPinia())
    useAuthStore().user = makeUser({ role: 'operation_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: AgentApprovalsView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/')
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()

    const select = wrapper.get('[data-reference-filter] select')
    expect(select.findAll('option').map((o) => o.text())).toContain('Shamim Ahmed (3)')
    expect(wrapper.find('[data-approve-reference]').exists()).toBe(false)

    await select.setValue('4')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ reference: '4' })
    expect(listAgentApprovals).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'pending', reference_id: 4 }),
    )

    const approveAll = wrapper.get('[data-approve-reference]')
    expect(approveAll.text()).toBe('Approve all of Shamim Ahmed (3)')
    await approveAll.trigger('click')
    await flushPromises()
    expect(approveReference).toHaveBeenCalledWith(4)
  })
})

describe('Agent Approvals: Undo requests', () => {
  const UNDO = {
    ...ROW,
    status: 'approved',
    is_current: true,
    undo_reason: 'Wrong agent picked',
    undo_requested_by: { id: 5, name: 'Rima Data' },
    can: { approve: false, decide_undo: true },
  }

  async function openUndoTab(rows = [UNDO]) {
    vi.mocked(listAgentUndoRequests).mockResolvedValue({
      data: rows,
      meta: { current_page: 1, last_page: 1, per_page: 15, total: rows.length, from: 1, to: 1 },
    } as never)
    setActivePinia(createPinia())
    useAuthStore().user = makeUser({ role: 'operation_head' })
    useAuthStore().user = makeUser({ role: 'operation_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: AgentApprovalsView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push('/?tab=undo')
    wrapper = mount(
      { template: '<RouterView />' },
      { global: { plugins: [router] }, attachTo: document.body },
    )
    await flushPromises()
  }

  it('lists the requests with the reason and who asked, with the count on the tab', async () => {
    await openUndoTab()

    expect(listAgentUndoRequests).toHaveBeenCalled()
    expect(wrapper.get('[data-tab="undo"]').text()).toContain('Undo agent request (1)')
    const row = wrapper.get('[data-assignment="7"]').text()
    expect(row).toContain('Wrong agent picked')
    expect(row).toContain('Rima Data')
    expect(wrapper.find('[data-export]').exists()).toBe(false)
  })

  it('ticks the requests and approves them together; no single Approve button', async () => {
    await openUndoTab([UNDO, { ...UNDO, id: 8 }])

    expect(wrapper.find('[data-approve-undo]').exists()).toBe(false)
    expect(wrapper.find('[data-approve]').exists()).toBe(false)
    const ticks = wrapper.findAll('tbody input[type="checkbox"]')
    expect(ticks).toHaveLength(2)
    await ticks[0]!.setValue(true)
    await ticks[1]!.setValue(true)
    const approve = wrapper.get('[data-bulk-approve]')
    expect(approve.text()).toBe('Approve ticked (2)')
    await approve.trigger('click')
    await flushPromises()

    expect(bulkApproveAgentUndo).toHaveBeenCalledWith([7, 8])
  })

  it('Reject asks for a reason', async () => {
    await openUndoTab()
    await wrapper.get('[data-reject-undo]').trigger('click')
    await flushPromises()

    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-field="reason"] textarea',
    )!
    textarea.value = 'Agent is right'
    textarea.dispatchEvent(new Event('input'))
    textarea.closest('form')!.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(rejectAgentUndo).toHaveBeenCalledWith(7, 'Agent is right')
  })

  it('does not let the one who asked decide', async () => {
    await openUndoTab([{ ...UNDO, can: { approve: false, decide_undo: false } }])

    expect(wrapper.find('tbody input[type="checkbox"]').exists()).toBe(false)
    expect(wrapper.find('[data-bulk-approve]').exists()).toBe(false)
    expect(wrapper.text()).toContain('You asked for this one')
  })

  it('names the first tab "Waiting agent for approval"', async () => {
    await openUndoTab()

    expect(wrapper.get('[data-tab="pending"]').text()).toContain('Waiting agent for approval')
  })

  it('says so when no undo agent request is waiting', async () => {
    await openUndoTab([])

    expect(wrapper.get('[data-empty]').text()).toBe('No undo agent request is waiting.')
  })
})

describe('Agent Approvals: Approved agent, agent-wise', () => {
  async function openApproved(path = '/?tab=approved') {
    vi.mocked(listAgentApprovals).mockResolvedValue({
      data: [{ ...ROW, status: 'approved' }],
      meta: { current_page: 1, last_page: 1, per_page: 15, total: 1, from: 1, to: 1 },
    } as never)
    setActivePinia(createPinia())
    useAuthStore().user = makeUser({ role: 'operation_head' })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: AgentApprovalsView },
        { path: '/p/:id', name: 'passport-detail', component: { template: '<div />' } },
      ],
    })
    await router.push(path)
    wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [router] } })
    await flushPromises()
    return router
  }

  async function openAgentOptions() {
    const input = wrapper.get('[data-approved-agents] [data-agent-search] input')
    await input.trigger('focus')
    await input.trigger('click')
    await flushPromises()
    return wrapper.findAll('[data-approved-agents] [role="option"]').map((o) => o.text())
  }

  async function pickAgent(name: string) {
    await openAgentOptions()
    const option = wrapper
      .findAll('[data-approved-agents] [role="option"]')
      .find((o) => o.text().includes(name))!
    await option.trigger('mousedown')
    await option.trigger('click')
    await flushPromises()
  }

  it('names the tab "Approved agent" and shows each agent with its count', async () => {
    await openApproved()

    expect(wrapper.get('[data-tab="approved"]').text()).toBe('Approved agent')
    const bar = wrapper.get('[data-approved-agents]')
    expect(bar.get('[data-agent-showing]').text()).toContain('All agents')
    expect(bar.get('[data-agent-count]').text()).toContain('7')
    const options = await openAgentOptions()
    expect(options.join(' ')).toContain('Karim Overseas')
    expect(options.join(' ')).toContain('Own Company')
  })

  it('lists one agent at a time, kept in the address, and exports that agent', async () => {
    const router = await openApproved()

    await pickAgent('Karim Overseas')
    expect(router.currentRoute.value.query).toEqual({ tab: 'approved', agent: '2' })
    expect(listAgentApprovals).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'approved', agent_id: 2 }),
    )
    expect(wrapper.get('[data-agent-showing]').text()).toContain('Karim Overseas')

    await wrapper.get('[data-export]').trigger('click')
    await flushPromises()
    expect(downloadAgentApprovalsCsv).toHaveBeenLastCalledWith('approved', undefined, 2)

    // The dropdown's × goes back to all agents.
    await wrapper
      .get('[data-approved-agents]')
      .findAll('button')
      .find((b) => b.text().startsWith('Clear'))!
      .trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tab: 'approved' })
  })

  it('has no agent cards on the other tabs', async () => {
    await openApproved('/?tab=returned')

    expect(wrapper.find('[data-approved-agents]').exists()).toBe(false)
  })
})
