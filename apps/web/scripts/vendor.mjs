// Copies the PDF reader's worker and the text reader's files into public/, so the site serves them itself
// and no other site learns what a visitor does here. Runs before `dev` and `build`.
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const need = createRequire(import.meta.url)
const root = (name) => path.dirname(need.resolve(`${name}/package.json`))
const out = path.resolve(import.meta.dirname, "../public/vendor")
rmSync(out, { recursive: true, force: true })

const pdf = root("pdfjs-dist")
const { version } = JSON.parse(readFileSync(path.join(pdf, "package.json"), "utf8"))
const pdfOut = path.join(out, `pdf-${version}`)
mkdirSync(pdfOut, { recursive: true })
cpSync(path.join(pdf, "legacy/build/pdf.worker.min.mjs"), path.join(pdfOut, "pdf.worker.min.mjs"))
for (const folder of ["cmaps", "standard_fonts", "wasm"]) cpSync(path.join(pdf, folder), path.join(pdfOut, folder), { recursive: true })

const ocr = path.join(out, "ocr")
mkdirSync(ocr, { recursive: true })
cpSync(path.join(root("tesseract.js"), "dist/worker.min.js"), path.join(ocr, "worker.min.js"))
for (const kind of ["", "-simd", "-relaxedsimd"]) {
  const file = `tesseract-core${kind}-lstm.wasm.js`
  cpSync(path.join(root("tesseract.js-core"), file), path.join(ocr, file))
}
cpSync(path.join(root("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"), path.join(ocr, "eng.traineddata.gz"))
