import { table } from "./markdown"
import { all, attr, first, kids, open, relations, xml } from "./zip"
import type { Part } from "./types"

/** The number formats every spreadsheet knows without writing them down. */
const BUILT_IN: Record<number, string> = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%",
  14: "yyyy-mm-dd", 15: "yyyy-mm-dd", 16: "yyyy-mm-dd", 17: "yyyy-mm", 18: "h:mm", 19: "h:mm:ss", 20: "h:mm", 21: "h:mm:ss", 22: "yyyy-mm-dd h:mm",
  37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 45: "h:mm:ss", 46: "h:mm:ss", 47: "h:mm:ss",
}

function column(reference: string) {
  let n = 0
  for (const c of reference) {
    const code = c.charCodeAt(0)
    if (code < 65 || code > 90) break
    n = n * 26 + code - 64
  }
  return n - 1
}

/** A spreadsheet keeps a date as the number of days since 1900, or since 1904 in old Mac files. */
function date(days: number, format: string, from1904: boolean) {
  const whole = new Date(Math.round((days + (from1904 ? 1462 : 0) - 25569) * 86400) * 1000)
  if (Number.isNaN(whole.getTime())) return String(days)
  const iso = whole.toISOString()
  const hasDay = /[dy]/i.test(format)
  const hasTime = /h/i.test(format)
  const time = /s/i.test(format) ? iso.slice(11, 19) : iso.slice(11, 16)
  const day = /d/i.test(format) ? iso.slice(0, 10) : /m/i.test(format) ? iso.slice(0, 7) : iso.slice(0, 4)
  return hasDay && hasTime ? `${day} ${time}` : hasDay ? day : time
}

/** Shows a number the way the sheet shows it: its currency, its percent sign and its decimals. */
function number(raw: string, format: string, from1904: boolean) {
  const value = Number(raw)
  if (raw === "" || !Number.isFinite(value)) return raw
  const parts = format.split(";")
  let shape = value < 0 && parts[1] ? parts[1] : parts[0]
  const bare = shape.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "")
  if (/[ydh]/i.test(bare) || /m.*s/i.test(bare)) return date(value, bare, from1904)
  // Adding up decimals leaves crumbs such as 0.30000000000000004.
  const plain = String(Number(value.toPrecision(15)))
  if (!/[0#]/.test(bare) || /E[+-]/i.test(bare) || /\?/.test(bare)) return plain
  shape = shape.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]/g, "").replace(/_.|\*./g, "")
  const literal = (piece: string) => piece.replace(/"([^"]*)"/g, "$1").replace(/\\(.)/g, "$1").replace(/%/g, "")
  const digits = /[0#][0#,.]*/.exec(shape.replace(/"[^"]*"/g, (m) => " ".repeat(m.length)))
  if (!digits) return plain
  const percent = bare.includes("%")
  const decimals = (digits[0].split(".")[1]?.match(/[0#]/g) ?? []).length
  const least = (digits[0].split(".")[1]?.match(/0/g) ?? []).length
  const thousands = /[0#],[0#]/.test(digits[0])
  const size = Math.abs(value) * (percent ? 100 : 1)
  const shown = size.toLocaleString("en", { minimumFractionDigits: least, maximumFractionDigits: decimals, useGrouping: thousands })
  const before = literal(shape.slice(0, digits.index)).trimStart()
  const after = literal(shape.slice(digits.index + digits[0].length)).trimEnd()
  const minus = value < 0 && !(parts[1] && /[(-]/.test(before)) ? "-" : ""
  return `${minus}${before}${shown}${percent ? "%" : ""}${after}`
}

export async function convert(bytes: Uint8Array): Promise<Part> {
  const files = await open(bytes, (name) => /^xl\/(workbook|styles|sharedStrings|worksheets\/[^/]+)\.xml$|\.rels$/i.test(name))
  const book = xml(files, "xl/workbook.xml")
  const links = relations(files, "xl/workbook.xml")
  const from1904 = /^(1|true)$/.test(first(book, "workbookPr")?.getAttribute("date1904") ?? "")

  // Text with the phonetic guides Japanese sheets carry left out.
  const words = (node: Element) =>
    all(node, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent ?? "").join("")
  const shared = all(xml(files, "xl/sharedStrings.xml"), "si").map(words)

  const styles = xml(files, "xl/styles.xml")
  const custom = new Map(all(first(styles, "numFmts"), "numFmt").map((n) => [Number(n.getAttribute("numFmtId")), n.getAttribute("formatCode") ?? ""]))
  const formats = kids(first(styles, "cellXfs"), "xf").map((xf) => {
    const id = Number(xf.getAttribute("numFmtId") ?? 0)
    return custom.get(id) ?? BUILT_IN[id] ?? ""
  })

  const out: string[] = []
  let hidden = 0
  const sheets = all(first(book, "sheets"), "sheet")
  for (const sheet of sheets) {
    const file = links.get(attr(sheet, "id") ?? "")?.target
    const page = file ? xml(files, file) : null
    const rows: string[][] = []
    for (const row of all(first(page, "sheetData"), "row")) {
      const values: string[] = []
      for (const c of kids(row, "c")) {
        const at = column(c.getAttribute("r") ?? "")
        const place = at >= 0 ? at : values.length
        while (values.length < place) values.push("")
        const type = c.getAttribute("t")
        const raw = kids(c, "v")[0]?.textContent ?? ""
        values[place] =
          type === "s" ? shared[Number(raw)] ?? ""
          : type === "inlineStr" ? words(c)
          : type === "b" ? (raw === "1" ? "TRUE" : "FALSE")
          : type === "str" || type === "e" ? raw
          : number(raw, formats[Number(c.getAttribute("s") ?? 0)] ?? "", from1904)
      }
      rows.push(values)
    }
    const body = table(rows)
    if (!body) continue
    const isHidden = /hidden/i.test(sheet.getAttribute("state") ?? "")
    if (isHidden) hidden++
    out.push(`## ${sheet.getAttribute("name") ?? "Sheet"}${isHidden ? " (hidden)" : ""}`, body)
  }
  return {
    markdown: out.join("\n\n"),
    notes: hidden ? [hidden === 1 ? "One sheet is hidden in the file. It is included here." : `${hidden} sheets are hidden in the file. They are included here.`] : [],
  }
}
