import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import PartySettlementCard from '../PartySettlementCard.vue'
import {
  createClearance,
  createPaymentMove,
  deletePaymentMove,
  fetchPartySettlement,
} from '@/api/accounts'
import { makeSettlementPassport, sixPassports } from '@/test/settlement'
import type { ClearanceSummary, PartySettlement, PaymentMove } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({
  fetchPartySettlement: vi.fn(),
  createPaymentMove: vi.fn(),
  deletePaymentMove: vi.fn(),
  createClearance: vi.fn(),
  deleteClearance: vi.fn(),
}))

function settlement(overrides: Partial<PartySettlement> = {}): PartySettlement {
  return {
    passports: sixPassports(),
    moves: [],
    clearances: [],
    clear_from: 'visa',
    can: { prepare: true },
    ...overrides,
  }
}

function move(overrides: Partial<PaymentMove> = {}): PaymentMove {
  return {
    id: 7,
    move_no: 'PM-2026-0001',
    date: '2026-12-10',
    amount: 1000,
    note: null,
    status: 'pending',
    status_label: 'Waiting for approval',
    return_reason: null,
    cancel_reason: null,
    clearance: null,
    prepared_by: 'Rahim',
    approved_by: null,
    lines: [
      { passport_entry_id: 3, entry_no: 3, passport_name: 'Worker 3', amount: -1000 },
      { passport_entry_id: 1, entry_no: 1, passport_name: 'Worker 1', amount: 1000 },
    ],
    can: { delete: true },
    ...overrides,
  }
}

const clearance: ClearanceSummary = {
  id: 4,
  clearance_no: 'CL-2026-0001',
  date: '2026-12-10',
  amount: 100000,
  status: 'pending',
  status_label: 'Waiting for approval',
  return_reason: null,
  prepared_by: 'Rahim',
  approved_by: null,
  approved_at: null,
  passports: [],
}

let wrapper: VueWrapper

async function mountCard() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/c/:id', name: 'settlement-clearance', component: { template: '<div />' } },
      { path: '/m/:id', name: 'settlement-move', component: { template: '<div />' } },
    ],
  })
  wrapper = mount(PartySettlementCard, {
    props: { partyId: 5 },
    global: { plugins: [router] },
    attachTo: document.body,
  })
  await flushPromises()
}

const body = () => document.body
const $ = <T extends Element = HTMLElement>(selector: string) => body().querySelector<T>(selector)
/** Inside the clearance dialog, or the move dialog (both are on the page). */
const inClear = <T extends Element = HTMLElement>(selector: string) =>
  $('[data-clearable]')!.closest('dialog')!.querySelector<T>(selector)
const inMove = <T extends Element = HTMLElement>(selector: string) =>
  $('[data-side="into"]')!.closest('dialog')!.querySelector<T>(selector)
function tick(box: HTMLInputElement | null, on = true) {
  box!.checked = on
  box!.dispatchEvent(new Event('change'))
}

beforeEach(() => {
  vi.mocked(fetchPartySettlement).mockResolvedValue(settlement())
  vi.mocked(createClearance).mockResolvedValue(clearance)
  vi.mocked(createPaymentMove).mockResolvedValue(move())
  vi.mocked(deletePaymentMove).mockResolvedValue(undefined)
})

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('PartySettlementCard', () => {
  it("lists the party's passports with what is left", async () => {
    await mountCard()

    expect(fetchPartySettlement).toHaveBeenCalledWith(5)
    expect(wrapper.get('[data-counts]').text()).toContain('0 ready to clear · 2 owe money')
    const row = wrapper.get('[data-passport="1"]')
    expect(row.text()).toContain('Flight done')
    expect(row.text()).toContain('Owes ৳ 16,666.67')
    expect(row.get('[data-state]').text()).toBe('Owes: move or receive')
    expect(wrapper.get('[data-passport="3"] [data-state]').text()).toBe('In process')
  })

  it('shows a cleared passport with a link to its letter', async () => {
    vi.mocked(fetchPartySettlement).mockResolvedValue(
      settlement({
        passports: [
          makeSettlementPassport({
            balance: 0,
            paid: 50000,
            is_done: true,
            clear_state: 'blocked',
            cleared: { id: 4, clearance_no: 'CL-2026-0001' },
          }),
        ],
      }),
    )
    await mountCard()

    const link = wrapper.get('[data-passport="1"] a[data-state]')
    expect(link.text()).toBe('Cleared · CL-2026-0001')
    expect(link.attributes('href')).toBe('/c/4')
  })

  it('hides the buttons for those who cannot prepare, and the card when there is nothing', async () => {
    vi.mocked(fetchPartySettlement).mockResolvedValue(settlement({ can: { prepare: false } }))
    await mountCard()
    expect(wrapper.find('[data-open-clear]').exists()).toBe(false)
    wrapper.unmount()

    vi.mocked(fetchPartySettlement).mockResolvedValue(settlement({ passports: [] }))
    await mountCard()
    expect(wrapper.find('[data-settlement]').exists()).toBe(false)
  })

  it('clears the two Visa done passports, paid off from the other four', async () => {
    await mountCard()
    await wrapper.get('[data-open-clear]').trigger('click')
    await flushPromises()

    // Only the two Visa done passports can be ticked; the other four are listed as not ready.
    expect(body().querySelectorAll('[data-clearable] li[data-passport]')).toHaveLength(2)
    expect(body().textContent).toContain('Show 4 not ready')

    tick($('[data-clearable] [data-passport="1"] input'))
    tick($('[data-clearable] [data-passport="2"] input'))
    await flushPromises()

    expect($('[data-pay-off] legend')!.textContent).toContain('৳ 33,333.34 still owed')
    expect(body().querySelectorAll('[data-giver]')).toHaveLength(4)
    expect($('[data-giver="3"] [data-take]')!.textContent).toContain('− ৳ 8,333.33')
    expect($('[data-summary]')!.textContent).toContain('2 passports · ৳ 1,00,000.00')

    inClear<HTMLButtonElement>('[data-submit]')!.click()
    await flushPromises()

    const [partyId, payload] = vi.mocked(createClearance).mock.calls[0]!
    expect(partyId).toBe(5)
    expect(payload.passport_ids).toEqual([1, 2])
    const moved = payload.moves.reduce((sum, l) => sum + l.amount, 0)
    expect(Math.abs(moved)).toBeLessThan(0.005)
    expect(payload.moves.filter((l) => l.amount < 0).map((l) => l.passport_entry_id)).toEqual([
      3, 4, 5, 6,
    ])
    expect(fetchPartySettlement).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('refuses a clearance the other passports cannot pay off', async () => {
    await mountCard()
    await wrapper.get('[data-open-clear]').trigger('click')
    await flushPromises()
    tick($('[data-clearable] [data-passport="1"] input'))
    await flushPromises()
    // #2 is Visa done: offered, but its money is not taken unless ticked.
    expect($<HTMLInputElement>('[data-giver="2"] input')!.checked).toBe(false)
    expect($<HTMLInputElement>('[data-giver="3"] input')!.checked).toBe(true)
    for (const id of [3, 4, 5, 6]) tick($(`[data-giver="${id}"] input`), false)
    await flushPromises()

    expect($('[data-pay-off]')!.textContent).toContain('৳ 16,666.67 more is needed')
    inClear<HTMLButtonElement>('[data-submit]')!.click()
    await flushPromises()
    expect(createClearance).not.toHaveBeenCalled()
    expect(inClear('[data-error]')!.textContent).toContain('Receive the rest first.')
  })

  it('moves money between passports, shared equally', async () => {
    await mountCard()
    await wrapper.get('[data-open-move]').trigger('click')
    await flushPromises()

    tick($('[data-side="into"] [data-passport="1"] input'))
    tick($('[data-side="from"] [data-passport="3"] input'))
    tick($('[data-side="from"] [data-passport="4"] input'))
    await flushPromises()
    $<HTMLButtonElement>('[data-share]')!.click()
    await flushPromises()
    expect($('[data-total="from"]')!.textContent).toContain('৳ 16,666.67')

    inMove<HTMLButtonElement>('[data-submit]')!.click()
    await flushPromises()
    expect(createPaymentMove).toHaveBeenCalledWith(5, {
      date: expect.any(String),
      note: null,
      lines: [
        { passport_entry_id: 1, amount: 16666.67 },
        { passport_entry_id: 3, amount: -8333.33 },
        { passport_entry_id: 4, amount: -8333.34 },
      ],
    })
  })

  it('will not save a move that does not balance', async () => {
    await mountCard()
    await wrapper.get('[data-open-move]').trigger('click')
    await flushPromises()
    tick($('[data-side="into"] [data-passport="1"] input'))
    tick($('[data-side="from"] [data-passport="3"] input'))
    await flushPromises()
    const amount = $<HTMLInputElement>('[aria-label="Amount from #3"]')!
    amount.value = '500'
    amount.dispatchEvent(new Event('input'))
    inMove<HTMLButtonElement>('[data-submit]')!.click()
    await flushPromises()

    expect(createPaymentMove).not.toHaveBeenCalled()
    expect(inMove('[data-error]')!.textContent).toContain('must equal taking out')
  })

  it('lists standalone moves and deletes a pending one', async () => {
    vi.mocked(fetchPartySettlement).mockResolvedValue(
      settlement({
        moves: [move(), move({ id: 8, clearance: { id: 4, clearance_no: 'CL-2026-0001' } })],
        clearances: [clearance],
      }),
    )
    await mountCard()

    expect(wrapper.findAll('[data-move]')).toHaveLength(1)
    expect(wrapper.get('[data-move="7"]').text()).toContain('#3 → #1')
    expect(wrapper.get('[data-clearance="4"]').text()).toContain('CL-2026-0001')

    await wrapper.get('[data-delete-move]').trigger('click')
    await flushPromises()
    const confirm = [...body().querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Delete' && !b.hasAttribute('data-delete-move'),
    )
    confirm!.click()
    await flushPromises()
    expect(deletePaymentMove).toHaveBeenCalledWith(7)
  })
})
