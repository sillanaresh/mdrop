export type Format =
  | "pdf" | "docx" | "pptx" | "xlsx" | "csv" | "image" | "html" | "epub" | "page" | "text"

export interface Converted {
  markdown: string
  title: string | null
  /** The file's name, or the address of the page. */
  name: string
  format: Format
  /** How long the conversion took. */
  ms: number
  /** Anything the reader should know, such as pictures that were left out. */
  notes: string[]
}

export interface Part {
  markdown: string
  title?: string | null
  notes?: string[]
}

/** Called while a slow conversion runs, with a plain sentence such as "Page 3 of 12". */
export type Progress = (message: string) => void

export type ProblemCode =
  | "unsupported" | "old_office" | "too_large" | "empty" | "locked" | "unreadable" | "no_words" | "bad_link" | "page_failed" | "offline"

export class ConvertProblem extends Error {
  constructor(public code: ProblemCode, message?: string) {
    super(message ?? code)
  }
}
