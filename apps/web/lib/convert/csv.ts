import { table } from "./markdown"
import type { Part } from "./types"

/** Reads the file as UTF-8, or as the older Windows encoding Excel still writes when it isn't. */
export function decode(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes)
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

/** The mark between values is the one that splits the first lines into the most equal rows. */
function separator(source: string) {
  const lines = source.split(/\r?\n/).filter(Boolean).slice(0, 12)
  let best = ","
  let most = 0
  for (const mark of [",", "\t", ";", "|"]) {
    const counts = lines.map((line) => line.replace(/"[^"]*"/g, "").split(mark).length - 1)
    const least = Math.min(...counts)
    const score = least * 100 + counts[0]
    if (score > most) { most = score; best = mark }
  }
  return best
}

export function parse(source: string, mark = separator(source)) {
  const rows: string[][] = [[]]
  let value = ""
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (source[i + 1] === '"') { value += '"'; i++ }
      else quoted = false
    } else if (c === '"' && !value) quoted = true
    else if (c === mark) { rows[rows.length - 1].push(value); value = "" }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i++
      rows[rows.length - 1].push(value)
      value = ""
      rows.push([])
    } else value += c
  }
  rows[rows.length - 1].push(value)
  return rows
}

export function convert(bytes: Uint8Array): Part {
  return { markdown: table(parse(decode(bytes).replace(/^\ufeff/, ""))) }
}
