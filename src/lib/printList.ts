/**
 * Export CSV and Print for the passport lists in report windows (user, 2026-12-30): the
 * Passport Step Payment window and the References window share one look.
 */

/** Text made safe for HTML. */
export const escapeHtml = (value: string | null | undefined) =>
  String(value ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )

/** Downloads rows as CSV, with a BOM so Excel reads names correctly. */
export function downloadCsvRows(fileName: string, headings: string[], rows: string[][]) {
  const quote = (cell: string | null | undefined) => {
    const value = String(cell ?? '')
    return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  }
  const lines = [headings, ...rows].map((row) => row.map(quote).join(','))
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** A list's table, for printPage. */
export function listTableHtml(headings: string[], rows: string[][]): string {
  const head = headings.map((h) => `<th>${escapeHtml(h)}</th>`).join('')
  const body = rows
    .map((row) => `<tr>${row.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
    .join('')
  return `<table class="list"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

/**
 * The printed heading: the name large, then its lines (code and RL number, company, …).
 * Lines that are empty are left out.
 */
export function headingHtml(title: string, lines: string[]): string {
  return `<h1>${escapeHtml(title)}</h1>${lines
    .filter(Boolean)
    .map((line, i) => `<p class="${i === 0 ? 'sub' : 'meta'}">${escapeHtml(line)}</p>`)
    .join('')}`
}

const STYLE = `
  body { font-family: Poppins, Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
  h1 { font-size: 18px; margin: 0; } .sub { margin: 2px 0 0; color: #334155; }
  .meta { margin: 2px 0 0; color: #475569; }
  h2 { font-size: 13px; margin: 20px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #0f172a; }
  .summary { width: 60%; border-collapse: collapse; font-size: 12px; }
  .summary td { padding: 3px 0; } .summary td + td { text-align: right; width: 35%; }
  .summary .due td { font-weight: bold; border-top: 1px solid #0f172a; border-bottom: 3px double #0f172a; padding: 4px 0; }
  .list { width: 100%; border-collapse: collapse; font-size: 11px; }
  .list th, .list td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
  .list th { background: #f1f5f9; } tr { break-inside: avoid; }`

/** Prints a page of its own in a hidden frame (not the screen behind the window). */
export function printPage(title: string, bodyHtml: string) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>${STYLE}</style></head><body>${bodyHtml}</body></html>`
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open()
  doc.write(html)
  doc.close()
  const win = frame.contentWindow!
  win.focus()
  win.print()
  setTimeout(() => frame.remove(), 1000)
}
