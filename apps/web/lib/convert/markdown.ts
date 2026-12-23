/** Small helpers that every converter shares. */

/** Text for one table cell: one line, with the bars that would end the cell escaped. */
export function cell(text: string) {
  return text.replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|").replace(/[ \t]+/g, " ").trim()
}

/** A Markdown table. The first row is the header, because Markdown tables must have one. */
export function table(rows: string[][]): string {
  const filled = rows.filter((row) => row.some((value) => value.trim()))
  if (!filled.length) return ""
  let width = 0
  for (const row of filled) for (let i = row.length; i > width; i--) if (row[i - 1].trim()) { width = i; break }
  // A column with nothing in it from top to bottom says nothing.
  const used = Array.from({ length: width }, (_, i) => i).filter((i) => filled.some((row) => row[i]?.trim()))
  const line = (row: string[]) => `| ${used.map((i) => cell(row[i] ?? "")).join(" | ")} |`
  const numbers = (i: number) => {
    const values = filled.slice(1).map((row) => row[i]?.trim()).filter(Boolean)
    return values.length > 0 && values.every((value) => /^[-+(]?\p{Sc}?\s?[-+]?\d[\d,. ]*%?\p{Sc}?\)?$/u.test(value))
  }
  return [line(filled[0]), `| ${used.map((i) => (numbers(i) ? "---:" : "---")).join(" | ")} |`, ...filled.slice(1).map(line)].join("\n")
}

/** At most one empty line between blocks, none at the ends, and no spaces left at line ends. */
export function tidy(markdown: string) {
  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00ad\u200b\ufeff]/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** Characters that would turn plain words into formatting by accident. */
export function escapeText(text: string) {
  return text
    .replace(/([\\`*[\]])/g, "\\$1")
    .replace(/(^|\W)_(?=\S)/g, "$1\\_")
    .replace(/<(?=[a-z/!])/gi, "\\<")
}

/** The first heading, which is the best title most documents have. */
export function firstHeading(markdown: string) {
  const line = /^#{1,3} +(.+)$/m.exec(markdown)?.[1]
  return line ? unmarked(line) || null : null
}

/** The same words without their Markdown. */
export function unmarked(text: string) {
  return text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(?<!\\)\*+/g, "").replace(/\\([\\`*_[\]<])/g, "$1").trim()
}

export function countWords(markdown: string) {
  const words = markdown.replace(/^\|[ |:-]+\|$/gm, " ").match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.,-]*/gu)
  return words?.length ?? 0
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`
}
