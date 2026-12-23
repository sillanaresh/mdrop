import { escapeText, plural, table } from "./markdown"
import { all, attr, first, kids, open, relations, xml, type Files } from "./zip"
import type { Part } from "./types"

type Links = ReturnType<typeof relations>

/** One paragraph's words, with bold, italics and links kept. */
function line(p: Element, links: Links, plain = false) {
  let out = ""
  for (const node of kids(p)) {
    if (node.localName === "br") out += "\n"
    if (node.localName !== "r" && node.localName !== "fld") continue
    const words = first(node, "t")?.textContent ?? ""
    if (!words.trim() || plain) { out += words; continue }
    const look = kids(node, "rPr")[0]
    const mark = `${/^(1|true)$/.test(look?.getAttribute("b") ?? "") ? "**" : ""}${/^(1|true)$/.test(look?.getAttribute("i") ?? "") ? "*" : ""}`
    const to = links.get(attr(first(look, "hlinkClick"), "id") ?? "")
    const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(words)!
    let shown = `${mark}${escapeText(body)}${[...mark].reverse().join("")}`
    if (to?.external && /^(https?|mailto):/.test(to.target)) shown = `[${shown}](${to.target})`
    out += `${before}${shown}${after}`
  }
  return out.replace(/(\*{1,3})( *)\1(?=\S)/g, "$2").trim()
}

function paragraphs(body: Element | undefined, links: Links, isList: boolean) {
  const lines = kids(body, "p").map((p) => {
    const look = kids(p, "pPr")[0]
    const none = !!first(look, "buNone")
    const numbered = !!first(look, "buAutoNum")
    const marked = numbered || !!first(look, "buChar") || (isList && !none)
    return { words: line(p, links), level: Number(look?.getAttribute("lvl") ?? 0), marked, numbered }
  }).filter((p) => p.words)
  // One line on its own in a list box is a sentence, not a list.
  const list = lines.filter((p) => p.marked).length > 1
  let out = ""
  let count = 0
  lines.forEach((p, i) => {
    const item = list && p.marked
    count = item && p.numbered && p.level === 0 ? count + 1 : item && p.level > 0 ? count : 0
    const mark = p.numbered && p.level === 0 ? `${count}. ` : "- "
    const before = i && !(item && list && lines[i - 1].marked) ? "\n\n" : i ? "\n" : ""
    out += item
      ? `${before}${"  ".repeat(p.level)}${mark}${p.words.replace(/\n/g, " ")}`
      : `${before}${p.words.replace(/\n/g, "  \n")}`
  })
  return out
}

/** A chart keeps the numbers it was drawn from, so it becomes a table of them. */
function chart(files: Files, file: string) {
  const page = xml(files, file)
  const title = all(first(first(page, "chart"), "title"), "t").map((t) => t.textContent).join("").trim()
  const values = (node: Element | undefined) => {
    const out: string[] = []
    for (const point of all(node, "pt")) out[Number(point.getAttribute("idx") ?? out.length)] = first(point, "v")?.textContent ?? ""
    return Array.from(out, (value) => value ?? "")
  }
  const series = all(page, "ser")
  if (!series.length) return ""
  const names = values(first(series[0], "cat") ?? first(series[0], "xVal"))
  const columns = series.map((s) => ({ name: values(first(s, "tx"))[0] ?? "", values: values(first(s, "val") ?? first(s, "yVal")) }))
  const length = Math.max(names.length, ...columns.map((c) => c.values.length))
  const rows = Array.from({ length }, (_, i) => [names[i] ?? String(i + 1), ...columns.map((c) => c.values[i] ?? "")])
  return `${title ? `**Chart: ${escapeText(title)}**` : "**Chart**"}\n\n${table([["", ...columns.map((c) => c.name)], ...rows])}`
}

export async function convert(bytes: Uint8Array): Promise<Part> {
  const files = await open(bytes, (name) => /^ppt\/(presentation|slides\/[^/]+|notesSlides\/[^/]+|charts\/chart[^/]*)\.xml$|\.rels$/i.test(name))
  const deck = xml(files, "ppt/presentation.xml")
  const links = relations(files, "ppt/presentation.xml")
  const slides = all(first(deck, "sldIdLst"), "sldId").map((node) => links.get(attr(node, "id") ?? "")?.target).filter((name) => !!name) as string[]
  const out: string[] = []
  let left = 0
  let title: string | null = null

  slides.forEach((name, index) => {
    const page = xml(files, name)
    const to = relations(files, name)
    const tree = first(page, "spTree")
    let heading = ""
    const blocks: { x: number; y: number; body: string }[] = []

    const visit = (node: Element, x = 0, y = 0) => {
      const off = first(node, "off")
      const at = { x: Number(off?.getAttribute("x") ?? x), y: Number(off?.getAttribute("y") ?? (y || index)) }
      if (node.localName === "grpSp") {
        // What is grouped stays together, at the place of the group.
        for (const child of kids(node)) if (/^(sp|grpSp|graphicFrame|pic)$/.test(child.localName)) {
          const from = blocks.length
          visit(child, at.x, at.y)
          for (const block of blocks.slice(from)) Object.assign(block, at)
        }
      } else if (node.localName === "sp") {
        const holder = first(node, "ph")
        const type = holder?.getAttribute("type") ?? (holder ? "body" : "")
        if (/^(sldNum|dt|ftr|hdr)$/.test(type)) return
        const body = first(node, "txBody")
        if ((type === "title" || type === "ctrTitle") && !heading) {
          heading = kids(body, "p").map((p) => line(p, to, true)).filter(Boolean).join(" ").replace(/\s+/g, " ")
          return
        }
        const words = paragraphs(body, to, type === "body")
        if (words) blocks.push({ ...at, body: words })
      } else if (node.localName === "graphicFrame") {
        const grid = first(node, "tbl")
        if (grid) blocks.push({ ...at, body: table(all(grid, "tr").map((row) => kids(row, "tc").map((c) => all(c, "p").map((p) => line(p, to)).filter(Boolean).join("\n")))) })
        const drawn = to.get(attr(first(node, "chart"), "id") ?? "")
        if (drawn) blocks.push({ ...at, body: chart(files, drawn.target) })
      } else if (node.localName === "pic") {
        left++
        const says = first(node, "cNvPr")?.getAttribute("descr")?.replace(/\s+/g, " ").replace(/Description automatically generated.*/i, "").trim()
        if (says) blocks.push({ ...at, body: `(Picture: ${escapeText(says)})` })
      }
    }
    for (const node of kids(tree)) visit(node)
    // Top to bottom, then left to right. Things within half an inch of each other share a row.
    const row = 457200
    blocks.sort((a, b) => (Math.abs(a.y - b.y) > row ? a.y - b.y : a.x - b.x))

    title ??= heading || null
    out.push(`## ${index + 1}. ${heading ? escapeText(heading) : "Slide"}`, ...blocks.map((b) => b.body).filter(Boolean))
    const notes = Array.from(to.values()).find((link) => /notesSlide$/.test(link.type))?.target
    if (notes) {
      const spoken = all(xml(files, notes), "sp").filter((sp) => first(sp, "ph")?.getAttribute("type") === "body")
        .map((sp) => paragraphs(first(sp, "txBody"), relations(files, notes), false)).filter(Boolean).join("\n\n")
      if (spoken) out.push(`> **Speaker notes:** ${spoken.replace(/\n/g, "\n> ")}`)
    }
  })
  return {
    markdown: out.join("\n\n"),
    title,
    notes: left ? [`${plural(left, "picture")} ${left === 1 ? "was" : "were"} left out, because Markdown holds only text.`] : [],
  }
}
