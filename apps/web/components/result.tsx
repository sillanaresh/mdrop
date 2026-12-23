"use client"

import dynamic from "next/dynamic"
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { FORMAT_LABEL } from "@/lib/convert/formats"
import { countWords, plural } from "@/lib/convert/markdown"
import type { Converted } from "@/lib/convert/types"

const MarkdownPreview = dynamic(() => import("./markdown-preview"), { loading: () => null })

export type Doc = Converted & { id: string }

const fileName = (doc: Doc) =>
  `${(doc.format === "page" || doc.format === "text" ? doc.title ?? doc.name : doc.name.replace(/\.[^.]+$/, "")).replace(/[/\\?%*:|"<>\s]+/g, " ").trim().slice(0, 80) || "converted"}.md`

/** A file goes by its own name here, because its title is the first line of its text. */
const label = (doc: Doc) => (doc.format === "page" || doc.format === "text" ? doc.title ?? doc.name : doc.name)

/** A button that says what happened after it is pressed, then goes back to its name. */
function CopyButton({ text, label: says, className }: { text: () => string; label: string; className: string }) {
  const [said, setSaid] = useState("")
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setSaid(""), 1800)
    return () => clearTimeout(timer)
  }, [said])
  return (
    <button
      type="button"
      className={className}
      onClick={() => navigator.clipboard.writeText(text()).then(() => setSaid("Copied"), () => setSaid("Not allowed"))}
    >
      <span className="swap" data-said={!!said || undefined}><span>{says}</span><span aria-live="polite">{said}</span></span>
    </button>
  )
}

function download(doc: Doc) {
  const url = URL.createObjectURL(new Blob([doc.markdown], { type: "text/markdown;charset=utf-8" }))
  const link = Object.assign(document.createElement("a"), { href: url, download: fileName(doc) })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function Result({ docs, active, onPick, onEdit, onClose, onHome, onAdd }: {
  docs: Doc[]
  active: Doc
  onPick: (id: string) => void
  onEdit: (id: string, markdown: string) => void
  onClose: (id: string) => void
  onHome: () => void
  onAdd: () => void
}) {
  const [view, setView] = useState<"preview" | "source">("preview")
  const shown = useDeferredValue(active.markdown)
  const words = useMemo(() => countWords(shown), [shown])
  const preview = useRef<HTMLDivElement>(null)
  useEffect(() => { preview.current?.scrollTo(0, 0) }, [active.id])

  return (
    <div className="result">
      <div className="result-bar">
        <button type="button" className="button is-quiet" onClick={onHome}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M9.5 3.5 5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Back
        </button>
        {docs.length > 1 && (
          <div className="tabs" role="tablist" aria-label="Converted files">
            {docs.map((doc) => (
              <span key={doc.id} className="tab" data-on={doc.id === active.id || undefined}>
                <button type="button" role="tab" aria-selected={doc.id === active.id} onClick={() => onPick(doc.id)}>{label(doc)}</button>
                <button type="button" className="tab-close" aria-label={`Close ${label(doc)}`} onClick={() => onClose(doc.id)}>
                  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
                </button>
              </span>
            ))}
          </div>
        )}
        <button type="button" className="button is-quiet" onClick={onAdd}>Add a file</button>
        {docs.length > 1 && <CopyButton className="button is-quiet" label="Copy all" text={() => docs.map((doc) => doc.markdown).join("\n\n---\n\n")} />}
      </div>

      <div className="result-head">
        <div className="result-title">
          <h1>{label(active)}</h1>
          <p>
            {FORMAT_LABEL[active.format] ?? "File"}, {plural(words, "word")}, about {plural(Math.max(Math.round(shown.length / 4 / 10) * 10, 10), "token")}
            {active.ms > 0 && `, ${active.ms < 1000 ? `${Math.max(active.ms / 1000, 0.01).toFixed(2)}` : (active.ms / 1000).toFixed(1)} seconds`}
          </p>
          {active.notes.map((note) => <p key={note} className="note">{note}</p>)}
        </div>
        <div className="result-actions">
          <div className="switch" role="group" aria-label="What to show">
            <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview</button>
            <button type="button" aria-pressed={view === "source"} onClick={() => setView("source")}>Markdown</button>
          </div>
          <button type="button" className="button" onClick={() => download(active)}>Download</button>
          <CopyButton className="button is-main" label="Copy Markdown" text={() => active.markdown} />
        </div>
      </div>

      <div className="panes" data-view={view}>
        <section className="pane is-preview" aria-label="Preview" ref={preview} tabIndex={0}>
          <MarkdownPreview content={shown} />
        </section>
        <section className="pane is-source">
          <textarea
            key={active.id}
            aria-label="Markdown. You can change it before you copy it."
            value={active.markdown}
            onChange={(event) => onEdit(active.id, event.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </section>
      </div>
    </div>
  )
}
