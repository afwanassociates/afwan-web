import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ChangePasswordDialog from '../ChangePasswordDialog.vue'
import { changeOwnPassword } from '@/lib/users'
import { httpError } from '@/test/helpers'

vi.mock('@/lib/users', () => ({ changeOwnPassword: vi.fn() }))

let wrapper: VueWrapper

async function openDialog() {
  wrapper = mount(ChangePasswordDialog, { props: { open: false }, attachTo: document.body })
  await wrapper.setProps({ open: true })
  await flushPromises()
}

async function fill(current: string, next: string, confirm: string) {
  const inputs = wrapper.findAll('input[type="password"]')
  await inputs[0]!.setValue(current)
  await inputs[1]!.setValue(next)
  await inputs[2]!.setValue(confirm)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
})

describe('ChangePasswordDialog', () => {
  it('marks all three fields as required', async () => {
    await openDialog()

    const labels = wrapper.findAll('label').map((l) => l.text().replace(/\s+/g, ' '))
    expect(labels).toEqual(['Current password *', 'New password *', 'Confirm new password *'])
  })

  it('changes the password with the current one and the new one twice', async () => {
    vi.mocked(changeOwnPassword).mockResolvedValue()
    await openDialog()

    await fill('old-secret-1', 'new-secret-22', 'new-secret-22')

    expect(changeOwnPassword).toHaveBeenCalledWith({
      current_password: 'old-secret-1',
      password: 'new-secret-22',
      password_confirmation: 'new-secret-22',
    })
    expect(wrapper.get('[data-password-changed]').text()).toContain(
      'Your password has been changed',
    )
  })

  it('checks the fields before asking the server', async () => {
    await openDialog()

    await fill('', 'short', 'short')
    expect(wrapper.text()).toContain('Enter your current password.')
    expect(wrapper.text()).toContain('at least 8 characters')

    await fill('old-secret-1', 'new-secret-22', 'different-1')
    expect(wrapper.text()).toContain('The new passwords do not match.')

    await fill('old-secret-1', 'old-secret-1', 'old-secret-1')
    expect(wrapper.text()).toContain('must be different from the current one')
    expect(changeOwnPassword).not.toHaveBeenCalled()
  })

  it('shows a wrong current password under its field', async () => {
    vi.mocked(changeOwnPassword).mockRejectedValue(
      httpError(422, { errors: { current_password: ['The current password is not correct.'] } }),
    )
    await openDialog()

    await fill('wrong-pass', 'new-secret-22', 'new-secret-22')

    expect(wrapper.text()).toContain('The current password is not correct.')
    expect(wrapper.find('[data-password-changed]').exists()).toBe(false)
  })
})
