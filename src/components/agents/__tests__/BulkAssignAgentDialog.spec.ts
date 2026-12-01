import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import BulkAssignAgentDialog from '../BulkAssignAgentDialog.vue'
import { bulkAssignAgent } from '@/api/agents'
import { listPassports } from '@/api/passports'
import { makePassport } from '@/test/helpers'
import type { Paginated } from '@/types/auth'
import type { PassportEntry } from '@/types/passport'

vi.mock('@/api/agents', () => ({
  bulkAssignAgent: vi.fn(async () => ({ updated: [], skipped: [] })),
  searchAgents: vi.fn(async () => []),
}))
vi.mock('@/api/passports', () => ({ listPassports: vi.fn() }))
const SHAMIM = { id: 4, type: 'person', type_label: 'Person', name: 'Shamim Ahmed' } as const
const KARIM = { id: 9, type: 'person', type_label: 'Person', name: 'Karim Mia' } as const
/** Passport id → its reference (null: none). */
const page = (rows: [number, typeof SHAMIM | typeof KARIM | null][]): Paginated<PassportEntry> => ({
  data: rows.map(([id, reference]) =>
    makePassport({ id, passport_number: `P${id}`, reference: reference as never }),
  ),
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 100,
    total: rows.length,
    from: 1,
    to: rows.length,
  },
})

let wrapper: VueWrapper
afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

const text = () => document.body.textContent ?? ''
const referenceTick = (key: string) =>
  document.body.querySelector<HTMLInputElement>(
    `[data-bulk-reference="${key}"] [data-bulk-reference-tick]`,
  )!
async function click(el: HTMLInputElement) {
  el.click()
  await flushPromises()
}
async function openDialog() {
  wrapper = mount(BulkAssignAgentDialog, { props: { open: false }, attachTo: document.body })
  await wrapper.setProps({ open: true })
  await flushPromises()
}

describe('BulkAssignAgentDialog: by reference', () => {
  it('lists every passport without an agent, grouped by reference (A to Z, none last)', async () => {
    vi.mocked(listPassports).mockResolvedValue(
      page([
        [1, SHAMIM],
        [2, null],
        [3, KARIM],
        [4, SHAMIM],
      ]),
    )
    await openDialog()

    expect(listPassports).toHaveBeenCalledWith(
      expect.objectContaining({ agent_status: 'none', per_page: 300 }),
    )
    const groups = [...document.body.querySelectorAll('[data-bulk-reference]')].map((g) =>
      g.getAttribute('data-bulk-reference'),
    )
    expect(groups).toEqual(['9', '4', 'none'])
    expect(text()).toContain('0 ticked')
    // No remark, and no help text under the search.
    expect(text()).not.toContain('Remark')
    expect(text()).not.toContain('ticks are kept')
  })

  it('ticks several references together, and shows which are covered', async () => {
    vi.mocked(listPassports).mockResolvedValue(
      page([
        [1, SHAMIM],
        [2, SHAMIM],
        [3, KARIM],
        [4, KARIM],
        [5, KARIM],
      ]),
    )
    await openDialog()

    await click(referenceTick('4'))
    expect(text()).toContain('2 ticked')
    await click(referenceTick('9'))
    expect(text()).toContain('5 ticked')
    expect(document.body.querySelector('[data-bulk-coverage]')!.textContent).toContain(
      'Karim Mia 3/3 · Shamim Ahmed 2/2',
    )

    // One passport unticked: its reference shows part-ticked.
    await click(document.body.querySelector<HTMLInputElement>('[data-bulk-passport="3"] input')!)
    expect(referenceTick('9').indeterminate).toBe(true)
    expect(text()).toContain('Karim Mia 2/3')
    // The reference's tick box ticks the rest, then unticks all of it.
    await click(referenceTick('9'))
    expect(text()).toContain('5 ticked')
    await click(referenceTick('9'))
    expect(text()).toContain('2 ticked')
    expect(bulkAssignAgent).not.toHaveBeenCalled()
  })

  it('keeps ticks when a search hides them', async () => {
    vi.mocked(listPassports)
      .mockResolvedValueOnce(
        page([
          [1, SHAMIM],
          [3, KARIM],
        ]),
      )
      .mockResolvedValue(page([[3, KARIM]]))
    await openDialog()
    await click(referenceTick('4'))

    const search = document.body.querySelector<HTMLInputElement>('input[type="search"]')!
    search.value = 'karim'
    search.dispatchEvent(new Event('input'))
    await new Promise((r) => setTimeout(r, 350))
    await flushPromises()

    expect(document.body.querySelector('[data-bulk-reference="4"]')).toBeNull()
    expect(text()).toContain('1 ticked')
    expect(document.body.querySelector('[data-bulk-coverage]')!.textContent).toContain(
      'Shamim Ahmed 1/1',
    )
    // The hidden tick is still listed under "Ticked passports".
    expect(document.body.querySelector('[data-bulk-ticked-passport="1"]')).not.toBeNull()
  })

  it('search, Enter ticks the only match and clears the search; again for the next one', async () => {
    const all = page([
      [1, SHAMIM],
      [2, SHAMIM],
      [3, SHAMIM],
    ])
    vi.mocked(listPassports).mockImplementation(async (f) =>
      f.q === 'P1' ? page([[1, SHAMIM]]) : f.q === 'P3' ? page([[3, SHAMIM]]) : all,
    )
    await openDialog()
    const search = document.body.querySelector<HTMLInputElement>('[data-bulk-search]')!

    for (const q of ['P1', 'P3']) {
      search.value = q
      search.dispatchEvent(new Event('input'))
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      await flushPromises()
      expect(search.value).toBe('')
    }

    expect(text()).toContain('2 ticked')
    const ticked = [...document.body.querySelectorAll('[data-bulk-ticked-passport]')].map((li) =>
      li.getAttribute('data-bulk-ticked-passport'),
    )
    expect(ticked).toEqual(['1', '3'])
    expect(bulkAssignAgent).not.toHaveBeenCalled()
  })

  it('Enter does not tick when the search finds more than one', async () => {
    vi.mocked(listPassports).mockResolvedValue(
      page([
        [1, SHAMIM],
        [2, SHAMIM],
      ]),
    )
    await openDialog()
    const search = document.body.querySelector<HTMLInputElement>('[data-bulk-search]')!
    search.value = 'shamim'
    search.dispatchEvent(new Event('input'))
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flushPromises()

    expect(text()).toContain('0 ticked')
    expect(search.value).toBe('shamim')
  })

  it('✕ unticks one passport and Clear all unticks every one', async () => {
    vi.mocked(listPassports).mockResolvedValue(
      page([
        [1, SHAMIM],
        [2, SHAMIM],
        [3, KARIM],
      ]),
    )
    await openDialog()
    await click(referenceTick('4'))
    await click(referenceTick('9'))
    expect(text()).toContain('3 ticked')

    document.body
      .querySelector<HTMLButtonElement>('[data-bulk-ticked-passport="2"] button')!
      .click()
    await flushPromises()
    expect(text()).toContain('2 ticked')
    expect(document.body.querySelector('[data-bulk-ticked-passport="2"]')).toBeNull()

    document.body.querySelector<HTMLButtonElement>('[data-bulk-clear]')!.click()
    await flushPromises()
    expect(text()).toContain('0 ticked')
    expect(document.body.querySelector('[data-bulk-ticked]')).toBeNull()
  })
})
