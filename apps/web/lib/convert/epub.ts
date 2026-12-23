import { markdownOf } from "./html"
import { plural } from "./markdown"
import { all, first, open, resolve, text, xml } from "./zip"
import { ConvertProblem, type Part } from "./types"

export async function convert(bytes: Uint8Array): Promise<Part> {
  const files = await open(bytes, (name) => /\.(xml|opf|x?html?)$/i.test(name))
  if (files["META-INF/encryption.xml"] && files["META-INF/rights.xml"]) throw new ConvertProblem("locked")
  const root = first(xml(files, "META-INF/container.xml"), "rootfile")?.getAttribute("full-path")
  const book = root ? xml(files, root) : null
  if (!root || !book) throw new ConvertProblem("unreadable")
  const folder = root.slice(0, root.lastIndexOf("/") + 1)
  const items = new Map(all(first(book, "manifest"), "item").map((item) => [item.getAttribute("id"), item]))
  const title = first(book, "title")?.textContent?.trim() || null
  const author = first(book, "creator")?.textContent?.trim()
  const out: string[] = title ? [`# ${title}`, ...(author ? [`*${author}*`] : [])] : []
  let left = 0
  for (const entry of all(first(book, "spine"), "itemref")) {
    const item = items.get(entry.getAttribute("idref"))
    if (!item || /\bnav\b/.test(item.getAttribute("properties") ?? "")) continue
    const source = text(files, resolve(folder, decodeURIComponent(item.getAttribute("href") ?? "")))
    if (!source) continue
    const doc = new DOMParser().parseFromString(source, "text/html")
    left += doc.querySelectorAll("img, svg").length
    const { markdown } = markdownOf(doc)
    // The book's name is the first heading, so its chapters sit one level below.
    if (markdown) out.push(title ? markdown.replace(/^(#{1,5}) /gm, "#$1 ") : markdown)
  }
  return {
    markdown: out.join("\n\n"),
    title,
    notes: left ? [`${plural(left, "picture")} ${left === 1 ? "was" : "were"} left out, because Markdown holds only text.`] : [],
  }
}
