import { computed, ref, watch, type WatchSource } from 'vue'
import type { ReturnTarget } from '@/components/ReturnPassportDialog.vue'
import { PASSPORT_MANAGER_ROLES } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth'
import type { BulkReturnResult, PassportEntry } from '@/types/passport'

/**
 * Ticking passports in a list and returning them to their owners together (the operations
 * head): the ticked ids, the passports for the return dialog and what to do after it.
 * Ticks survive paging and clear when `resetOn` changes (another tab, filter or search).
 */
export function useBulkReturn(rows: () => PassportEntry[] | undefined, resetOn: WatchSource) {
  const auth = useAuthStore()
  /** Tick boxes only for the people who return passports. */
  const enabled = computed(() => !!auth.user && PASSPORT_MANAGER_ROLES.includes(auth.user.role))
  const selected = ref(new Set<number>())
  const seen = new Map<number, PassportEntry>()
  watch(rows, (list) => list?.forEach((entry) => seen.set(entry.id, entry)), { immediate: true })
  watch(resetOn, () => (selected.value = new Set()))

  const passports = ref<ReturnTarget[]>([])
  const open = ref(false)

  function ask() {
    passports.value = [...selected.value]
      .map((id) => seen.get(id))
      .filter((entry): entry is PassportEntry => entry !== undefined)
    open.value = true
  }

  /** After the return: the skipped ones stay ticked, to look at. */
  function done(result: BulkReturnResult) {
    selected.value = new Set(result.skipped.map((p) => p.id))
  }

  const selectable = (entry: PassportEntry) => entry.can.return === true

  return { enabled, selected, passports, open, ask, done, selectable }
}
