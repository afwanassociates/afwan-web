import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import EditRequestsPanel from '../EditRequestsPanel.vue'
import ReturnReasonDialog from '../ReturnReasonDialog.vue'
import { decideEditRequest, fetchEditRequests } from '@/api/accounts'
import type { EditRequestItem } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({
  fetchEditRequests: vi.fn(),
  decideEditRequest: vi.fn(),
  fetchApprovalSummary: vi.fn(async () => ({ pending: 0, returned_mine: 0, is_approver: true })),
}))

function request(overrides: Partial<EditRequestItem> = {}): EditRequestItem {
  return {
    id: 7,
    kind: 'edit',
    status: 'requested',
    status_label: 'Edit requested',
    reason: 'The amount is 50,000',
    requested_by: 'Rina',
    requested_at: '2026-12-06T04:00:00+00:00',
    granted_by: null,
    granted_at: null,
    submitted_by: null,
    submitted_at: null,
    return_reason: null,
    decline_reason: null,
    entry: {
      type: 'cash-receipts',
      id: 50,
      kind: 'Cash receive',
      reference: 'CR-2026-0050',
      title: 'From SHAFIQ/CHAIRMAN (PT-0019)',
      detail: 'Cash · Cash in hand',
      party_id: 19,
      direction: 'in',
      date: '2026-12-02',
      amount: 500000,
      note: null,
    },
    changes: [],
    can: { grant: true, decline: true, approve: false, send_back: false, edit: false },
    ...overrides,
  }
}

let wrapper: VueWrapper

async function mountPanel(
  stage: 'requests' | 'approval',
  items: EditRequestItem[],
  canOpen = false,
) {
  vi.mocked(fetchEditRequests).mockResolvedValue(items)
  setActivePinia(createPinia())
  const Empty = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Empty },
      { path: '/receive', name: 'accounts-cash-receipts', component: Empty },
      { path: '/payment', name: 'accounts-cash-payments', component: Empty },
      { path: '/transfer', name: 'accounts-cash-transfers', component: Empty },
    ],
  })
  wrapper = mount(EditRequestsPanel, {
    props: { stage, canOpenEntries: canOpen },
    global: { plugins: [router], stubs: { ReturnReasonDialog: true } },
  })
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

describe('EditRequestsPanel', () => {
  it('lets the super admin allow a request, showing why it was asked', async () => {
    vi.mocked(decideEditRequest).mockResolvedValue(request({ status: 'granted' }))
    await mountPanel('requests', [request()])

    expect(fetchEditRequests).toHaveBeenCalledWith('requests')
    const card = wrapper.get('[data-edit-request="7"]')
    expect(card.text()).toContain('CR-2026-0050')
    expect(card.get('[data-reason]').text()).toContain('“The amount is 50,000” — Rina, 06-12-2026')
    await card.get('[data-grant]').trigger('click')
    await flushPromises()
    expect(decideEditRequest).toHaveBeenCalledWith(7, 'grant')
    expect(fetchEditRequests).toHaveBeenCalledTimes(2)
  })

  it('shows what an edit changes, and approves it', async () => {
    vi.mocked(decideEditRequest).mockResolvedValue(request({ status: 'approved' }))
    await mountPanel('approval', [
      request({
        status: 'submitted',
        status_label: 'Edit waiting approval',
        submitted_by: 'Rina',
        changes: [{ field: 'Amount', from: '500,000.00', to: '50,000.00' }],
        can: { grant: false, decline: true, approve: true, send_back: true, edit: false },
      }),
    ])

    const change = wrapper.get('[data-change="Amount"]')
    expect(change.text()).toContain('500,000.00')
    expect(change.text()).toContain('50,000.00')
    expect(wrapper.find('[data-grant]').exists()).toBe(false)
    await wrapper.get('[data-approve-edit]').trigger('click')
    await flushPromises()
    expect(decideEditRequest).toHaveBeenCalledWith(7, 'approve')
  })

  it('approves a cancel request: no allowing, no draft', async () => {
    vi.mocked(decideEditRequest).mockResolvedValue(request({ status: 'approved' }))
    await mountPanel('requests', [
      request({
        kind: 'cancel',
        status_label: 'Cancel requested',
        reason: 'Entered by mistake',
        can: { grant: false, decline: true, approve: true, send_back: false, edit: false },
      }),
    ])

    expect(wrapper.find('[data-cancel-request]').exists()).toBe(true)
    expect(wrapper.find('[data-grant]').exists()).toBe(false)
    const button = wrapper.get('[data-approve-cancel]')
    expect(button.text()).toBe('Approve cancel')
    await button.trigger('click')
    await flushPromises()
    expect(decideEditRequest).toHaveBeenCalledWith(7, 'approve')
  })

  it('declines or sends back with a reason', async () => {
    vi.mocked(decideEditRequest).mockResolvedValue(request())
    await mountPanel('approval', [
      request({
        status: 'submitted',
        can: { grant: false, decline: true, approve: true, send_back: true, edit: false },
      }),
    ])

    await wrapper.get('[data-send-back]').trigger('click')
    const dialog = wrapper.getComponent(ReturnReasonDialog)
    expect(dialog.props('title')).toBe('Send back edit of CR-2026-0050')
    dialog.vm.$emit('confirm', 'Check the date')
    await flushPromises()
    expect(decideEditRequest).toHaveBeenCalledWith(7, 'return', 'Check the date')

    await wrapper.get('[data-decline]').trigger('click')
    expect(wrapper.getComponent(ReturnReasonDialog).props('title')).toBe(
      'Decline edit of CR-2026-0050',
    )
  })

  it('sends the accounts team to the entry once the edit is allowed', async () => {
    await mountPanel(
      'requests',
      [
        request({
          status: 'granted',
          status_label: 'Edit allowed',
          granted_by: 'Boss',
          can: { grant: false, decline: false, approve: false, send_back: false, edit: true },
        }),
      ],
      true,
    )

    expect(wrapper.get('[data-granted]').text()).toContain('Allowed by Boss')
    expect(wrapper.get('[data-open-edit]').attributes('href')).toBe('/receive?q=CR-2026-0050')
    expect(wrapper.find('[data-grant]').exists()).toBe(false)
  })

  it('says when there is nothing', async () => {
    await mountPanel('approval', [])
    expect(wrapper.get('[data-empty]').text()).toBe('No edited entries are waiting for approval.')
  })
})
