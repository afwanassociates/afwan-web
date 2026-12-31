import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import SlipChargeBox from '../SlipChargeBox.vue'
import { fetchSlipCharge, saveSlipCharge } from '@/api/accounts'

vi.mock('@/api/accounts', () => ({
  fetchSlipCharge: vi.fn(async () => 3700),
  saveSlipCharge: vi.fn(async (amount: number) => amount),
}))

afterEach(() => vi.clearAllMocks())

describe('SlipChargeBox', () => {
  it('shows the slip charge and changes it for new slips', async () => {
    const wrapper = mount(SlipChargeBox)
    await flushPromises()
    expect(fetchSlipCharge).toHaveBeenCalled()
    expect(wrapper.get('[data-slip-amount]').text()).toContain('3,700.00')

    await wrapper.get('[data-change-slip]').trigger('click')
    expect(wrapper.text()).toContain('Slips already issued keep their amount')
    await wrapper.get('[data-slip-input]').setValue('4000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(saveSlipCharge).toHaveBeenCalledWith(4000)
    expect(wrapper.get('[data-slip-amount]').text()).toContain('4,000.00')
    expect(wrapper.get('[data-slip-saved]').text()).toContain('4,000.00')
  })

  it('refuses an empty amount', async () => {
    const wrapper = mount(SlipChargeBox)
    await flushPromises()
    await wrapper.get('[data-change-slip]').trigger('click')
    await wrapper.get('[data-slip-input]').setValue('')
    await wrapper.get('form').trigger('submit')
    expect(saveSlipCharge).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Enter an amount of 0 or more.')
  })
})
