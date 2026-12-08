import { ref } from 'vue'
import { requestEdit } from '@/api/accounts'
import { useApprovalBadge } from '@/composables/useApprovalBadge'
import { useToast } from '@/composables/useToast'
import { errorMessage, errorStatus } from '@/lib/errors'
import type { EditableType } from '@/types/accounts'

/** An approved entry to correct, with the words used in messages ("Receipt CR-2026-0050"). */
export interface EditTarget {
  type: EditableType
  id: number
  label: string
  /** Shown in the request dialog, so it is clear which entry is meant. */
  amount?: number
  date?: string
  /** "From Dhaka Sunrise Overseas", "To Landlord", "Deposit to bank". */
  who?: string
}

/**
 * "Request edit" on an approved cash entry: asks why (render ReturnReasonDialog with
 * `open`, `busy`, `error` and `confirm`), sends it to the super admin, then reloads (`onDone`).
 */
export function useEditRequest(onDone: () => void) {
  const toast = useToast()
  const badge = useApprovalBadge()

  const target = ref<EditTarget | null>(null)
  const open = ref(false)
  const busy = ref(false)
  const error = ref<string | null>(null)

  function ask(entry: EditTarget) {
    target.value = entry
    error.value = null
    open.value = true
  }

  async function confirm(reason: string) {
    const entry = target.value
    if (!entry) return
    busy.value = true
    error.value = null
    try {
      await requestEdit(entry.type, entry.id, reason)
      open.value = false
      toast.success(`Edit of ${entry.label} requested. The super admin will allow or decline it.`)
      onDone()
      badge.refresh()
    } catch (e) {
      if (errorStatus(e) !== 401)
        error.value = errorMessage(e, 'Could not send the edit request. Please try again.')
    } finally {
      busy.value = false
    }
  }

  /** The corrected entry was saved for the super admin's approval. */
  function submitted(label: string) {
    toast.success(
      `Edit of ${label} sent for the super admin's approval. It counts as before until then.`,
    )
    onDone()
    badge.refresh()
  }

  return { target, open, busy, error, ask, confirm, submitted }
}
