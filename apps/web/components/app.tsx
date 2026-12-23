"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { fromHistory, useHistory } from "@/hooks/use-history"
import { convertFile, convertLink, convertPaste, ConvertProblem, type Converted, type ProblemCode, type Progress } from "@/lib/convert"
import { ACCEPT, FORMAT_LABEL } from "@/lib/convert/formats"
import { firstHeading, plural, tidy } from "@/lib/convert/markdown"
import { BrandMark } from "./brand-mark"
import { Result, type Doc } from "./result"
import { Specimen } from "./specimen"

const PROBLEMS: Record<ProblemCode, [title: string, hint: string]> = {
  unsupported: ["MDrop can't read this kind of file", "It reads PDF, Word, PowerPoint, Excel, CSV, EPUB, HTML and pictures."],
  old_office: ["This is an older Office format", "Open the file, save it as .docx, .xlsx or .pptx, and drop that."],
  too_large: ["This file is too large", "The limit is 100 MB for a file and 20 MB for a web page."],
  empty: ["This file is empty", "There is nothing in it to convert."],
  locked: ["This file has a password", "Save a copy without the password, and drop that."],
  unreadable: ["This file could not be read", "It may be damaged. Open it in its own program, save it again, and drop the new copy."],
  no_words: ["There are no words in this file", "MDrop found nothing it could turn into Markdown."],
  bad_link: ["This link can't be opened", "Use the full address of a public page, starting with https://."],
  page_failed: ["This page could not be opened", ""],
  offline: ["There is no connection", "Files you have converted before still open. Links need the internet."],
}

const SAMPLES = [
  { name: "Report", file: "report.pdf", kind: "PDF" },
  { name: "Sales", file: "sales.xlsx", kind: "Excel" },
  { name: "Slides", file: "plan.pptx", kind: "PowerPoint" },
  { name: "Receipt", file: "receipt.png", kind: "Picture" },
]

const YOUTUBE = /^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\//i

interface Problem { name: string; title: string; hint: string }

class Stopped extends Error { name = "Stopped" }

function problemOf(error: unknown, name: string): Problem {
  const code: ProblemCode = error instanceof ConvertProblem ? error.code : "unreadable"
  const [title, hint] = PROBLEMS[code]
  const said = error instanceof ConvertProblem && error.message !== code ? error.message : ""
  return { name, title, hint: said || hint }
}

const asLink = (text: string) => {
  const address = /^[\w-]+(\.[\w-]+)+(\/|$)/.test(text) ? `https://${text}` : text
  return /^https?:\/\/\S+$/i.test(address) && URL.canParse(address) ? address : null
}

export function App() {
  const { history, remember, forget } = useHistory()
  const [docs, setDocs] = useState<Doc[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [busy, setBusy] = useState<{ name: string; step: string } | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [over, setOver] = useState(false)
  const [link, setLink] = useState("")
  const picker = useRef<HTMLInputElement>(null)
  const run = useRef(0)

  const show = useCallback((doc: Converted, fresh = true) => {
    const id = `${Date.now()}-${Math.random()}`
    setDocs((now) => [...now, { ...doc, id }])
    setActive(id)
    if (fresh) remember(doc)
  }, [remember])

  /** Converts one thing after another. Starting again, or pressing Stop, ends what was running. */
  const convert = useCallback(async (jobs: { name: string; work: (progress: Progress) => Promise<Converted> }[]) => {
    const mine = ++run.current
    setProblem(null)
    for (const [i, { name, work }] of jobs.entries()) {
      const label = jobs.length > 1 ? `${name} (${i + 1} of ${jobs.length})` : name
      setBusy({ name: label, step: "" })
      try {
        const doc = await work((step) => {
          if (run.current !== mine) throw new Stopped()
          setBusy({ name: label, step })
        })
        if (run.current !== mine) return
        show(doc)
      } catch (error) {
        if (run.current !== mine) return
        setProblem(problemOf(error, name))
      }
    }
    setBusy(null)
  }, [show])

  const stop = () => { run.current++; setBusy(null) }

  const takeFiles = useCallback((files: Iterable<File>) => {
    const jobs = Array.from(files, (file) => ({ name: file.name || "Picture", work: (progress: Progress) => convertFile(file, progress) }))
    if (jobs.length) void convert(jobs)
  }, [convert])

  const takeLink = useCallback((text: string) => {
    const address = asLink(text.trim())
    if (!address) return setProblem(problemOf(new ConvertProblem("bad_link"), text.trim()))
    if (YOUTUBE.test(address)) return setProblem({ name: "YouTube", title: "YouTube keeps its transcripts to itself", hint: "Under the video, open the transcript, copy it, and paste it anywhere on this page." })
    void convert([{ name: address.replace(/^https?:\/\/(www\.)?/, ""), work: (progress) => convertLink(address, progress) }])
  }, [convert])

  const takeSample = (file: string, kind: string) => {
    void convert([{
      name: file,
      work: async (progress) => {
        const response = await fetch(`/samples/${file}`).catch(() => { throw new ConvertProblem("offline") })
        progress(`Reading the ${kind} file`)
        return convertFile(new File([await response.blob()], file), progress)
      },
    }])
  }

  // The whole page takes files, wherever they are dropped.
  useEffect(() => {
    let depth = 0
    const has = (event: DragEvent) => !!event.dataTransfer?.types.some((type) => type === "Files" || type === "text/uri-list")
    const enter = (event: DragEvent) => { if (has(event)) { event.preventDefault(); depth++; setOver(true) } }
    const move = (event: DragEvent) => { if (has(event)) event.preventDefault() }
    const leave = (event: DragEvent) => { if (has(event) && --depth <= 0) { depth = 0; setOver(false) } }
    const drop = (event: DragEvent) => {
      if (!has(event)) return
      event.preventDefault()
      depth = 0
      setOver(false)
      if (event.dataTransfer!.files.length) takeFiles(event.dataTransfer!.files)
      else takeLink(event.dataTransfer!.getData("text/uri-list").split("\n")[0])
    }
    const paste = (event: ClipboardEvent) => {
      const data = event.clipboardData
      if (!data) return
      if (data.files.length) { event.preventDefault(); return takeFiles(data.files) }
      if ((event.target as Element | null)?.closest?.("input, textarea")) return
      const text = data.getData("text/plain")
      const html = data.getData("text/html")
      if (asLink(text.trim())) { event.preventDefault(); return takeLink(text) }
      if (/<(h[1-6]|li|table|a|b|strong|em|pre|p)[\s>]/i.test(html)) { event.preventDefault(); return void convert([{ name: "Pasted text", work: () => convertPaste(html) }]) }
      const markdown = tidy(text)
      if (markdown) {
        event.preventDefault()
        void convert([{ name: "Pasted text", work: async () => ({ markdown, title: firstHeading(markdown) ?? "Pasted text", name: "Pasted text", format: "text", ms: 0, notes: [] }) }])
      }
    }
    const on = [["dragenter", enter], ["dragover", move], ["dragleave", leave], ["drop", drop], ["paste", paste]] as const
    for (const [name, handler] of on) window.addEventListener(name, handler as EventListener)
    return () => { for (const [name, handler] of on) window.removeEventListener(name, handler as EventListener) }
  }, [convert, takeFiles, takeLink])

  const current = docs.find((doc) => doc.id === active)
  const home = () => { setActive(null); setDocs([]); setProblem(null) }

  const alert = problem && (
    <div className="problem" role="alert">
      <div>
        <strong>{problem.title}</strong>
        <p>{problem.hint}</p>
        <p className="problem-name">{problem.name}</p>
      </div>
      <button type="button" aria-label="Close this message" onClick={() => setProblem(null)}>
        <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
      </button>
    </div>
  )

  return (
    <div className="shell" data-page={current ? "result" : "home"}>
      <header className="top">
        <button type="button" className="brand" onClick={home} aria-label="MDrop, back to the start">
          <BrandMark size={30} />
          <span>MDrop</span>
        </button>
        <a href="https://github.com/sillanaresh/mdrop">Source code</a>
      </header>

      <input ref={picker} type="file" accept={ACCEPT} multiple hidden onChange={(event) => { takeFiles(event.target.files ?? []); event.target.value = "" }} />

      {current ? (
        <main className="work">
          {alert}
          <Result
            docs={docs} active={current} onPick={setActive} onHome={home} onAdd={() => picker.current?.click()}
            onEdit={(id, markdown) => setDocs((now) => now.map((doc) => (doc.id === id ? { ...doc, markdown } : doc)))}
            onClose={(id) => {
              const left = docs.filter((doc) => doc.id !== id)
              setDocs(left)
              if (id === active) setActive(left[left.length - 1]?.id ?? null)
            }}
          />
        </main>
      ) : (
        <main className="home">
          <div className="pitch">
            <h1>Drop a file. Get&nbsp;clean Markdown.</h1>
            <p className="lead">
              PDFs, Word files, slides, spreadsheets, pictures and web pages become plain text with its headings, lists and tables in place, ready for your notes or a language model.
            </p>
            <div className="start">
              <button type="button" className="button is-main is-large" onClick={() => picker.current?.click()}>Choose files</button>
              <p className="on-mouse">or drop them anywhere on this page</p>
            </div>
            <form
              className="link"
              onSubmit={(event: FormEvent) => { event.preventDefault(); if (link.trim()) takeLink(link) }}
            >
              <input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" value={link} onChange={(event) => setLink(event.target.value)} placeholder="Or paste a web link" aria-label="Link of a web page" />
              <button type="submit" className="button" disabled={!link.trim()}>Convert</button>
            </form>
            {alert}
            <p className="promise">
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M6 9V6.5a4 4 0 0 1 8 0V9m-9 0h10v7.5H5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
              Your files are converted in this browser. They are never uploaded.
            </p>
          </div>

          <div className="show">
            <Specimen />
            <div className="samples">
              <p>No file at hand? Try one of these.</p>
              <div>
                {SAMPLES.map((sample) => (
                  <button key={sample.file} type="button" onClick={() => takeSample(sample.file, sample.kind)}>
                    {sample.name} <span>{sample.kind}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {history.length > 0 && (
            <section className="earlier" aria-labelledby="earlier">
              <h2 id="earlier">Converted earlier</h2>
              <ul>
                {history.slice(0, 5).map((entry) => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => show(fromHistory(entry), false)}>
                      <span>{entry.title ?? entry.filename}</span>
                      <span>{FORMAT_LABEL[fromHistory(entry).format] ?? "File"}, {plural(entry.word_count, "word")}, {new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(entry.convertedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p>Kept on this device only. <button type="button" onClick={forget}>Forget them</button></p>
            </section>
          )}
        </main>
      )}

      {busy && (
        <div className="busy" role="status">
          <span className="drip" aria-hidden="true" />
          <span className="busy-words"><strong>{busy.name}</strong>{busy.step || "Reading the file"}</span>
          <button type="button" className="button is-quiet" onClick={stop}>Stop</button>
        </div>
      )}
      {over && <div className="over" aria-hidden="true"><p>Let go to convert</p></div>}
    </div>
  )
}

