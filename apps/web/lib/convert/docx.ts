import { markdownOf } from "./html"
import { plural } from "./markdown"
import { ConvertProblem, type Part } from "./types"

const STYLES = [
  "p[style-name='Title'] => h1.title:fresh",
  "p[style-name='Subtitle'] => p > em:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  "p[style-name='Code'] => pre:separator('\n')",
  "r[style-name='Code'] => code",
  "strike => s",
]

/** Word files go through mammoth, which reads their headings, lists, tables, links and footnotes. */
export async function convert(bytes: Uint8Array): Promise<Part> {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ConvertProblem("locked")
  const mammoth = (await import("mammoth")).default
  let left = 0
  const { value } = await mammoth.convertToHtml(
    { arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer },
    {
      styleMap: STYLES,
      // The picture itself is dropped, so its data is never read. Its description stays.
      convertImage: mammoth.images.imgElement(async () => { left++; return { src: "" } }),
    },
  ).catch(() => { throw new ConvertProblem("unreadable") })
  // A document with a title has its headings one level below it.
  const titled = value.startsWith('<h1 class="title">')
  const part = markdownOf(titled ? value.replace(/<(\/?)h([1-5])>(?!<\/h1>)/g, (tag, end, n, at) => (end && value.indexOf("</h1>") === at ? tag : `<${end}h${Number(n) + 1}>`)) : value)
  return {
    markdown: part.markdown.replace(/ ?\\?\[↑\\?\](\([^)]*\))?| ?↑$/gm, ""),
    notes: left ? [`${plural(left, "picture")} ${left === 1 ? "was" : "were"} left out, because Markdown holds only text.`] : [],
  }
}
