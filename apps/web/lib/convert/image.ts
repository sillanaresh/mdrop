import { escapeText } from "./markdown"
import { ConvertProblem, type Part, type Progress } from "./types"
import type { Worker } from "tesseract.js"

/** The reader and its English data (about 5 MB) come from this site, the first time a picture needs them. */
const FILES = "/vendor/ocr"

let ready: Promise<Worker> | undefined
let report: Progress = () => {}

function reader() {
  ready ??= import("tesseract.js").then((mod) =>
    // 1 asks for the newer of its two engines, which is the only one whose files are here.
    (mod.default ?? mod).createWorker("eng", 1, {
      workerPath: `${FILES}/worker.min.js`,
      corePath: FILES,
      langPath: FILES,
      workerBlobURL: false,
      logger: (m) => {
        if (m.status === "recognizing text") report(`Reading the words, ${Math.round(m.progress * 100)}%`)
        else if (/loading/.test(m.status)) report("Getting the text reader")
      },
    }),
  )
  ready.catch(() => { ready = undefined })
  return ready
}

/** Reads the words in a picture. Lines that belong together are joined into paragraphs. */
export async function read(source: Blob | HTMLCanvasElement, progress: Progress) {
  report = progress
  const worker = await reader()
  const { data } = await worker.recognize(source, {}, { text: true, blocks: true })
  const parts: string[] = []
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      if (paragraph.confidence < 35) continue
      const lines = paragraph.lines.map((l) => l.text.trim()).filter(Boolean)
      if (!lines.length) continue
      const right = Math.max(...paragraph.lines.map((l) => l.bbox.x1))
      const left = Math.min(...paragraph.lines.map((l) => l.bbox.x0))
      // Short lines, as on a receipt or a list, are lines of their own. Long ones are a paragraph.
      const apart = lines.join(" ").split(/\s+/).length / lines.length < 6.5
      let out = ""
      lines.forEach((words, i) => {
        const item = /^[•·▪◦*-]\s+/.test(words)
        const clean = escapeText(words.replace(/^[•·▪◦*-]\s+/, ""))
        const before = paragraph.lines[i - 1]
        // A line that stops well short of the edge ended on purpose.
        const ended = before && before.bbox.x1 < right - (right - left) * 0.25
        if (!i) out = item ? `- ${clean}` : clean
        else if (item) out += `\n- ${clean}`
        else if (ended || apart) out += `  \n${clean}`
        // A word cut at the end of a line is made whole again.
        else if (/[a-z]-$/.test(out) && /^[a-z]/.test(clean)) out = out.slice(0, -1) + clean
        else out += ` ${clean}`
      })
      parts.push(out)
    }
  }
  return parts.join("\n\n")
}

export async function convert(file: Blob, progress: Progress): Promise<Part> {
  const markdown = await read(file, progress).catch((error) => {
    console.error(error)
    throw error instanceof ConvertProblem ? error : new ConvertProblem(navigator.onLine === false ? "offline" : "unreadable")
  })
  if (!markdown.trim()) throw new ConvertProblem("no_words")
  return { markdown, notes: ["The words were read from the picture. Check names and numbers against it. It reads English best."] }
}
