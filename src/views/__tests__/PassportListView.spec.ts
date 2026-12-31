import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import PassportListView from '../PassportListView.vue'
import SearchSelect from '@/components/SearchSelect.vue'
import { bulkReturnPassports, listPassports } from '@/api/passports'
import { searchReferences } from '@/api/references'
import { fetchAgentTabCounts } from '@/api/agents'
import { bulkMedicalSlip } from '@/api/medical'
import { useAuthStore } from '@/stores/auth'
import { useToast } from '@/composables/useToast'
import { makePassport, makeUser, notStartedPassport } from '@/test/helpers'
import { WORKFLOW_CONFIG } from '@/test/workflowFixtures'
import type { PassportEntry, PassportFilters } from '@/types/passport'
import type { Role } from '@/types/auth'

vi.mock('@/api/passports', () => ({
  listPassports: vi.fn(),
  returnPassport: vi.fn(),
  bulkReturnPassports: vi.fn(),
}))
vi.mock('@/api/agents', () => ({
  bulkRequestAgentUndo: vi.fn(async () => ({ updated: [], skipped: [] })),
  assignAgent: vi.fn(),
  bulkAssignAgent: vi.fn(),
  searchAgents: vi.fn(async () => []),
  fetchAgentTabCounts: vi.fn(async () => ({
    none: 4,
    approved: 3,
    agents: [
      {
        id: 5,
        code: 'AG-005',
        name: 'Karim Overseas',
        rl_number: 'RL-1',
        is_active: true,
        count: 0,
      },
      { id: 6, code: 'AG-006', name: 'Uttara Link', rl_number: 'RL-2', is_active: true, count: 3 },
    ],
  })),
}))
vi.mock('@/api/references', () => ({ searchReferences: vi.fn(async () => []) }))
vi.mock('@/api/medical', () => ({
  updateMedicalSlip: vi.fn(),
  bulkMedicalSlip: vi.fn(),
  fetchSlipFinalGroups: vi.fn(async () => []),
}))
vi.mock('@/api/medicalCenters', () => ({
  searchMedicalCenters: vi.fn(async () => []),
  createMedicalCenter: vi.fn(),
}))
vi.mock('@/api/workflow', () => ({
  fetchWorkflowConfig: vi.fn(async () => WORKFLOW_CONFIG),
  fetchWorkflowSummary: vi.fn(async () => ({
    steps: [],
    step1: { total_all: 4, total_active: 3, incomplete: 0 },
    step2: { not_started: 2, pending: 1, fit: 0, expiring_soon: 0, expired: 0, unfit: 1 },
    step3: { enabled: false, ready: 0 },
  })),
}))

const page = (data: PassportEntry[]) => ({
  data,
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 15,
    total: data.length,
    from: 1,
    to: data.length,
  },
})

const ENTERED = makePassport({
  id: 50,
  passport_name: 'KARIM UDDIN',
  passport_number: 'NW5000001',
  ...notStartedPassport(),
  can: { update: true, record_medical: true, return: true, undo_return: false },
})

let wrapper: VueWrapper
let router: Router

async function mountList(path = '/passports', role: Role = 'admin') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role })
  const Empty = { template: '<div />' }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/passports', name: 'passports', component: PassportListView },
      { path: '/passports/new', name: 'passport-new', component: Empty },
      { path: '/agent-groups', name: 'agent-groups', component: Empty },
      { path: '/passports/:id', name: 'passport-detail', component: Empty },
      { path: '/passports/:id/edit', name: 'passport-edit', component: Empty },
      { path: '/all-passports', name: 'all-passports', component: Empty },
      { path: '/medical', name: 'medical', component: Empty },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [pinia, router] } })
  await flushPromises()
}

/** Filters of the latest list request. */
const lastFilters = (): PassportFilters => {
  const calls = vi.mocked(listPassports).mock.calls
  return calls[calls.length - 1]![0]
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listPassports).mockResolvedValue(page([ENTERED]))
})
afterEach(() => wrapper.unmount())

describe('Passport List ("Passport entered" only)', () => {
  it('asks only for passports at the "Passport entered" stage', async () => {
    await mountList()

    expect(lastFilters()).toEqual(expect.objectContaining({ stage: 'passport', page: 1 }))
  })

  describe('filters', () => {
    it('has the search, reference and company lookups and the received date range; no reference type, country or stage filters', async () => {
      await mountList()

      const labels = wrapper
        .get('[role="search"]')
        .findAll('label')
        .map((l) => l.text().trim())
      expect(labels).toEqual([
        'Search',
        'Filter by reference',
        'Filter by company',
        'Received from',
        'Received to',
      ])
      const search = wrapper.get('[role="search"]')
      expect(search.find('select').exists()).toBe(false)
      expect(search.findAll('input[type="date"]')).toHaveLength(2)
      expect(wrapper.text()).not.toMatch(/Reference type|Company country|All stages/)
    })

    describe('Filter by reference', () => {
      const SEA = { id: 8, type: 'agency', type_label: 'Agency', name: 'Sea Star' } as const
      const referenceFilter = () =>
        wrapper
          .findAllComponents(SearchSelect)
          .find((c) => (c.props() as Record<string, unknown>).label === 'Filter by reference')!

      it('is a searchable dropdown with "All references" (no reference text search)', async () => {
        await mountList()

        expect(wrapper.find('input[data-search-box="reference"]').exists()).toBe(false)
        expect(wrapper.text()).not.toContain('Search reference')
        expect(referenceFilter().props()).toMatchObject({
          placeholder: 'Search reference…',
          noneLabel: 'All references',
          clearable: true,
        })
      })

      it('sends ?reference_id= with the general search; clearing removes it', async () => {
        await mountList('/passports?q=karim&page=2')

        referenceFilter().vm.$emit('update:modelValue', SEA)
        await flushPromises()
        expect(router.currentRoute.value.query).toEqual({ q: 'karim', reference_id: '8' })
        expect(lastFilters()).toEqual(
          expect.objectContaining({ q: 'karim', reference_id: 8, stage: 'passport', page: 1 }),
        )

        referenceFilter().vm.$emit('update:modelValue', null)
        await flushPromises()
        expect(router.currentRoute.value.query).toEqual({ q: 'karim' })
      })

      it('reads ?reference_id= from the URL and drops the old ?reference= text search', async () => {
        await mountList('/passports?reference_id=8&reference=green')
        await flushPromises()

        expect(router.currentRoute.value.query).toEqual({ reference_id: '8' })
        expect(lastFilters()).toEqual(expect.objectContaining({ reference_id: 8 }))
      })

      it('lists the references of the chosen company only', async () => {
        await mountList('/passports?company_id=3')

        await (referenceFilter().props() as { fetch: (q: string) => Promise<unknown> }).fetch('se')
        expect(searchReferences).toHaveBeenCalledWith({ q: 'se', company_id: 3 })
      })
    })

    it('drops the old filter and stage parameters from the URL, keeping the current ones', async () => {
      await mountList(
        '/passports?stage=bmet&reference_type=agency&company=desert&company_id=3&company_country_code=MY&received_from=2026-01-01&q=karim',
      )
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({
        q: 'karim',
        company_id: '3',
        received_from: '2026-01-01',
      })
      expect(lastFilters()).toEqual(
        expect.objectContaining({ stage: 'passport', q: 'karim', company_id: 3 }),
      )
      expect(lastFilters()).not.toHaveProperty('company')
    })

    it('mentions the reference, company and received date searches when nothing matches', async () => {
      vi.mocked(listPassports).mockResolvedValue(page([]))
      await mountList('/passports?company_id=99')

      const empty = wrapper.get('[data-empty]').text()
      expect(empty).toContain('No passports match these searches.')
      expect(empty).toContain('reference, company and received date searches')
    })
  })

  describe('columns', () => {
    it('shows No. first, then the passport name with its number below in one cell, and no Medical column', async () => {
      await mountList()

      const headers = wrapper.findAll('thead th').map((th) => th.text().trim())
      expect(headers).toEqual([
        'No.',
        'Passport',
        'Reference',
        'Company',
        'Received',
        'Recruitment Agent',
        'Entered by',
        'Actions',
      ])
      expect(headers).not.toContain('Medical')
      expect(headers).not.toContain('Stage')
      expect(wrapper.find('[data-stage-badge]').exists()).toBe(false)
      const row = wrapper.get('tr[data-row]')
      const passport = row.get('[data-cell="passport_name"]')
      expect(passport.get('a').text()).toBe('KARIM UDDIN')
      // The number on its own line under the name (no separate column).
      expect(passport.get('span.block').text()).toBe('NW5000001')
      expect(row.find('[data-cell="passport_number"]').exists()).toBe(false)
      expect(row.find('[data-status]').exists()).toBe(false) // no medical status badge
      // No scan UI in the list (only has_scan exists on list items).
      expect(wrapper.find('[data-scan-card], img, object').exists()).toBe(false)
      expect(wrapper.text()).not.toMatch(/scan/i)
    })

    it('has Edit / Return to owner in the ⋯ menu (no Delete, no single Add medical slip)', async () => {
      await mountList('/passports', 'data_entry')

      const row = wrapper.get('tr[data-row]')
      expect(row.find('[data-slip-action]').exists()).toBe(false)
      expect(row.text()).not.toContain('Return to owner')
      await row.get('[data-row-menu]').trigger('click')
      await flushPromises()
      const menu = [
        ...document.body.querySelectorAll('[data-row-menu-items] [role="menuitem"]'),
      ].map((el) => el.textContent?.trim())
      expect(menu).toEqual(['Edit', 'Return to owner'])
      expect(row.text()).not.toContain('Delete')
    })
  })

  it('keeps the Add passport button and has no top step bar', async () => {
    await mountList()

    expect(wrapper.find('a[href="/passports/new"]').text()).toContain('Add passport')
    expect(wrapper.find('nav[aria-label="Workflow steps"]').exists()).toBe(false)
  })

  describe('Recruitment Agent', () => {
    const withAgent = (status: 'none' | 'pending' | 'returned' | 'approved') =>
      makePassport({
        ...ENTERED,
        agent_status: status,
        recruitment_agent:
          status === 'approved'
            ? {
                id: 5,
                code: 'AG-005',
                name: 'Karim Overseas',
                rl_number: 'RL-1',
                assigned_date: '2026-04-01',
              }
            : null,
        agent_pending:
          status === 'pending'
            ? {
                id: 8,
                agent: { id: 5, code: 'AG-005', name: 'Karim Overseas', rl_number: 'RL-1' },
                assigned_date: '2026-04-01',
                remark: null,
              }
            : null,
        can: { ...ENTERED.can, assign_agent: true },
      })

    it('has no single Assign agent: only "Assign agent to many passports"', async () => {
      vi.mocked(listPassports).mockResolvedValue(
        page([withAgent('none'), { ...withAgent('returned'), id: 52 }]),
      )
      await mountList('/passports', 'data_entry')

      expect(wrapper.find('[data-slip-action="50"]').exists()).toBe(false)
      expect(wrapper.find('[data-agent-action]').exists()).toBe(false)
      expect(wrapper.find('[data-bulk-agent]').exists()).toBe(true)
    })

    it('shows the waiting agent and no action while it waits for approval', async () => {
      vi.mocked(listPassports).mockResolvedValue(page([withAgent('pending')]))
      await mountList('/passports', 'data_entry')

      expect(wrapper.find('[data-slip-action="50"]').exists()).toBe(false)
      expect(wrapper.find('[data-agent-action="50"]').exists()).toBe(false)
      expect(wrapper.get('[data-agent-cell]').text()).toContain('Waiting for approval')
    })

    it('adds the medical slip of ticked passports: one final medical group (user, 2026-12-27)', async () => {
      vi.mocked(listPassports).mockResolvedValue(page([withAgent('approved')]))
      vi.mocked(bulkMedicalSlip).mockResolvedValue({
        group: { id: 9, name: 'Karim_Overseas_Final_1' },
        count: 1,
      })
      await mountList('/passports?tab=approved&agent=5', 'data_entry')

      expect(wrapper.find('[data-slip-action]').exists()).toBe(false)
      expect(wrapper.find('[data-bulk-slip]').exists()).toBe(false)
      await wrapper.get('tr[data-row] input[type="checkbox"]').setValue(true)
      await wrapper.get('[data-bulk-undo] [data-bulk-slip]').trigger('click')
      await flushPromises()
      // The row shows the ticked passport; "date for all" fills it.
      expect(wrapper.get('[data-slip-row="50"]').text()).toContain(
        withAgent('approved').passport_number,
      )
      await wrapper.get('[data-bulk-slip-date]').setValue('2026-04-20')
      await wrapper.get('[data-bulk-slip-date]').trigger('change')
      expect(
        (wrapper.get('[data-slip-row="50"] [data-slip-row-date]').element as HTMLInputElement)
          .value,
      ).toBe('2026-04-20')
      await wrapper
        .get('[data-bulk-slip-date]')
        .element.closest('form')!
        .dispatchEvent(new Event('submit'))
      await flushPromises()
      expect(bulkMedicalSlip).toHaveBeenCalledWith(
        [{ passport_id: 50, medical_slip_date: '2026-04-20' }],
        null,
      )
      expect(useToast().toasts.value.map((t) => t.message)).toContain(
        '1 medical slip(s) saved. Final group Karim_Overseas_Final_1 made.',
      )

      expect(wrapper.find('[data-agent-action="50"]').exists()).toBe(false)
      // The agent is the tab: no agent column there.
      expect(wrapper.find('[data-agent-cell]').exists()).toBe(false)
    })

    it('hides the bulk assign button from the operations head', async () => {
      await mountList('/passports', 'operation_head')

      expect(wrapper.find('[data-bulk-agent]').exists()).toBe(false)
    })
  })

  describe('tabs: Waiting for Agent / Ready for Medical', () => {
    it('opens on Waiting for Agent with both counts, listing passports without an approved agent', async () => {
      await mountList('/passports', 'data_entry')

      expect(fetchAgentTabCounts).toHaveBeenCalledWith('passport')
      expect(wrapper.get('[data-tab="none"]').attributes('aria-selected')).toBe('true')
      expect(wrapper.get('[data-tab="none"] [data-tab-count]').text()).toBe('(4)')
      expect(wrapper.get('[data-tab="approved"] [data-tab-count]').text()).toBe('(3)')
      expect(lastFilters()).toEqual(
        expect.objectContaining({ stage: 'passport', recruitment_agent_id: 'none' }),
      )
      expect(wrapper.find('[data-agent-picker]').exists()).toBe(false)
    })

    it('Ready for Medical: the agent cards, all approved passports first, then one agent', async () => {
      await mountList('/passports', 'data_entry')
      await wrapper.get('[data-tab="approved"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ tab: 'approved' })
      expect(lastFilters()).toEqual(
        expect.objectContaining({ stage: 'passport', agent_status: 'approved' }),
      )
      const bar = wrapper.get('[data-agent-filter]')
      // One toolbar with an agent dropdown; agents with passports here come first.
      expect(bar.get('[data-agent-showing]').text()).toContain('All agents')
      // No "No agent" button on this tab.
      expect(bar.find('[data-agent="none"]').exists()).toBe(false)
      // Bulk assigning is for the Waiting for Agent tab.
      expect(wrapper.find('[data-bulk-agent]').exists()).toBe(false)

      const input = bar.get('[data-agent-search] input')
      await input.trigger('focus')
      await input.trigger('click')
      await flushPromises()
      const options = bar.findAll('[role="option"]')
      expect(options[1]!.text()).toContain('Uttara Link')
      await options[1]!.trigger('mousedown')
      await options[1]!.trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({ tab: 'approved', agent: '6' })
      expect(lastFilters()).toEqual(expect.objectContaining({ recruitment_agent_id: 6 }))
    })

    it('keeps the tab and agent when the searches are cleared', async () => {
      await mountList('/passports?tab=approved&agent=6&q=karim', 'data_entry')
      await wrapper
        .findAll('button')
        .find((b) => b.text() === 'Clear searches')!
        .trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ tab: 'approved', agent: '6' })
    })
  })
})

describe('PassportListView: return many to their owners', () => {
  const SECOND = makePassport({
    id: 51,
    passport_name: 'RAHIM MIA',
    passport_number: 'NW5000002',
    ...notStartedPassport(),
    can: { update: true, record_medical: true, return: true, undo_return: false },
  })

  it('lets the operations head tick passports and return them together', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([ENTERED, SECOND]) as never)
    vi.mocked(bulkReturnPassports).mockResolvedValue({ updated: [], skipped: [] })
    await mountList('/passports', 'operation_head')

    expect(wrapper.find('[data-bulk-return]').exists()).toBe(false)
    await wrapper.get('[data-select-all]').setValue(true)
    expect(wrapper.get('[data-bulk-return]').text()).toContain('2 ticked')

    await wrapper.get('[data-bulk-return] [data-selection-run]').trigger('click')
    await flushPromises()
    const dialog = wrapper.get('[data-return-passports]').text()
    expect(dialog).toContain('NW5000001')
    expect(dialog).toContain('NW5000002')
  })

  it('shows no tick boxes to data entry', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([ENTERED]) as never)
    await mountList('/passports', 'data_entry')

    expect(wrapper.find('[data-select-all]').exists()).toBe(false)
    expect(wrapper.find('[data-bulk-hint]').exists()).toBe(false)
  })
})

describe('PassportListView: undo the approved agent (Ready for Medical)', () => {
  const APPROVED = makePassport({
    ...ENTERED,
    agent_status: 'approved',
    recruitment_agent: {
      id: 6,
      code: 'AG-006',
      name: 'Uttara Link',
      rl_number: 'RL-2',
      assigned_date: '2026-11-20',
    },
    agent_undo: null,
  })

  it('has no single Undo agent button: one passport is ticked and sent the same way', async () => {
    const { bulkRequestAgentUndo } = await import('@/api/agents')
    vi.mocked(listPassports).mockResolvedValue(page([APPROVED]) as never)
    vi.mocked(bulkRequestAgentUndo).mockResolvedValue({
      updated: [{ id: 50 }],
      skipped: [],
    } as never)
    await mountList('/passports?tab=approved', 'data_entry')

    expect(wrapper.find('[data-agent-undo="50"]').exists()).toBe(false)
    await wrapper.get('tr[data-row] input[type="checkbox"]').setValue(true)
    await wrapper.get('[data-bulk-undo] [data-selection-run]').trigger('click')
    await flushPromises()
    const textarea = wrapper.get<HTMLTextAreaElement>('[data-field="reason"] textarea')
    await textarea.setValue('Wrong agent picked')
    await textarea.element.closest('form')!.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(bulkRequestAgentUndo).toHaveBeenCalledWith([50], 'Wrong agent picked')
    expect(wrapper.find('[data-bulk-undo]').exists()).toBe(false)
  })

  it('shows "Undo requested" and holds the medical slip while it waits', async () => {
    vi.mocked(listPassports).mockResolvedValue(
      page([
        { ...APPROVED, agent_undo: { id: 9, requested_at: '2026-11-30', reason: 'Wrong' } },
      ]) as never,
    )
    await mountList('/passports?tab=approved', 'data_entry')

    expect(wrapper.find('[data-agent-undo-pending="50"]').exists()).toBe(true)
    expect(wrapper.find('tr[data-row] input[type="checkbox"]').exists()).toBe(false)
    expect(wrapper.find('[data-slip-action="50"]').exists()).toBe(false)
  })

  it('data entry ticks many and sends them with one reason; skipped ones stay ticked', async () => {
    const { bulkRequestAgentUndo } = await import('@/api/agents')
    const SECOND = makePassport({ ...APPROVED, id: 51, passport_number: 'NW5000002' })
    vi.mocked(listPassports).mockResolvedValue(page([APPROVED, SECOND]) as never)
    vi.mocked(bulkRequestAgentUndo).mockResolvedValue({
      updated: [{ id: 50 }],
      skipped: [
        { id: 51, passport_number: 'NW5000002', reason: 'The medical slip is already issued' },
      ],
    } as never)
    await mountList('/passports?tab=approved', 'data_entry')

    expect(wrapper.find('[data-bulk-undo-hint]').exists()).toBe(true)
    await wrapper.get('[data-select-all]').setValue(true)
    expect(wrapper.get('[data-bulk-undo]').text()).toContain('2 ticked')

    await wrapper.get('[data-bulk-undo] [data-selection-run]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-undo-many]').text()).toContain('2 passport(s)')
    const textarea = wrapper.get<HTMLTextAreaElement>('[data-field="reason"] textarea')
    await textarea.setValue('Wrong agent for this batch')
    await textarea.element.closest('form')!.dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(bulkRequestAgentUndo).toHaveBeenCalledWith([50, 51], 'Wrong agent for this batch')
    expect(wrapper.get('[data-bulk-undo]').text()).toContain('1 ticked')
  })

  it('has no undo tick boxes on Waiting for Agent', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([APPROVED]) as never)
    await mountList('/passports', 'data_entry')

    expect(wrapper.find('[data-bulk-undo-hint]').exists()).toBe(false)
    expect(wrapper.find('[data-select-all]').exists()).toBe(false)
  })

  it('is not offered to the operations head', async () => {
    vi.mocked(listPassports).mockResolvedValue(page([APPROVED]) as never)
    await mountList('/passports?tab=approved', 'operation_head')
    expect(wrapper.find('[data-bulk-undo-hint]').exists()).toBe(false)
  })
})

describe('PassportListView: Search filter on the right of the tabs', () => {
  it('shows the searches on demand, next to Waiting for Agent', async () => {
    await mountList('/passports', 'data_entry')

    const tabRow = wrapper.get('[role="tablist"]').element.parentElement!
    expect(tabRow.querySelector('[data-filters-toggle]')?.textContent).toContain('Search filter')
    const panel = wrapper.get('[data-filters]')
    expect(panel.attributes('style')).toContain('display: none')

    await wrapper.get('[data-filters-toggle]').trigger('click')
    expect(panel.attributes('style') ?? '').not.toContain('display: none')
    for (const label of [
      'Search',
      'Filter by reference',
      'Filter by company',
      'Received from',
      'Received to',
    ])
      expect(panel.text()).toContain(label)
  })

  it('is open, with the count, when the page opens with searches', async () => {
    await mountList('/passports?q=karim&received_from=2026-11-01', 'data_entry')

    expect(wrapper.get('[data-filters]').attributes('style') ?? '').not.toContain('display: none')
    expect(wrapper.get('[data-filters-count]').text()).toBe('2')
  })
})
