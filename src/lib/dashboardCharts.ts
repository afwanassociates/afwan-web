/**
 * Helpers for the dashboard charts (user, 2026-12-21). The bars are plain HTML: no chart library.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '2026-01' → "Jan 26". */
export function monthLabel(month: string): string {
  const [year, number] = month.split('-')
  return `${MONTHS[Number(number) - 1] ?? month} ${year?.slice(2) ?? ''}`.trim()
}

const short = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })

/** A short amount for an axis, as counted here: 2,42,46,740 → "2.4 Cr", 12,50,000 → "12.5 L", 35,000 → "35K". */
export function shortTaka(value: number): string {
  const size = Math.abs(value)
  if (size >= 1_00_00_000) return `${short.format(value / 1_00_00_000)} Cr`
  if (size >= 1_00_000) return `${short.format(value / 1_00_000)} L`
  if (size >= 1_000) return `${short.format(value / 1_000)}K`
  return short.format(value)
}

/** A bar's length in percent of the biggest value: never below 0, at least a sliver when above 0. */
export function barPercent(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0
  return Math.max(1, Math.min(100, (value / max) * 100))
}
