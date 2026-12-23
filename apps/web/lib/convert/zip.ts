import { unzip } from "fflate"
import { ConvertProblem } from "./types"

/** Office files and e-books are ZIP archives of XML. This much unpacked is far past any real document. */
const MOST = 400 * 1024 * 1024

export type Files = Record<string, Uint8Array>

/** Unpacks only the files the converter asks for, so big pictures stay packed. */
export function open(bytes: Uint8Array, wanted: (name: string) => boolean): Promise<Files> {
  // An Office file with a password is not a ZIP but an older kind of container.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ConvertProblem("locked")
  let total = 0
  return new Promise((resolve, reject) => {
    unzip(
      bytes,
      {
        filter: (file) => {
          if (!wanted(file.name)) return false
          total += file.originalSize
          return total <= MOST
        },
      },
      (error, files) => {
        if (error) reject(new ConvertProblem("unreadable"))
        else if (total > MOST) reject(new ConvertProblem("too_large"))
        else resolve(files)
      },
    )
  })
}

export function text(files: Files, name: string) {
  const bytes = files[name]
  return bytes ? new TextDecoder().decode(bytes) : null
}

export function xml(files: Files, name: string) {
  const source = text(files, name)
  return source === null ? null : new DOMParser().parseFromString(source, "application/xml")
}

/** Elements by local name, whatever prefix the program that wrote the file used. */
export function all(root: Document | Element | null | undefined, name: string) {
  return root ? Array.from(root.getElementsByTagNameNS("*", name)) : []
}

export function first(root: Document | Element | null | undefined, name: string): Element | undefined {
  return root?.getElementsByTagNameNS("*", name)[0]
}

export function kids(root: Element | null | undefined, name?: string) {
  return root ? Array.from(root.children).filter((node) => !name || node.localName === name) : []
}

/** An attribute that may carry a prefix, such as r:id. */
export function attr(node: Element | undefined, name: string) {
  if (!node) return null
  for (const attribute of Array.from(node.attributes)) {
    if (attribute.localName === name && attribute.prefix) return attribute.value
  }
  return node.getAttribute(name)
}

/** Where a file's links point, by id. */
export function relations(files: Files, name: string) {
  const at = name.lastIndexOf("/")
  const folder = name.slice(0, at + 1)
  const found = new Map<string, { target: string; type: string; external: boolean }>()
  for (const node of all(xml(files, `${folder}_rels/${name.slice(at + 1)}.rels`), "Relationship")) {
    const target = node.getAttribute("Target") ?? ""
    const external = node.getAttribute("TargetMode") === "External"
    found.set(node.getAttribute("Id") ?? "", {
      target: external ? target : resolve(folder, target),
      type: node.getAttribute("Type") ?? "",
      external,
    })
  }
  return found
}

export function resolve(folder: string, target: string) {
  if (target.startsWith("/")) return target.slice(1)
  const parts = folder.split("/").filter(Boolean)
  for (const part of target.split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }
  return parts.join("/")
}
