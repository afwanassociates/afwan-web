import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue'
import { lookupExpenseTypes } from '@/api/expenseTypes'
import type { ExpenseTypeOption } from '@/types/expenseTypes'

/**
 * The active expense types for a dropdown, loaded when the component starts. `current` is the
 * entry's own type when editing: it stays in the list even if it was deactivated since.
 */
export function useExpenseTypes(current?: MaybeRefOrGetter<ExpenseTypeOption | null>) {
  const types = ref<ExpenseTypeOption[]>([])
  const loadError = ref(false)

  async function load() {
    loadError.value = false
    try {
      types.value = await lookupExpenseTypes()
    } catch {
      loadError.value = true
    }
  }

  const options = computed(() => {
    const own = toValue(current)
    if (own?.value && !types.value.some((t) => t.value === own.value)) {
      return [...types.value, own]
    }
    return types.value
  })

  void load()

  return { options, loadError, reload: load }
}
