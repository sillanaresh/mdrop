"use client"

import { useCallback, useSyncExternalStore } from "react"
import { countWords } from "@/lib/convert/markdown"
import type { Converted, Format } from "@/lib/convert/types"

/** What is kept on this device. The names of the fields are those of MDrop's first version. */
export interface HistoryEntry {
  id: string
  filename: string
  title: string | null
  format: string
  word_count: number
  char_count: number
  processing_time_ms: number
  markdown: string
  convertedAt: number
}

const KEY = "mdrop_history"
const MOST = 10
/** The browser gives a site about 5 MB. A book would push everything else out. */
const LONGEST = 400_000
const NONE: HistoryEntry[] = []

let entries: HistoryEntry[] | null = null
const listeners = new Set<() => void>()

function read() {
  if (entries) return entries
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    entries = Array.isArray(saved) ? saved : []
  } catch {
    entries = []
  }
  return entries
}

function write(next: HistoryEntry[]) {
  entries = next
  // When the space is full, the oldest go first.
  for (let keep = next; ; keep = keep.slice(0, -1)) {
    try {
      if (keep.length) localStorage.setItem(KEY, JSON.stringify(keep))
      else localStorage.removeItem(KEY)
      break
    } catch {
      if (!keep.length) break
    }
  }
  listeners.forEach((tell) => tell())
}

export function useHistory() {
  const history = useSyncExternalStore((tell) => { listeners.add(tell); return () => { listeners.delete(tell) } }, read, () => NONE)
  const remember = useCallback((doc: Converted) => {
    if (doc.markdown.length > LONGEST) return
    const entry: HistoryEntry = {
      id: Math.random().toString(36).slice(2) + Date.now().toString(36),
      filename: doc.name, title: doc.title, format: doc.format, markdown: doc.markdown,
      word_count: countWords(doc.markdown), char_count: doc.markdown.length, processing_time_ms: doc.ms, convertedAt: Date.now(),
    }
    write([entry, ...read().filter((old) => old.markdown !== doc.markdown)].slice(0, MOST))
  }, [])
  const forget = useCallback(() => write([]), [])
  return { history, remember, forget }
}

/** The first version had other names for web pages. */
export function fromHistory(entry: HistoryEntry): Converted {
  const old: Record<string, Format> = { url: "page", wikipedia: "page", youtube: "page" }
  return { markdown: entry.markdown, title: entry.title, name: entry.filename, format: old[entry.format] ?? (entry.format as Format), ms: entry.processing_time_ms ?? 0, notes: [] }
}
