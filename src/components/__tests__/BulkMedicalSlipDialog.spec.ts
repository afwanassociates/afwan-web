import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import BulkMedicalSlipDialog from '../BulkMedicalSlipDialog.vue'
import { bulkMedicalSlip, fetchSlipFinalGroups } from '@/api/medical'

vi.mock('@/api/medical', () => ({
  bulkMedicalSlip: vi.fn(),
  fetchSlipFinalGroups: vi.fn(async () => [
    {
      id: 4,
      name: 'Bangladesh_One_Final_1',
      passports_count: 53,
      slip_date_from: '2026-12-29',
      slip_date_to: '2026-12-29',
    },
  ]),
}))

let wrapper: VueWrapper

afterEach(() => {
  wrapper?.unmount()
  vi.clearAllMocks()
})

function mountDialog() {
  wrapper = mount(BulkMedicalSlipDialog, {
    props: {
      open: false,
      passports: [
        { id: 1, entry_no: 1113, passport_name: 'MD MONIR MIAH', passport_number: 'A20060594' },
        { id: 2, passport_name: 'MD EMRAN', passport_number: 'A22344072' },
      ],
    },
  })
  return wrapper.setProps({ open: true })
}

describe('BulkMedicalSlipDialog (user, 2026-12-27)', () => {
  it('fills every row from "date for all", lets one row differ, and saves both dates', async () => {
    vi.mocked(bulkMedicalSlip).mockResolvedValue({ group: { id: 9, name: 'X_Final_1' }, count: 2 })
    await mountDialog()
    expect(wrapper.get('[data-bulk-slip-count]').text()).toBe('2 passports')
    expect(wrapper.get('[data-slip-row="1"] [data-slip-row-numbers]').text()).toBe(
      '1113 · A20060594',
    )
    await wrapper.get('[data-bulk-slip-date]').setValue('2026-12-10')
    await wrapper.get('[data-bulk-slip-date]').trigger('change')
    expect(wrapper.find('[data-bulk-slip-apply]').exists()).toBe(false)
    await wrapper.get('[data-slip-row="2"] [data-slip-row-date]').setValue('2026-12-11')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(bulkMedicalSlip).toHaveBeenCalledWith(
      [
        { passport_id: 1, medical_slip_date: '2026-12-10' },
        { passport_id: 2, medical_slip_date: '2026-12-11' },
      ],
      null,
    )
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('needs a date on every row', async () => {
    await mountDialog()
    await wrapper.get('[data-slip-row="1"] [data-slip-row-date]').setValue('2026-12-10')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(bulkMedicalSlip).not.toHaveBeenCalled()
    expect(wrapper.get('[data-bulk-slip-error]').text()).toContain('1 missing')
  })

  it('adds the slips to an existing final group of the agent (user, 2026-12-31)', async () => {
    vi.mocked(bulkMedicalSlip).mockResolvedValue({
      group: { id: 4, name: 'Bangladesh_One_Final_1' },
      count: 2,
      added_to_existing: true,
    })
    await mountDialog()
    await flushPromises()
    expect(fetchSlipFinalGroups).toHaveBeenCalledWith([1, 2])
    await wrapper.get('[data-bulk-slip-date]').setValue('2026-12-31')
    await wrapper.get('[data-bulk-slip-date]').trigger('change')
    await wrapper.get('[data-slip-group-existing]').trigger('click')
    expect(wrapper.get('[data-slip-group-existing]').attributes('aria-checked')).toBe('true')

    // A group must be picked first.
    await wrapper.get('form').trigger('submit')
    expect(bulkMedicalSlip).not.toHaveBeenCalled()
    expect(wrapper.get('[data-bulk-slip-error]').text()).toContain('Pick the final group')

    const select = wrapper.get('[data-slip-group-select]')
    expect(select.findAll('option')[1]!.text()).toBe(
      'Bangladesh_One_Final_1 · 53 passport(s) · slip 29-12-2026',
    )
    await select.setValue(4)
    expect(wrapper.get('[data-bulk-slip-save]').text()).toBe('Save slip & add to final group')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(bulkMedicalSlip).toHaveBeenCalledWith(
      [
        { passport_id: 1, medical_slip_date: '2026-12-31' },
        { passport_id: 2, medical_slip_date: '2026-12-31' },
      ],
      4,
    )
  })
})
