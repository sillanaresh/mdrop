import type { Format } from "./types"

/** The formats, in the order the page lists them. */
export const FORMAT_LABEL: Record<Format, string> = {
  pdf: "PDF",
  docx: "Word",
  pptx: "PowerPoint",
  xlsx: "Excel",
  csv: "CSV",
  image: "Picture",
  html: "HTML",
  epub: "EPUB",
  page: "Web page",
  text: "Pasted text",
}

const EXTENSIONS: Record<string, Format> = {
  pdf: "pdf",
  docx: "docx", docm: "docx",
  pptx: "pptx", pptm: "pptx",
  xlsx: "xlsx", xlsm: "xlsx",
  csv: "csv", tsv: "csv",
  png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image", bmp: "image",
  html: "html", htm: "html",
  epub: "epub",
}

const TYPES: [RegExp, Format][] = [
  [/^application\/pdf/, "pdf"],
  [/wordprocessingml/, "docx"],
  [/presentationml/, "pptx"],
  [/spreadsheetml/, "xlsx"],
  [/^text\/(csv|tab-separated)/, "csv"],
  [/^image\/(png|jpeg|webp|gif|bmp)/, "image"],
  [/^application\/epub/, "epub"],
  [/^(text\/html|application\/xhtml)/, "html"],
]

const OLD_OFFICE = new Set(["doc", "xls", "ppt"])

export const ACCEPT = Object.keys(EXTENSIONS).map((ext) => `.${ext}`).join(",")

export function extension(name: string) {
  return /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? ""
}

export function formatOf(name: string, type = ""): Format | "old_office" | null {
  const ext = extension(name)
  if (EXTENSIONS[ext]) return EXTENSIONS[ext]
  if (OLD_OFFICE.has(ext)) return "old_office"
  return TYPES.find(([pattern]) => pattern.test(type))?.[1] ?? null
}
