import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import CashReceiptsView from '../CashReceiptsView.vue'
import { listCashReceipts, requestEdit, type CashReceiptPage } from '@/api/accounts'
import CashReceiptFormDialog from '@/components/accounts/CashReceiptFormDialog.vue'
import ReturnReasonDialog from '@/components/accounts/ReturnReasonDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/helpers'
import type { CashReceipt } from '@/types/accounts'

vi.mock('@/api/accounts', () => ({
  deleteCashReceipt: vi.fn(),
  fetchParty: vi.fn(),
  listCashReceipts: vi.fn(),
  requestEdit: vi.fn(),
  fetchEntryHistory: vi.fn(),
  fetchApprovalSummary: vi.fn(async () => ({ pending: 0, returned_mine: 0, is_approver: true })),
}))

const receipt = {
  id: 49,
  receipt_no: 'CR-2026-0049',
  date: '2026-12-05',
  party: {
    id: 60,
    code: 'PT-0060',
    type: 'client',
    name: 'Dhaka Sunrise Overseas',
    mobile: '01712000060',
    address: null,
  },
  receipt_type: 'cash',
  receipt_type_label: 'Cash',
  business_type: 'recruitment',
  business_type_label: 'Recruitment',
  country: { code: 'MY', name: 'Malaysia' },
  amount: 50000,
  payment_method: 'cash',
  payment_method_label: 'Cash in hand',
  bank_name: null,
  bank_branch: null,
  bank_account_name: null,
  bank_account_number: null,
  mobile_provider: null,
  mobile_provider_label: null,
  mobile_number: null,
  note: null,
  companies: [],
  created_at: '2026-12-05T10:00:00.000000Z',
  updated_at: '2026-12-05T10:00:00.000000Z',
  status: 'approved',
  status_label: 'Approved',
  approved_at: '2026-12-05T12:00:00.000000Z',
  returned_at: null,
  return_reason: null,
  can: { update: false, delete: false, approve: false, send_back: false },
} as unknown as CashReceipt

const pending = {
  ...receipt,
  id: 50,
  receipt_no: 'CR-2026-0050',
  status: 'pending',
  status_label: 'Pending',
  can: { update: true, delete: true, approve: true, send_back: true },
} as unknown as CashReceipt

const page: CashReceiptPage = {
  data: [receipt, pending],
  links: { first: null, last: null, prev: null, next: null },
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 20,
    total: 1,
    totals: { count: 1, amount: 50000, cash: 50000, bank: 0, mobile_banking: 0 },
    pending: { count: 0, amount: 0 },
  },
} as unknown as CashReceiptPage

let wrapper: VueWrapper

/** The search fields are shown (v-show sets display: none while hidden). */
const filtersShown = (w: VueWrapper) =>
  (w.get('[data-filters]').element as HTMLElement).style.display !== 'none'

async function mountView(path = '/', list: CashReceiptPage = page, stubDialogs = true) {
  vi.mocked(listCashReceipts).mockResolvedValue(list)
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = makeUser({ role: 'accounts_head' })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: CashReceiptsView },
      { path: '/parties/:id', name: 'accounts-party-ledger', component: { template: '<div />' } },
      {
        path: '/print/:id',
        name: 'accounts-cash-receipt-print',
        component: { template: '<div />' },
      },
    ],
  })
  await router.push(path)
  wrapper = mount(
    { template: '<RouterView />' },
    {
      global: {
        plugins: [pinia, router],
        stubs: {
          CashReceiptFormDialog: true,
          ConfirmDialog: true,
          ...(stubDialogs ? { ReturnReasonDialog: true } : {}),
        },
      },
    },
  )
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('CashReceiptsView', () => {
  it('has a Print link under each receipt number, opening it in a new tab', async () => {
    await mountView()

    // The cards (user, 2026-12-24): no Waiting approval card and no approved-only note.
    expect(
      wrapper
        .findAll('[data-totals] [data-card]')
        .map((c) => [c.get('dt').text(), c.get('dd').text()]),
    ).toEqual([
      ['Money Receipts', '1'],
      ['Pending approval', '0'],
      ['Total received', '৳ 50,000.00'],
      ['Cash in hand', '৳ 50,000.00'],
      ['Bank', '৳ 0.00'],
      ['Mobile banking', '৳ 0.00'],
    ])
    expect(wrapper.find('[data-pending-total]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Totals count approved entries only.')

    const link = wrapper.get('[data-receipt="49"] [data-print]')
    expect(link.text()).toContain('Print')
    expect(link.attributes('href')).toBe('/print/49')
    expect(link.attributes('target')).toBe('_blank')

    // Waiting for approval prints too (user, 2026-12-23).
    const waiting = wrapper.get('[data-receipt="50"]')
    expect(waiting.get('[data-print]').attributes('href')).toBe('/print/50')
    expect(waiting.find('[data-print-locked]').exists()).toBe(false)
  })

  it('keeps approve, return, edit and delete under the row\'s "⋯" menu', async () => {
    await mountView()

    // An approved receipt with nothing else to do: only its history.
    await wrapper.get('[data-receipt="49"] [data-row-menu]').trigger('click')
    expect(
      [...document.querySelectorAll('[data-row-menu-items] [role="menuitem"]')].map((b) =>
        b.textContent?.trim(),
      ),
    ).toEqual(['History'])
    await wrapper.get('[data-receipt="49"] [data-row-menu]').trigger('click')
    const row = wrapper.get('[data-receipt="50"]')
    expect(row.find('[data-approve]').exists()).toBe(false)
    await row.get('[data-row-menu]').trigger('click')
    const items = [...document.querySelectorAll('[data-row-menu-items] [role="menuitem"]')].map(
      (b) => b.textContent?.trim(),
    )
    expect(items).toEqual(['Approve', 'Return', 'Edit', 'Delete'])
  })

  it('keeps the search fields behind the Search filter button', async () => {
    await mountView()

    expect(filtersShown(wrapper)).toBe(false)
    await wrapper.get('[data-filters-toggle]').trigger('click')
    expect(filtersShown(wrapper)).toBe(true)
    expect(wrapper.find('[data-search]').exists()).toBe(true)
  })

  it('opens the search fields when a filter is in use, with the count', async () => {
    await mountView('/?status=pending&q=CR')

    expect(filtersShown(wrapper)).toBe(true)
    expect(wrapper.get('[data-filters-count]').text()).toBe('2')
  })

  describe('correcting an approved receipt', () => {
    const openMenu = async (id: number) => {
      await wrapper.get(`[data-receipt="${id}"] [data-row-menu]`).trigger('click')
      return [
        ...document.querySelectorAll('[data-row-menu-items] [role="menuitem"]'),
      ] as HTMLElement[]
    }
    const withRows = (...rows: CashReceipt[]) => ({ ...page, data: rows }) as CashReceiptPage

    it('asks the super admin to allow an edit, with a reason', async () => {
      const approved = {
        ...receipt,
        can: { ...receipt.can, request_edit: true },
        edit_request: null,
      }
      vi.mocked(requestEdit).mockResolvedValue({} as never)
      await mountView('/', withRows(approved as CashReceipt))

      const items = await openMenu(49)
      expect(items.map((b) => b.textContent?.trim())).toEqual(['Request edit', 'History'])
      items[0]!.click()
      await flushPromises()

      const dialog = wrapper
        .findAllComponents(ReturnReasonDialog)
        .find((d) => String(d.props('title')).startsWith('Request edit'))!
      expect(dialog.props('title')).toBe('Request edit of Receipt CR-2026-0049')
      expect(dialog.props('open')).toBe(true)
      dialog.vm.$emit('confirm', 'The amount is 5,000')
      await flushPromises()
      expect(requestEdit).toHaveBeenCalledWith('cash-receipts', 49, 'The amount is 5,000', 'edit')
      expect(listCashReceipts).toHaveBeenCalledTimes(2)
    })

    it('asks the super admin to cancel an approved receipt, with a reason', async () => {
      const approved = {
        ...receipt,
        can: { ...receipt.can, request_edit: true, request_cancel: true },
        edit_request: null,
      }
      vi.mocked(requestEdit).mockResolvedValue({} as never)
      await mountView('/', withRows(approved as CashReceipt), false)

      const items = await openMenu(49)
      expect(items.map((b) => b.textContent?.trim())).toEqual([
        'Request edit',
        'Request cancel',
        'History',
      ])
      items[1]!.click()
      await flushPromises()

      const dialog = wrapper
        .findAllComponents(ReturnReasonDialog)
        .find((d) => String(d.props('title')).startsWith('Request cancel'))!
      expect(dialog.props('title')).toBe('Request cancel of Receipt CR-2026-0049')
      expect(wrapper.find('[data-request-cancel-note]').exists()).toBe(true)
      dialog.vm.$emit('confirm', 'Entered by mistake')
      await flushPromises()
      expect(requestEdit).toHaveBeenCalledWith('cash-receipts', 49, 'Entered by mistake', 'cancel')
    })

    it('shows a cancelled receipt struck through, with who cancelled it and why', async () => {
      const cancelled = {
        ...receipt,
        status: 'cancelled',
        status_label: 'Cancelled',
        cancelled_by: 'Boss',
        cancel_reason: 'Entered by mistake',
        can: { ...receipt.can, request_edit: false },
        edit_request: null,
      }
      await mountView('/?status=cancelled', withRows(cancelled as CashReceipt))

      const row = wrapper.get('[data-receipt="49"]')
      expect(row.find('.line-through').text()).toBe('50,000.00')
      expect(row.get('[data-cancel-reason]').text()).toBe(
        '“Entered by mistake” — cancelled by Boss',
      )
      expect(listCashReceipts).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'cancelled' }),
      )
    })

    it('shows which entry and amount the request is for', async () => {
      const approved = {
        ...receipt,
        can: { ...receipt.can, request_edit: true },
        edit_request: null,
      }
      await mountView('/', withRows(approved as CashReceipt), false)

      const items = await openMenu(49)
      items[0]!.click()
      await flushPromises()
      const box = wrapper.get('[data-request-edit-entry]').text()
      expect(box).toContain('Receipt CR-2026-0049')
      expect(box).toContain('05-12-2026')
      expect(box).toContain('Dhaka Sunrise Overseas')
      expect(wrapper.get('[data-request-edit-amount]').text()).toBe('৳ 50,000.00')
    })

    it('shows the open request, and opens the allowed edit as a correction', async () => {
      const allowed = {
        ...receipt,
        can: { ...receipt.can, submit_edit: true },
        edit_request: {
          id: 7,
          status: 'granted',
          status_label: 'Edit allowed',
          reason: 'The amount is 5,000',
          return_reason: 'Check the date',
        },
      }
      await mountView('/', withRows(allowed as CashReceipt))

      const badge = wrapper.get('[data-receipt="49"] [data-edit-request="granted"]')
      expect(badge.text()).toContain('Edit allowed')
      expect(badge.text()).toContain('Sent back: “Check the date”')

      const items = await openMenu(49)
      expect(items.map((b) => b.textContent?.trim())).toEqual(['Edit (allowed)', 'History'])
      items[0]!.click()
      await flushPromises()
      const form = wrapper.getComponent(CashReceiptFormDialog)
      expect(form.props('open')).toBe(true)
      expect(form.props('correction')).toBe(true)
      expect(form.props('receipt')).toMatchObject({ id: 49 })
    })
  })
})
