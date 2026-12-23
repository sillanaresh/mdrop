import { escapeText, plural, table, unmarked } from "./markdown"
import { ConvertProblem, type Part, type Progress } from "./types"
import type { PDFPageProxy } from "pdfjs-dist"

/*
 * A PDF holds no headings, paragraphs or tables. It only says which letters go where on the paper.
 * This works them out again from the places and the sizes of the words:
 *   1. pieces of text on one line become segments, split where the gap is wide
 *   2. columns are found by the empty strip between them, and read one after the other
 *   3. rows of short segments that line up are a table
 *   4. lines are joined into paragraphs, lists and headings by their gaps, marks and sizes
 */

interface Run { text: string; bold: boolean; italic: boolean; link: string | null }
interface Seg { x0: number; x1: number; y: number; size: number; mono: boolean; runs: Run[]; text: string }
interface Line { x0: number; x1: number; y: number; size: number; segs: Seg[]; text: string }
interface Page { height: number; segs: Seg[]; scan: string | null }
type Block =
  | { kind: "heading"; size: number; bold: boolean; text: string; y: number }
  | { kind: "text" | "item"; text: string; plain: string; y: number }
  | { kind: "table" | "code" | "scan"; text: string; y: number }

const BULLET = /^[•◦▪▫●○■□‣⁃∙·–—*-]$/
const ORDER = /^(\(?\d{1,3}[.)]|\(?[a-z][.)])$/
const LEADING_BULLET = /^([•◦▪▫●○■□‣⁃∙·]|[–—*-](?= ))\s*/
const LEADING_ORDER = /^\(?(\d{1,3})[.)]\s+(?=\S)/

const median = (values: number[]) => values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0

/** Every word in the document, to tell a word cut at the end of a line from one that has a hyphen of its own. */
let known = new Set<string>()
const WORD = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu

function join(before: string, after: string) {
  if (/\p{Ll}[-\u2010\u00ad]$/u.test(before) && /^\p{Ll}/u.test(after)) {
    const start = /[\p{L}\p{N}-]+(?=.$)/u.exec(before)?.[0] ?? ""
    const end = /^[\p{L}\p{N}-]+/u.exec(after)?.[0] ?? ""
    const whole = (start + end).toLowerCase()
    const parted = `${start}-${end}`.toLowerCase()
    return before.slice(0, -1) + (known.has(whole) || !(known.has(parted) || end.includes("-")) ? "" : "-") + after
  }
  return /[-/\u2010]$/.test(before) && /\S[-/\u2010]$/.test(before) ? before + after : `${before} ${after}`
}

function styled(runs: Run[], plainBold = false) {
  const merged: Run[] = []
  for (const run of runs) {
    const last = merged[merged.length - 1]
    if (last && (last.bold === run.bold || !run.text.trim()) && (last.italic === run.italic || !run.text.trim()) && last.link === run.link) last.text += run.text
    else merged.push({ ...run })
  }
  return merged.map((run) => {
    const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)!
    if (!body) return run.text
    const mark = /[\p{L}\p{N}]/u.test(body) ? `${run.bold && !plainBold ? "**" : ""}${run.italic ? "*" : ""}` : ""
    const shown = `${mark}${escapeText(body)}${[...mark].reverse().join("")}`
    return `${before}${run.link ? `[${shown}](${run.link})` : shown}${after}`
  }).join("")
}

/** The words of one page, as segments. */
async function segments(page: PDFPageProxy, transform: (a: number[], b: number[]) => number[]) {
  const view = page.getViewport({ scale: 1 })
  // The list of drawing steps is asked for first, because it is what loads the names of the fonts.
  const [steps, content, notes] = await Promise.all([page.getOperatorList(), page.getTextContent(), page.getAnnotations().catch(() => [])])
  const fonts = new Map<string, { bold: boolean; italic: boolean; mono: boolean }>()
  const look = (id: string) => {
    let font = fonts.get(id)
    if (!font) {
      const data = page.commonObjs.has(id) ? page.commonObjs.get(id) : null
      const name: string = data?.name ?? ""
      font = {
        bold: !!data?.bold || !!data?.black || /bold|black|heavy|semi-?bd|demi|cmbx|-medi\b/i.test(name),
        italic: !!data?.italic || /italic|oblique|cmti/i.test(name),
        mono: /mono|courier|consol|menlo|cmtt|code/i.test(name) || !!data?.isMonospace,
      }
      fonts.set(id, font)
    }
    return font
  }
  const links = (notes as { subtype?: string; url?: string; rect: number[] }[])
    .filter((note) => note.subtype === "Link" && /^(https?|mailto):/.test(note.url ?? ""))
    .map((note) => {
      const [ax, ay] = view.convertToViewportPoint(note.rect[0], note.rect[1])
      const [bx, by] = view.convertToViewportPoint(note.rect[2], note.rect[3])
      return { url: note.url!, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by) }
    })

  const bits: (Run & { x0: number; x1: number; y: number; size: number; mono: boolean })[] = []
  for (const item of content.items) {
    if (!("str" in item) || !item.str) continue
    const t = transform(view.transform, item.transform)
    const size = Math.hypot(t[2], t[3])
    // Text that stands on its side, such as a stamp in the margin, is not part of the reading.
    if (size < 1 || Math.abs(t[1]) > Math.abs(t[0]) * 0.2) continue
    if (!item.str.trim() && item.width > size * 1.1) continue
    const x0 = t[4]
    const x1 = x0 + item.width
    const middle = t[5] - size * 0.3
    const link = item.str.trim() ? links.find((l) => middle > l.y0 && middle < l.y1 && Math.min(x1, l.x1) - Math.max(x0, l.x0) > (x1 - x0) * 0.5) : undefined
    bits.push({ text: item.str, x0, x1, y: t[5], size, ...look(item.fontName), link: link?.url ?? null })
  }

  bits.sort((a, b) => a.y - b.y)
  const rows: (typeof bits)[] = []
  for (const bit of bits) {
    // Small raised marks belong to the line they sit on.
    const row = rows.slice(-4).reverse().find((r) => Math.abs(r[0].y - bit.y) < Math.max(r[0].size, bit.size) * 0.38)
    if (row) row.push(bit)
    else rows.push([bit])
  }

  const segs: Seg[] = []
  const sizes = new Map<Seg, Map<number, { letters: number; y: number }>>()
  const weigh = (seg: Seg, bit: (typeof bits)[number]) => {
    const all = sizes.get(seg) ?? sizes.set(seg, new Map()).get(seg)!
    const one = all.get(bit.size) ?? { letters: 0, y: bit.y }
    one.letters += bit.text.trim().length
    all.set(bit.size, one)
  }
  for (const row of rows) {
    row.sort((a, b) => a.x0 - b.x0)
    let now: Seg | null = null
    for (const bit of row) {
      const gap: number = now ? bit.x0 - now.x1 : 0
      const em = Math.max(bit.size, now?.size ?? 0)
      // Shadow text is printed twice in the same place.
      if (now && bit.text.trim() && gap < -em * 0.5 && now.text.endsWith(bit.text.trimEnd())) continue
      const mark = now && (BULLET.test(now.text.trim()) || ORDER.test(now.text.trim()))
      if (!now || (gap > em * 1.15 && !(mark && gap < em * 4))) {
        if (!bit.text.trim()) continue
        now = { x0: bit.x0, x1: bit.x1, y: bit.y, size: bit.size, mono: bit.mono, runs: [], text: "" }
        segs.push(now)
      } else if (gap > em * 0.12 && !/\s$/.test(now.text) && !/^\s/.test(bit.text)) {
        now.runs.push({ text: " ", bold: bit.bold, italic: bit.italic, link: null })
        now.text += " "
      }
      // 10 with a small raised 20 is ten to the power of twenty, not 1020.
      const raised = bit.size < now.size * 0.82 && bit.y < now.y - now.size * 0.18 && /^[-−+]?\d+$/.test(bit.text.trim()) && /[\p{L}\p{N})\]]$/u.test(now.text)
      const shown = raised ? `^${bit.text.trim()}` : bit.text
      now.runs.push({ text: shown, bold: bit.bold, italic: bit.italic, link: bit.link })
      now.text += shown
      now.x1 = Math.max(now.x1, bit.x1)
      weigh(now, bit)
      now.mono &&= bit.mono || !bit.text.trim()
    }
  }
  // A line is as big as most of its letters, whatever the size of the number or the mark in front of it.
  for (const [seg, all] of sizes) {
    const [size, { y }] = [...all].sort((a, b) => b[1].letters - a[1].letters)[0]
    seg.size = size
    seg.y = y
  }
  return { segs: segs.filter((seg) => seg.text.trim()), height: view.height, steps }
}

/** Lines at the top and bottom that come back on page after page: running titles and page numbers. */
function withoutMargins(pages: Page[]) {
  const key = (seg: Seg, height: number) => `${seg.text.replace(/\d+/g, "#").trim()}@${Math.round((seg.y / height) * 60)}`
  const edge = (seg: Seg, height: number) => seg.y < height * 0.11 || seg.y > height * 0.9
  const seen = new Map<string, number>()
  for (const page of pages) for (const k of new Set(page.segs.filter((s) => edge(s, page.height)).map((s) => key(s, page.height)))) seen.set(k, (seen.get(k) ?? 0) + 1)
  const often = Math.max(pages.length > 3 ? 3 : 2, pages.length * 0.4)
  for (const page of pages) {
    page.segs = page.segs.filter((seg) => {
      if (!edge(seg, page.height)) return true
      if (/^[-–— ]*(page )?\d{1,4}( ?(of|\/) ?\d{1,4})?[-–— ]*$/i.test(seg.text.trim())) return false
      return (seen.get(key(seg, page.height)) ?? 0) < often
    })
  }
}

/** Splits a page into single columns, in the order a person reads them. */
function columns(segs: Seg[], depth = 0): Seg[][] {
  const long = segs.filter((s) => s.text.length > 22)
  if (depth > 2 || long.length < 10) return [segs]
  const left = Math.min(...segs.map((s) => s.x0))
  const right = Math.max(...segs.map((s) => s.x1))
  let best = { score: 0, from: 0, to: 0 }
  for (let g = left + (right - left) * 0.2; g < right - (right - left) * 0.2; g += 1.5) {
    let l = 0, r = 0, across = 0
    for (const s of long) if (s.x1 <= g) l++; else if (s.x0 >= g) r++; else across++
    const score = Math.min(l, r) - across * 0.6
    if (score > best.score + 0.01) best = { score, from: g, to: g }
    else if (Math.abs(score - best.score) < 0.01 && g - best.to < 2) best.to = g
  }
  if (best.score < 5) return [segs]
  const gutter = (best.from + best.to) / 2
  const sides = [long.filter((s) => s.x1 <= gutter), long.filter((s) => s.x0 >= gutter)]
  // Both sides must stand next to each other, not one above the other.
  const top = Math.max(...sides.map((side) => Math.min(...side.map((s) => s.y))))
  const bottom = Math.min(...sides.map((side) => Math.max(...side.map((s) => s.y))))
  if (bottom - top < median(long.map((s) => s.size)) * 5) return [segs]

  const out: Seg[][] = []
  let a: Seg[] = [], b: Seg[] = [], full: Seg[] = []
  const flush = () => {
    if (a.length) out.push(...columns(a, depth + 1))
    if (b.length) out.push(...columns(b, depth + 1))
    a = []; b = []
  }
  const flushFull = () => { if (full.length) out.push(full); full = [] }
  for (const s of [...segs].sort((p, q) => p.y - q.y || p.x0 - q.x0)) {
    if (s.x1 > gutter + 2 && s.x0 < gutter - 2) { flush(); full.push(s); continue }
    // A short line above the columns, such as a centred author's name, belongs with the title over them.
    flushFull()
    if (s.x1 <= gutter + 2) a.push(s)
    else b.push(s)
  }
  flush(); flushFull()
  return out
}

function linesOf(segs: Seg[]): Line[] {
  const lines: Line[] = []
  for (const seg of [...segs].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(last.y - seg.y) < Math.max(last.size, seg.size) * 0.4) {
      last.segs.push(seg)
      last.segs.sort((a, b) => a.x0 - b.x0)
      last.x0 = Math.min(last.x0, seg.x0)
      last.x1 = Math.max(last.x1, seg.x1)
      last.size = Math.max(last.size, seg.size)
      last.text = last.segs.map((s) => s.text).join(" ")
    } else lines.push({ x0: seg.x0, x1: seg.x1, y: seg.y, size: seg.size, segs: [seg], text: seg.text })
  }
  return lines
}

/** Tries to read a table that starts at one line. Gives back its Markdown and the line after it. */
function tableAt(lines: Line[], from: number): { markdown: string; next: number } | null {
  if (lines[from].segs.length < 2) return null
  const spans: { x0: number; x1: number }[] = []
  const place = (seg: Seg, into: { x0: number; x1: number }[]) => into.filter((span) => seg.x0 < span.x1 - 1 && seg.x1 > span.x0 + 1)
  let next = from
  let wide = 0
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]
    const before = lines[i - 1]
    if (i > from && line.y - before.y > Math.max(line.size, before.size) * 3.4) break
    if (line.segs.length < 2) {
      // A cell that runs over two lines leaves a line with one piece in it.
      const under = place(line.segs[0], spans)
      const close = i > from && line.y - before.y < line.size * 1.7
      if (!close || under.length !== 1 || spans.indexOf(under[0]) === 0 && line.segs[0].x1 > spans[0].x1 + line.size) break
      continue
    }
    const trial = spans.map((s) => ({ ...s }))
    let clash = false
    for (const seg of line.segs) {
      const hit = place(seg, trial)
      if (hit.length > 1) { clash = true; break }
      if (hit.length) { hit[0].x0 = Math.min(hit[0].x0, seg.x0); hit[0].x1 = Math.max(hit[0].x1, seg.x1) }
      else trial.push({ x0: seg.x0, x1: seg.x1 })
    }
    if (clash) break
    spans.splice(0, spans.length, ...trial.sort((a, b) => a.x0 - b.x0))
    wide++
    next = i + 1
  }
  // Lines with one piece straight after the last row still belong to it.
  while (next < lines.length && lines[next].segs.length === 1 && lines[next].y - lines[next - 1].y < lines[next].size * 1.35 && place(lines[next].segs[0], spans).length === 1 && lines[next].x0 > spans[0].x1) next++
  if (wide < 3 || spans.length < 2) return null

  const rows: string[][] = []
  const plain: string[][] = []
  for (let i = from; i < next; i++) {
    const line = lines[i]
    const more = i > from && line.y - lines[i - 1].y < line.size * 1.45
    const starts = line.segs.some((seg) => spans.indexOf(place(seg, spans)[0]) === 0)
    const loose = median(lines.slice(from + 1, next).map((l, k) => l.y - lines[from + k].y)) > line.size * 1.6
    const wraps = more && (line.segs.length === 1 || (!starts && loose))
    if (!wraps) { rows.push(spans.map(() => "")); plain.push(spans.map(() => "")) }
    for (const seg of line.segs) {
      const at = spans.indexOf(place(seg, spans)[0])
      const row = rows.length - 1
      const bold = i === from
      rows[row][at] = rows[row][at] ? join(rows[row][at], styled(seg.runs, bold).trim()) : styled(seg.runs, bold).trim()
      plain[row][at] = `${plain[row][at]} ${seg.text}`.trim()
    }
  }
  const cells = plain.flat().filter(Boolean)
  const filled = cells.length / (plain.length * spans.length)
  const perColumn = spans.map((_, c) => median(plain.map((row) => row[c].length).filter(Boolean)))
  // Prose in columns also lines up. Its pieces are all long, and a table has short ones.
  if (filled < 0.5 || rows.length < 3 || Math.min(...perColumn) > 22 || median(cells.map((c) => c.length)) > 42) return null
  return { markdown: table(rows), next }
}

function blocksOf(segs: Seg[], body: number): Block[] {
  const lines = linesOf(segs)
  const out: Block[] = []
  const left = Math.min(...lines.map((l) => l.x0))
  const right = Math.max(...lines.map((l) => l.x1))
  const steps = lines.slice(1).map((l, i) => (l.y - lines[i].y) / Math.max(l.size, 1)).filter((s) => s > 0.8 && s < 2.4)
  const leading = Math.min(median(steps) || 1.25, 1.7)
  let before: Line | null = null
  let drop = ""

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const grid = tableAt(lines, i)
    if (grid) {
      out.push({ kind: "table", text: grid.markdown, y: line.y })
      i = grid.next - 1
      before = null
      continue
    }
    if (line.segs.every((s) => s.mono) && lines[i + 1]?.segs.every((s) => s.mono)) {
      const code: Line[] = []
      while (i < lines.length && lines[i].segs.every((s) => s.mono)) code.push(lines[i++])
      i--
      const edge = Math.min(...code.map((l) => l.x0))
      const letter = median(code.flatMap((l) => l.segs.map((s) => (s.x1 - s.x0) / s.text.length))) || line.size * 0.6
      out.push({ kind: "code", y: line.y, text: code.map((l) => l.segs.reduce((all, s) => all.padEnd(Math.round((s.x0 - edge) / letter)) + s.text, "").trimEnd()).join("\n") })
      before = null
      continue
    }

    const text = drop + line.text.replace(/(\s?[.·_]){5,}/g, " … ").replace(/\s+/g, " ").trim()
    const runs = drop ? [{ ...line.segs[0].runs[0], text: drop }, ...line.segs[0].runs] : line.segs[0].runs
    const all = [...runs, ...line.segs.slice(1).flatMap((s) => [{ text: " ", bold: false, italic: false, link: null }, ...s.runs])]
    drop = ""
    // A footnote's mark stands a little above the note it belongs to.
    if (text.length < 3 && !/\p{L}/u.test(text) && lines[i + 1] && lines[i + 1].y - line.y < body && lines[i + 1].x0 > line.x0) { drop = `${text} `; continue }
    // The big first letter of a chapter is part of the word after it.
    if (text.length === 1 && line.size > body * 1.8 && /\p{L}/u.test(text)) { drop = text; continue }

    const bold = all.every((r) => r.bold || !r.text.trim())
    const gap = before ? (line.y - before.y) / line.size : 99
    const last = out[out.length - 1]
    const words = styled(all).replace(/(\s?(\\?[.·_])){5,}/g, " … ").replace(/\s+/g, " ").trim()

    const big = line.size > body * 1.12 && text.length < 220
    const after = lines[i + 1]
    const short = text.length < 90 && !/[.,;:]$/.test(text) && /\p{L}/u.test(text) && !LEADING_BULLET.test(text)
    const alone = !before || gap > leading * 1.12 || last?.kind !== "text"
    const label = bold && !big && line.size > body * 0.92 && short && alone && !!after && !after.segs.every((s) => s.runs.every((r) => r.bold || !r.text.trim()))
    if (big || label) {
      if (last?.kind === "heading" && before && Math.abs(last.size - line.size) < 0.6 && last.bold === label && gap < 1.75) last.text = join(last.text, styled(all, true).trim())
      else out.push({ kind: "heading", size: line.size, bold: label, text: styled(all, true).replace(/\s+/g, " ").trim(), y: line.y })
      before = line
      continue
    }

    const order = LEADING_ORDER.exec(text)
    if (LEADING_BULLET.test(text) || (order && (last?.kind !== "text" || gap > leading * 1.2 || order[1] === "1"))) {
      const depth = Math.min(Math.max(Math.round((line.x0 - left) / (body * 1.8)), 0), 3)
      const base = out.length && last?.kind === "item" ? depth : 0
      const mark = order ? `${order[1]}.` : "-"
      const rest = words.replace(/^[*]*(\\?[•◦▪▫●○■□‣⁃∙·–—*-]|\(?\d{1,3}[.)])[*]*\s*/, "")
      out.push({ kind: "item", text: `${"   ".repeat(base)}${mark} ${rest}`, plain: text, y: line.y })
      before = line
      continue
    }

    const sameSize = !!before && Math.abs(before.size - line.size) < body * 0.12
    const ended = !!before && before.x1 < right - (right - left) * 0.22 && /[.:!?”"]$/.test(before.text.trim())
    const indented = !!before && line.x0 > before.x0 + body * 0.8 && line.x0 < before.x0 + body * 4 && /[.:!?”"]$/.test(before.text.trim())
    if (before && gap < leading * 1.28 && sameSize && (last?.kind === "text" ? !ended && !indented : last?.kind === "item" && line.x0 >= before.x0 - 1 && !(ended && line.x0 < before.x0 + 2))) {
      last.text = join(last.text, words)
      if ("plain" in last) last.plain = join(last.plain, text)
    } else out.push({ kind: "text", text: words, plain: text, y: line.y })
    before = line
  }
  return out
}

/** `**one** **two**` on two lines of the same paragraph is one bold phrase. */
const mend = (text: string) => text.replace(/(?<=[^\s*])(\*{1,3}) \1(?=[^\s*])/g, " ")

export async function convert(bytes: Uint8Array, progress: Progress): Promise<Part> {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const files = `/vendor/pdf-${pdf.version}`
  pdf.GlobalWorkerOptions.workerSrc = `${files}/pdf.worker.min.mjs`
  const task = pdf.getDocument({
    data: bytes,
    cMapUrl: `${files}/cmaps/`,
    standardFontDataUrl: `${files}/standard_fonts/`,
    wasmUrl: `${files}/wasm/`,
    // Asks for the names of the fonts, which say what is bold.
    fontExtraProperties: true,
  })
  const doc = await task.promise.catch((error: { name?: string }) => {
    throw new ConvertProblem(error?.name === "PasswordException" ? "locked" : "unreadable")
  })

  try {
    const pages: Page[] = []
    let scans = 0
    let pictures = 0
    for (let n = 1; n <= doc.numPages; n++) {
      if (doc.numPages > 4) progress(`Page ${n} of ${doc.numPages}`)
      const page = await doc.getPage(n)
      const { segs, height, steps } = await segments(page, pdf.Util.transform)
      const drawn = steps.fnArray.filter((op) => op === pdf.OPS.paintImageXObject || op === pdf.OPS.paintInlineImageXObject).length
      let scan: string | null = null
      if (drawn && segs.reduce((sum, s) => sum + s.text.length, 0) < 24) {
        // A page that is only a picture was scanned, so its words are read from the picture.
        const { read } = await import("./image")
        const base = page.getViewport({ scale: 1 })
        const view = page.getViewport({ scale: Math.min(2400 / Math.max(base.width, base.height), 4) })
        const canvas = document.createElement("canvas")
        canvas.width = Math.round(view.width)
        canvas.height = Math.round(view.height)
        await page.render({ canvas, viewport: view }).promise
        scan = await read(canvas, (step) => progress(doc.numPages > 1 ? `Page ${n} of ${doc.numPages} is a scan. ${step}` : step))
        canvas.width = 0
        scans++
      } else pictures += drawn
      pages.push({ segs, height, scan })
      page.cleanup()
    }
    if (!scans) withoutMargins(pages)

    // The size most of the letters have is the size of the running text.
    const letters = new Map<number, number>()
    for (const page of pages) for (const seg of page.segs) {
      const size = Math.round(seg.size * 2) / 2
      letters.set(size, (letters.get(size) ?? 0) + seg.text.length)
    }
    const body = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10
    known = new Set(pages.flatMap((page) => page.segs.flatMap((seg) => (seg.text.replace(/[-\u2010]\s*$/, "- ").match(WORD) ?? []).slice(0, /[-\u2010]\s*$/.test(seg.text) ? -1 : undefined))).map((word) => word.toLowerCase()))

    const blocks: Block[] = []
    let title: string | null = null
    let largest = Infinity
    for (const page of pages) {
      if (page.scan !== null) { if (page.scan) blocks.push({ kind: "scan", text: page.scan, y: 0 }); continue }
      const fresh = columns(page.segs).filter((c) => c.length).map((c) => blocksOf(c, body))
      for (const list of fresh) {
        // A sentence that runs on in the next column or page is one paragraph.
        const last = blocks[blocks.length - 1]
        const next = list[0]
        if (last && next && (last.kind === "text" || last.kind === "item") && next.kind === "text" && !/[.:!?”"]$/.test(last.plain) && /^[\p{Ll}(]/u.test(next.plain)) {
          Object.assign(last, { text: join(last.text, next.text), plain: join(last.plain, next.plain) })
          list.shift()
        }
        blocks.push(...list)
      }
      // The document's title is the largest line on its first page.
      if (page === pages[0]) {
        const big = blocks.flatMap((b) => (b.kind === "heading" && !b.bold ? [b] : [])).sort((a, b) => b.size - a.size)[0]
        if (big) { title = big.text; largest = big.size }
      }
    }

    // The biggest letters are the first level, the next size the second. Bold lines come below them.
    const sizes: number[] = []
    for (const size of blocks.flatMap((b) => (b.kind === "heading" && !b.bold ? [Math.min(b.size, largest)] : [])).sort((a, b) => b - a)) if (!sizes.length || size < sizes[sizes.length - 1] * 0.94) sizes.push(size)
    const bySize = (b: { size: number; bold: boolean }) => (b.bold ? Math.max(sizes.length, 1) + 1 : sizes.findIndex((s) => b.size >= s * 0.94) + 1)
    // Numbered headings say their level themselves: 3 is above 3.2, which is above 3.2.1.
    const depth = (text: string) => /^(\d{1,2}(?:\.\d{1,2})*)\.?\s+\p{Lu}/u.exec(text)?.[1].split(".").length ?? 0
    const chapters = blocks.flatMap((b) => (b.kind === "heading" && depth(b.text) === 1 ? [bySize(b)] : []))
    const level = (b: { size: number; bold: boolean; text: string }) => Math.min(depth(b.text) && chapters.length ? median(chapters) + depth(b.text) - 1 : bySize(b), 6)

    let out = ""
    let kind = ""
    for (const block of blocks) {
      const text =
        block.kind === "heading" ? `${"#".repeat(level(block))} ${mend(block.text)}`
        : block.kind === "code" ? `\`\`\`\n${block.text}\n\`\`\``
        : block.kind === "text" ? mend(block.text).replace(/^([#>+]|\d+(?=[.)] ))/, "\\$1").replace(/^\\(\d+)([.)])/, "$1\\$2")
        : mend(block.text)
      out += `${out ? (kind === "item" && block.kind === "item" ? "\n" : "\n\n") : ""}${text}`
      kind = block.kind
    }
    const meta = await doc.getMetadata().catch(() => null)
    const named = (meta?.info as { Title?: string } | undefined)?.Title?.trim()
    const notes: string[] = []
    if (scans) notes.push(`${scans === doc.numPages ? (scans === 1 ? "The page is a scan" : `All ${scans} pages are scans`) : `${plural(scans, "page")} ${scans === 1 ? "is a scan" : "are scans"}`}, so the words were read from the picture. Check names and numbers. It reads English best.`)
    if (pictures) notes.push("Its pictures were left out, because Markdown holds only text.")
    if (scans && !out.trim()) throw new ConvertProblem("no_words")
    return { markdown: out, title: title ? unmarked(title) : named && !/\.\w{2,4}$|^untitled|^microsoft word/i.test(named) ? named : null, notes }
  } finally {
    await task.destroy()
  }
}
