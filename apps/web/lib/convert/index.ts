import { firstHeading, tidy } from "./markdown"
import { formatOf } from "./formats"
import { ConvertProblem, type Converted, type Format, type Part, type Progress } from "./types"

export * from "./types"

/** Everything is held in memory, so there is a limit, but no server to be kind to. */
export const MOST_BYTES = 100 * 1024 * 1024

const stem = (name: string) => name.replace(/\.[^.]+$/, "")

async function run(format: Format, bytes: Uint8Array, file: Blob, progress: Progress): Promise<Part> {
  // Each converter is downloaded the first time a file needs it.
  switch (format) {
    case "pdf": return (await import("./pdf")).convert(bytes, progress)
    case "docx": return (await import("./docx")).convert(bytes)
    case "pptx": return (await import("./pptx")).convert(bytes)
    case "xlsx": return (await import("./xlsx")).convert(bytes)
    case "csv": return (await import("./csv")).convert(bytes)
    case "html": return (await import("./html")).convert(bytes)
    case "epub": return (await import("./epub")).convert(bytes)
    case "image": return (await import("./image")).convert(file, progress)
    default: throw new ConvertProblem("unsupported")
  }
}

/** Converts a file on this device. Nothing is sent anywhere. */
export async function convertFile(file: File, progress: Progress): Promise<Converted> {
  const format = formatOf(file.name, file.type)
  if (format === "old_office") throw new ConvertProblem("old_office")
  if (!format) throw new ConvertProblem("unsupported")
  if (!file.size) throw new ConvertProblem("empty")
  if (file.size > MOST_BYTES) throw new ConvertProblem("too_large")
  const start = performance.now()
  let part: Part
  try {
    part = await run(format, new Uint8Array(await file.arrayBuffer()), file, progress)
  } catch (error) {
    if (error instanceof ConvertProblem || (error as Error)?.name === "Stopped") throw error
    // The converter itself could not be downloaded.
    if (/chunk|dynamically imported|import/i.test(String((error as Error)?.message)) && navigator.onLine === false) throw new ConvertProblem("offline")
    console.error(error)
    throw new ConvertProblem("unreadable")
  }
  const markdown = tidy(part.markdown)
  if (!markdown) throw new ConvertProblem("no_words")
  return { markdown, title: part.title || firstHeading(markdown) || stem(file.name), name: file.name, format, ms: Math.round(performance.now() - start), notes: part.notes ?? [] }
}

/** Fetches a public page or file through this site, because browsers may not read other sites, and converts it here. */
export async function convertLink(link: string, progress: Progress): Promise<Converted> {
  const start = performance.now()
  progress("Opening the page")
  let response: Response
  try {
    response = await fetch(`/api/page?url=${encodeURIComponent(link)}`)
  } catch {
    throw new ConvertProblem("offline")
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new ConvertProblem(problem?.error === "bad_link" || problem?.error === "too_large" ? problem.error : "page_failed", problem?.message)
  }
  const address = response.headers.get("x-page-address") ?? link
  const type = response.headers.get("x-page-type") ?? "text/html"
  const bytes = new Uint8Array(await response.arrayBuffer())
  const name = decodeURIComponent(new URL(address).pathname.split("/").pop() || new URL(address).hostname)
  if (/^text\/(plain|markdown)/.test(type)) {
    const markdown = tidy(new TextDecoder().decode(bytes))
    if (!markdown) throw new ConvertProblem("no_words")
    return { markdown, title: firstHeading(markdown) ?? name, name: address, format: "page", ms: Math.round(performance.now() - start), notes: [] }
  }
  if (!/html/.test(type)) {
    const file = await convertFile(new File([bytes], name, { type }), progress)
    return { ...file, name: address, ms: Math.round(performance.now() - start) }
  }
  const { article } = await import("./html")
  const charset = /charset=["']?([\w-]+)/i.exec(type + new TextDecoder("latin1").decode(bytes.slice(0, 2048)))?.[1] ?? "utf-8"
  let source: string
  try { source = new TextDecoder(charset).decode(bytes) } catch { source = new TextDecoder().decode(bytes) }
  const part = await article(source, address)
  if (!part.markdown.trim()) throw new ConvertProblem("no_words", "This page builds itself with code after it opens, so there were no words to read. Save it as a PDF and drop that instead.")
  const markdown = tidy(part.markdown)
  return { markdown, title: part.title || firstHeading(markdown) || new URL(address).hostname, name: address, format: "page", ms: Math.round(performance.now() - start), notes: [] }
}

/** Text copied from a web page or a document keeps its headings, lists and links. */
export async function convertPaste(html: string): Promise<Converted> {
  const start = performance.now()
  const { markdownOf } = await import("./html")
  // Google Docs wraps everything it copies in one bold tag that means nothing.
  const part = markdownOf(html.replace(/<b[^>]*font-weight:\s*normal[^>]*>([\s\S]*)<\/b>/i, "$1"))
  if (!part.markdown) throw new ConvertProblem("no_words")
  return { markdown: part.markdown, title: firstHeading(part.markdown) ?? "Pasted text", name: "Pasted text", format: "text", ms: Math.round(performance.now() - start), notes: part.notes ?? [] }
}
