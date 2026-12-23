import TurndownService from "turndown"
import { escapeText, plural, table, tidy } from "./markdown"
import type { Part } from "./types"

function make() {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
    hr: "---",
  })

  service.addRule("item", {
    filter: "li",
    replacement: (content, node) => {
      const list = node.parentElement
      const numbered = list?.nodeName === "OL"
      const place = list ? Array.from(list.children).indexOf(node as Element) : 0
      const mark = numbered ? `${Number(list?.getAttribute("start") ?? 1) + place}. ` : "- "
      const body = content.replace(/^\s+|\s+$/g, "").replace(/\n{2,}(?=\s*(-|\d+\.) )/g, "\n").replace(/\n/g, `\n${" ".repeat(mark.length)}`)
      return `${mark}${body.replace(/^ +$/gm, "")}${node.nextSibling ? "\n" : ""}`
    },
  })

  service.addRule("struck", { filter: ["del", "s"], replacement: (content) => (content.trim() ? `~~${content}~~` : "") })

  service.addRule("code", {
    filter: (node) => node.nodeName === "PRE",
    replacement: (_, node) => {
      const source = (node.textContent ?? "").replace(/\n+$/, "")
      const inner = (node as Element).querySelector("code")
      const language = /(?:language|lang)-([\w+-]+)/.exec(`${(node as Element).className} ${inner?.className ?? ""}`)?.[1] ?? ""
      const fence = source.includes("```") ? "````" : "```"
      return `\n\n${fence}${language}\n${source}\n${fence}\n\n`
    },
  })

  // Every table becomes a Markdown table, also one without a header row.
  service.addRule("table", {
    filter: "table",
    replacement: (content, node) => {
      const element = node as HTMLTableElement
      const rows = Array.from(element.querySelectorAll("tr")).filter((row) => row.closest("table") === element)
      const layout = element.querySelector("table") || rows.every((row) => row.children.length < 2)
      if (layout) return `\n\n${content}\n\n`
      const open: number[] = []
      const values = rows.map((row) => {
        const line: string[] = []
        const skip = () => { while (open[line.length] > 0) { open[line.length]--; line.push("") } }
        for (const box of Array.from(row.children)) {
          skip()
          const wide = Math.min(Number(box.getAttribute("colspan")) || 1, 50)
          const tall = Number(box.getAttribute("rowspan")) || 1
          const inner = service.turndown((box as HTMLElement).innerHTML).replace(/\n{2,}/g, "\n")
          for (let i = 0; i < wide; i++) {
            if (tall > 1) open[line.length] = tall - 1
            line.push(i ? "" : inner)
          }
        }
        skip()
        return line
      })
      const caption = element.querySelector("caption")?.textContent?.trim()
      return `\n\n${caption ? `**${caption}**\n\n` : ""}${table(values)}\n\n`
    },
  })
  service.addRule("rows", { filter: ["tr", "td", "th"], replacement: (content) => (content.trim() ? `${content.trim()}\n\n` : "") })
  service.addRule("caption", { filter: "caption", replacement: () => "" })
  service.remove(["script", "style", "noscript", "iframe", "form", "button", "nav", "template"] as (keyof HTMLElementTagNameMap)[])
  return service
}

let service: TurndownService | undefined

/** Turns HTML into Markdown. Links and pictures are made absolute when the page's address is known. */
export function markdownOf(root: string | Document | Element, address?: string): Part {
  service ??= make()
  const doc = typeof root === "string" ? new DOMParser().parseFromString(root, "text/html") : null
  const from = doc ? doc.body : root instanceof Document ? root.body : (root as Element)
  const body = from.cloneNode(true) as Element
  let left = 0

  const absolute = (value: string | null) => {
    if (!value) return null
    try {
      const url = new URL(value, address)
      return /^(https?|mailto|tel):$/.test(url.protocol) ? url.href : null
    } catch {
      return null
    }
  }
  for (const link of Array.from(body.querySelectorAll("a"))) {
    const href = link.getAttribute("href")
    const to = href?.startsWith("#") ? null : absolute(href)
    link.removeAttribute("title")
    if (to && link.textContent?.trim()) link.setAttribute("href", to)
    else link.replaceWith(...Array.from(link.childNodes))
  }
  for (const image of Array.from(body.querySelectorAll("img, svg, picture source"))) {
    if (image.nodeName.toLowerCase() !== "img") { image.remove(); continue }
    const alt = image.getAttribute("alt")?.trim()
    const src = absolute(image.getAttribute("src") ?? image.getAttribute("data-src"))
    // On a web page, a picture without a description is decoration.
    if (address && (!src || !alt)) image.remove()
    else if (address) image.setAttribute("src", src!)
    else {
      left++
      image.replaceWith(...(alt ? [body.ownerDocument.createTextNode(`(Picture: ${alt})`)] : []))
    }
  }

  return {
    markdown: tidy(service.turndown(body.innerHTML)),
    title: doc?.title.trim() || null,
    notes: left ? [`${plural(left, "picture")} ${left === 1 ? "was" : "were"} left out, because Markdown holds only text.`] : [],
  }
}

export function convert(bytes: Uint8Array): Part {
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 2048))
  const charset = /charset=["']?([\w-]+)/i.exec(head)?.[1] ?? "utf-8"
  let source: string
  try {
    source = new TextDecoder(charset).decode(bytes)
  } catch {
    source = new TextDecoder().decode(bytes)
  }
  return markdownOf(source)
}

/** The article itself, without the menus and sidebars around it. */
export async function article(source: string, address: string): Promise<Part> {
  const { Readability, isProbablyReaderable } = await import("@mozilla/readability")
  const doc = new DOMParser().parseFromString(source, "text/html")
  // Addresses in the page are relative to the page, not to this site.
  for (const [tag, name] of [["a", "href"], ["img", "src"], ["img", "data-src"]]) {
    for (const node of Array.from(doc.querySelectorAll(`${tag}[${name}]:not([${name}^="#"])`))) {
      const value = node.getAttribute(name) ?? ""
      if (URL.canParse(value, address)) node.setAttribute(name, new URL(value, address).href)
    }
  }
  const named = doc.querySelector('meta[property="og:title"]')?.getAttribute("content")?.trim() || doc.title.trim()
  const top = doc.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim()
  // The page's own heading is the title without the name of the site behind it.
  let title = top && (!named || named.includes(top)) ? top : named || top || null
  // Marks that only make sense on the page itself, such as Wikipedia's edit links.
  for (const node of Array.from(doc.querySelectorAll(".mw-editsection, .mw-jump-link, .noprint, .navbox, .sr-only, .visually-hidden, [hidden], [aria-hidden=true]"))) node.remove()
  const whole = () => {
    for (const node of Array.from(doc.querySelectorAll("header, footer, aside"))) node.remove()
    return markdownOf(doc, address)
  }
  const main = isProbablyReaderable(doc) ? new Readability(doc.cloneNode(true) as Document, { keepClasses: true }).parse() : null
  const part = main?.content ? markdownOf(main.content, address) : whole()
  if (top && /^#+ (.*)/.exec(part.markdown)?.[1].trim() === escapeText(top)) title = top
  const heading = title ? escapeText(title) : ""
  const body = heading && part.markdown.replace(/^#+ (.*)\n+/, (line, words) => (words.trim() === heading ? "" : line))
  const start = !heading || part.markdown.startsWith("# ") && body === part.markdown ? part.markdown : `# ${heading}\n\n${body}`
  return { ...part, title, markdown: part.markdown && `${start}\n\nSource: <${address}>` }
}
