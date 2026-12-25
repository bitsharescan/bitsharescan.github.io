export type CsvRows = Array<Array<string | number | null | undefined>>

/** Plain numbers (including negatives and exponents) are never treated as formulas. */
const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

function cell(value: string | number | null | undefined): string {
  let text = value == null ? "" : String(value)
  // Spreadsheet formula injection: a text cell starting with = + - @ tab or CR can execute as a formula.
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(text) && !PLAIN_NUMBER.test(text)) text = "'" + text
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsv(rows: CsvRows): string {
  return rows.map((row) => row.map(cell).join(",")).join("\n")
}

/** Save rows as a UTF-8 CSV file (with a BOM so Excel reads Chinese headers correctly). */
export function downloadCsv(name: string, rows: CsvRows) {
  const blob = new Blob(["\ufeff", toCsv(rows)], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name.endsWith(".csv") ? name : `${name}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement("textarea")
      area.value = text
      area.style.position = "fixed"
      area.style.opacity = "0"
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand("copy")
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}
