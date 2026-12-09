function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9.]+/g, " ")
}

function tokenize(text: string): string[] {
  return normalize(text)
    .split(" ")
    .map((word) => word.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word))
}

/**
 * Case, accent and punctuation insensitive match where every word of the
 * query must appear somewhere in the searchable fields, in any order.
 */
export function matchesBasicSearch(
  fields: Array<string | number | null | undefined>,
  query: string,
): boolean {
  const words = tokenize(query)
  if (words.length === 0) return true
  const haystack = normalize(
    fields
      .filter((field) => field !== null && field !== undefined && field !== "")
      .join(" "),
  )
  return words.every((word) => haystack.includes(word))
}
