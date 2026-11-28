import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ReturnPassportDialog from '../ReturnPassportDialog.vue'
import { bulkReturnPassports, returnPassport } from '@/api/passports'
import { businessToday } from '@/lib/dates'
import { makePassport } from '@/test/helpers'

vi.mock('@/api/passports', () => ({ returnPassport: vi.fn(), bulkReturnPassports: vi.fn() }))

const TARGET = {
  id: 7,
  passport_name: 'KARIM MIAH',
  passport_number: 'NW1234567',
  reference: { name: 'Abdul Agency' },
}

let wrapper: VueWrapper

async function mountDialog() {
  wrapper = mount(ReturnPassportDialog, {
    props: { open: false, passport: TARGET },
    attachTo: document.body,
  })
  await wrapper.setProps({ open: true })
  await flushPromises()
}

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('ReturnPassportDialog', () => {
  it('shows the reference read-only and requires the receiver and phone', async () => {
    await mountDialog()

    const reference = wrapper.get('[data-field="reference"]')
    expect(reference.text()).toContain('Abdul Agency')
    expect(reference.find('input').exists()).toBe(false)
    expect(wrapper.get<HTMLInputElement>('[data-field="return_date"] input').element.value).toBe(
      businessToday(),
    )

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(returnPassport).not.toHaveBeenCalled()
    expect(wrapper.get('[data-field="receiver_name"]').text()).toContain('Enter the name')
    expect(wrapper.get('[data-field="receiver_phone"]').text()).toContain('phone number')
  })

  it('refuses a future return date', async () => {
    await mountDialog()
    await wrapper.get('[data-field="receiver_name"] input').setValue('Rahim')
    await wrapper.get('[data-field="receiver_phone"] input').setValue('01711000000')
    await wrapper.get('[data-field="return_date"] input').setValue('2999-01-01')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(returnPassport).not.toHaveBeenCalled()
    expect(wrapper.get('[data-field="return_date"]').text()).toContain('cannot be in the future')
  })

  it('saves the return with empty optional fields as null and emits the passport', async () => {
    const updated = makePassport({ id: 7 })
    vi.mocked(returnPassport).mockResolvedValue(updated)
    await mountDialog()

    await wrapper.get('[data-field="receiver_name"] input').setValue('  Rahim  ')
    await wrapper.get('[data-field="receiver_phone"] input').setValue('01711000000')
    await wrapper.get('[data-field="return_date"] input').setValue('2026-10-28')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(returnPassport).toHaveBeenCalledWith(7, {
      return_date: '2026-10-28',
      receiver_name: 'Rahim',
      receiver_phone: '01711000000',
      receiver_id_no: null,
      remarks: null,
    })
    expect(wrapper.emitted('returned')?.[0]).toEqual([updated])
    const opens = wrapper.emitted('update:open') ?? []
    expect(opens[opens.length - 1]).toEqual([false])
  })

  it('returns many ticked passports with one receiver and date, and lists the skipped', async () => {
    vi.mocked(bulkReturnPassports).mockResolvedValue({
      updated: [{ id: 7, passport_number: 'NW1234567', passport_name: 'KARIM MIAH' }],
      skipped: [
        {
          id: 8,
          passport_number: 'NW7654321',
          passport_name: 'RAHIM',
          reason: 'This passport is already returned.',
        },
      ],
    })
    wrapper = mount(ReturnPassportDialog, {
      props: {
        open: false,
        passports: [
          TARGET,
          { ...TARGET, id: 8, passport_number: 'NW7654321', passport_name: 'RAHIM' },
          { ...TARGET, id: 9, reference: { name: 'Karim Mia' } },
        ],
      },
      attachTo: document.body,
    })
    await wrapper.setProps({ open: true })
    await flushPromises()

    expect(wrapper.get('[data-field="passports"]').text()).toContain(
      'Abdul Agency (2), Karim Mia (1)',
    )
    await wrapper.get('[data-field="receiver_name"] input').setValue(' Rahim ')
    await wrapper.get('[data-field="receiver_phone"] input').setValue('01711000000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(returnPassport).not.toHaveBeenCalled()
    expect(bulkReturnPassports).toHaveBeenCalledWith([7, 8, 9], {
      return_date: businessToday(),
      receiver_name: 'Rahim',
      receiver_phone: '01711000000',
      receiver_id_no: null,
      remarks: null,
    })
    expect(wrapper.emitted('bulkReturned')).toHaveLength(1)
    // Some skipped: the dialog stays open and says why.
    expect(wrapper.get('[data-bulk-return-result]').text()).toContain(
      'NW7654321: This passport is already returned.',
    )
  })
})
