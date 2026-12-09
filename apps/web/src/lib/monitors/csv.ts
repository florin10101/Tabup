function escapeCell(value: string | number | null | undefined): string {
  if (value == null) return ""
  let text = String(value)
  // Neutralise spreadsheet formula injection for vendor names that start with a formula character.
  if (/^[=+\-@\t\r]/.test(text) && typeof value === "string") text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  return [header, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n")
}

export function downloadCsv(filename: string, csv: string) {
  // BOM so Excel reads UTF-8 vendor names correctly.
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function csvFilename(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "signal"
  return `${slug}-${new Date().toISOString().split("T")[0]}.csv`
}
