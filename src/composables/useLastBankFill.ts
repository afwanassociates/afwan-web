import { ref, watch, type Ref, type WatchSource } from 'vue'
import { fetchLastBank, type LastBankParams } from '@/api/bankAccounts'

interface BankFields {
  bankName: Ref<string>
  bankBranch: Ref<string>
  accountName: Ref<string>
  accountNumber: Ref<string>
}

/**
 * Fill the other side's bank from last time (user, 2026-12-14): when a bank entry's payee (or
 * party) is chosen, its last bank details fill the empty fields. Fields the user typed are never
 * overwritten; fields this filled are replaced when the payee changes. Off when `enabled` is false
 * (e.g. while editing an entry).
 */
export function useLastBankFill(
  fields: BankFields,
  params: () => LastBankParams | null,
  sources: WatchSource[],
  enabled: () => boolean,
  note: string,
) {
  const filledNote = ref<string | null>(null)
  let filled: string[] | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let ticket = 0

  const values = () => [
    fields.bankName.value,
    fields.bankBranch.value,
    fields.accountName.value,
    fields.accountNumber.value,
  ]
  const untouched = () =>
    values().every((v) => v.trim() === '') ||
    (filled !== null && values().every((v, i) => v === filled![i]))

  function set(next: string[]) {
    ;[
      fields.bankName.value,
      fields.bankBranch.value,
      fields.accountName.value,
      fields.accountNumber.value,
    ] = next as [string, string, string, string]
  }

  async function run() {
    const mine = ++ticket
    if (!enabled() || !untouched()) return
    const p = params()
    if (filled) {
      set(['', '', '', ''])
      filled = null
      filledNote.value = null
    }
    if (!p) return
    const last = await fetchLastBank(p).catch(() => null)
    if (mine !== ticket || !last || !enabled() || !untouched()) return
    filled = [
      last.bank_name ?? '',
      last.bank_branch ?? '',
      last.bank_account_name ?? '',
      last.bank_account_number ?? '',
    ]
    set(filled)
    filledNote.value = note
  }

  watch(sources, () => {
    clearTimeout(timer)
    timer = setTimeout(run, 300)
  })

  /** A new form: forget what was filled. */
  function reset() {
    ticket++
    clearTimeout(timer)
    filled = null
    filledNote.value = null
  }

  return { filledNote, reset }
}
