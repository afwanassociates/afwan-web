import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ResetPasswordDialog from '../ResetPasswordDialog.vue'
import { makeUser } from '@/test/helpers'

vi.mock('@/lib/users', () => ({ resetUserPassword: vi.fn() }))

let wrapper: VueWrapper
afterEach(() => wrapper.unmount())

describe('ResetPasswordDialog', () => {
  it('marks the new password as required', async () => {
    wrapper = mount(ResetPasswordDialog, {
      props: { open: false, user: makeUser({ name: 'Rima Data' }) },
      attachTo: document.body,
    })
    await wrapper.setProps({ open: true })
    await flushPromises()

    expect(wrapper.get('label').text().replace(/\s+/g, ' ')).toBe('New password *')
  })
})
