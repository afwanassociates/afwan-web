import { ref } from 'vue'
import {
  fetchAgentApprovalCount,
  fetchAgentChangeCount,
  fetchAgentUndoRequestCount,
} from '@/api/agents'
import { useAuthStore } from '@/stores/auth'
import { canOpenPage } from '@/lib/permissions'

/**
 * The menu badges (shared module state): agent assignments and agent undo requests waiting for
 * the Operations Head, and agent changes waiting for the Accounts Head.
 */
const approvals = ref<number | null>(null)
const undoRequests = ref<number | null>(null)
const changes = ref<number | null>(null)
let requestId = 0

export function useAgentBadges() {
  async function refresh() {
    const role = useAuthStore().user?.role
    if (!role) return
    const id = ++requestId
    try {
      if (canOpenPage(role, 'agents.approvals')) {
        const [count, undo] = await Promise.all([
          fetchAgentApprovalCount(),
          fetchAgentUndoRequestCount().catch(() => 0),
        ])
        if (id === requestId) {
          approvals.value = count
          undoRequests.value = undo
        }
      }
      if (canOpenPage(role, 'agents.changes')) {
        const count = await fetchAgentChangeCount()
        if (id === requestId) changes.value = count
      }
    } catch {
      // The badges just stay as they were.
    }
  }

  return { approvals, undoRequests, changes, refresh }
}
