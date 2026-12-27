import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import BulkMedicalSlipDialog from '../BulkMedicalSlipDialog.vue'
import { bulkMedicalSlip } from '@/api/medical'

vi.mock('@/api/medical', () => ({ bulkMedicalSlip: vi.fn() }))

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
    expect(wrapper.get('[data-slip-row="1"] [data-slip-row-numbers]').text()).toBe(
      '1113 · A20060594',
    )
    await wrapper.get('[data-bulk-slip-date]').setValue('2026-12-10')
    await wrapper.get('[data-bulk-slip-date]').trigger('change')
    expect(wrapper.find('[data-bulk-slip-apply]').exists()).toBe(false)
    await wrapper.get('[data-slip-row="2"] [data-slip-row-date]').setValue('2026-12-11')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(bulkMedicalSlip).toHaveBeenCalledWith([
      { passport_id: 1, medical_slip_date: '2026-12-10' },
      { passport_id: 2, medical_slip_date: '2026-12-11' },
    ])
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
})
