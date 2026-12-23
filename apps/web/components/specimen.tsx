"use client"

import { useEffect, useRef, type ReactNode } from "react"

/*
 * The first page of the sample report. Above the line it is the document, below the line it is the Markdown
 * MDrop makes of it. Both are printed in full, one over the other, and every row is as tall in one as in the
 * other, so the words stay in their places when the line moves.
 */
const WEEKS = [["Week 1", "412", "186"], ["Week 2", "438", "203"], ["Week 3", "397", "241"], ["Week 4", "455", "268"]]

const Mark = ({ children }: { children: ReactNode }) => <i>{children}</i>
const cells = (values: string[]) => <span className="cells">{values.map((value) => <span key={value}>{value}</span>)}</span>
const bars = (values: string[]) => <><Mark>| </Mark>{values[0]}<Mark> | </Mark>{values[1]}<Mark> | </Mark>{values[2]}<Mark> |</Mark></>

const ROWS: { kind: string; doc: ReactNode; md: ReactNode }[] = [
  { kind: "is-title", doc: "Rye & Sons: March report", md: <><Mark># </Mark>Rye &amp; Sons: March report</> },
  {
    kind: "",
    doc: <>Sales of buns grew every week, mostly because of the <b>cardamom bun</b> that joined the counter in the second week.</>,
    md: <>Sales of buns grew every week, mostly because of the <Mark>**</Mark>cardamom bun<Mark>**</Mark> that joined the counter in the second week.</>,
  },
  { kind: "is-heading", doc: "Sales by week", md: <><Mark>## </Mark>Sales by week</> },
  { kind: "is-line is-head", doc: cells(["Week", "Loaves", "Buns"]), md: bars(["Week", "Loaves", "Buns"]) },
  { kind: "is-rule", doc: null, md: <Mark>| --- | ---: | ---: |</Mark> },
  ...WEEKS.map((week) => ({ kind: "is-line", doc: cells(week), md: bars(week) })),
  { kind: "is-heading", doc: "What we suggest for April", md: <><Mark>## </Mark>What we suggest for April</> },
  { kind: "is-item", doc: <><span>1.</span>Bake a second batch of sourdough at ten.</>, md: <><Mark>1. </Mark>Bake a second batch of sourdough at ten.</> },
  { kind: "is-item", doc: <><span>2.</span>Offer the bun with coffee after two.</>, md: <><Mark>2. </Mark>Offer the bun with coffee after two.</> },
]

function Print({ show }: { show: "doc" | "md" }) {
  return (
    <div className={`print is-${show}`} aria-hidden="true">
      {ROWS.map((row, i) => (
        <div key={i} className={`print-row ${row.kind}`}>
          <div className="print-doc">{row.doc}</div>
          <div className="print-md">{row.md}</div>
        </div>
      ))}
    </div>
  )
}

/** The line falls into place once, not again each time someone comes back from a result. */
let fell = false

export function Specimen() {
  const sheet = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  useEffect(() => {
    const node = sheet.current!
    if (fell) node.classList.add("is-held")
    fell = true
    // Until someone moves it, the line rests just above the table, however the words wrap.
    const rest = new ResizeObserver(() => {
      const table = node.querySelector<HTMLElement>(".is-head")
      if (table && !held.current) node.style.setProperty("--cut", `${((table.offsetTop / node.offsetHeight) * 100).toFixed(2)}%`)
    })
    rest.observe(node)
    return () => rest.disconnect()
  }, [])
  const input = useRef<HTMLInputElement>(null)
  const move = (value: number) => {
    const node = sheet.current
    if (!node || !input.current) return
    const cut = Math.min(Math.max(value, 0), 100)
    held.current = true
    node.classList.add("is-held")
    node.style.setProperty("--cut", `${cut}%`)
    input.current.value = String(cut)
  }
  const drag = (event: React.PointerEvent) => {
    const box = sheet.current!.getBoundingClientRect()
    move(((event.clientY - box.top) / box.height) * 100)
  }
  return (
    <div className="specimen" ref={sheet}>
      <Print show="doc" />
      <Print show="md" />
      <div
        className="edge"
        onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); input.current?.focus({ preventScroll: true }); drag(event) }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event) }}
      >
        <span aria-hidden="true">Document</span>
        <b aria-hidden="true" />
        <span aria-hidden="true">Markdown</span>
        <input ref={input} type="range" min={0} max={100} step={2} defaultValue={35} aria-label="How much of the sheet is shown as a document" onChange={(event) => move(Number(event.target.value))} />
      </div>
    </div>
  )
}
