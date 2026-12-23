import { lookup } from "node:dns"
import http from "node:http"
import https from "node:https"
import { BlockList, isIP } from "node:net"
import { Readable, Transform } from "node:stream"
import zlib from "node:zlib"

/*
 * Fetches one public page, because a browser may not read other sites itself. The page is not converted
 * or kept here: its bytes go straight back to the visitor's browser, which does the rest.
 *
 * Anyone can type any address, so this must never reach a private network. Every address is checked at the
 * moment of connecting (in `resolve`), which also covers names that change where they point.
 */

export const maxDuration = 30

const MOST_BYTES = 20 * 1024 * 1024
const TIME = 20_000
const HOPS = 5

const closed = new BlockList()
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) closed.addSubnet(net, bits, "ipv4")
const open6 = new BlockList()
// Only this part of IPv6 is the public internet. These parts of it are tunnels and examples.
open6.addSubnet("2000::", 3, "ipv6")
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) closed.addSubnet(net, bits, "ipv6")

function isPublic(address: string) {
  const kind = isIP(address)
  if (kind === 4) return !closed.check(address, "ipv4")
  return kind === 6 && open6.check(address, "ipv6") && !closed.check(address, "ipv6")
}

class Refused extends Error {
  constructor(public code: "bad_link" | "too_large" | "page_failed", message: string, public status = 422) {
    super(message)
  }
}

const resolve: typeof lookup = ((host: string, options: object, done: (error: Error | null, address?: unknown, family?: number) => void) => {
  lookup(host, { all: true }, (error, found) => {
    if (error) return done(new Refused("page_failed", "No site answers at this address. Check the spelling."))
    if (!found.length || !found.every(({ address }) => isPublic(address))) return done(new Refused("bad_link", "Only public pages can be opened.", 400))
    if ("all" in options && options.all) done(null, found)
    else done(null, found[0].address, found[0].family)
  })
}) as typeof lookup

function check(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Refused("bad_link", "The address must start with http:// or https://.", 400)
  if (url.username || url.password || (url.port && url.port !== "80" && url.port !== "443")) throw new Refused("bad_link", "Only public pages can be opened.", 400)
  // A bare number is never looked up, so it is checked here.
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (isIP(host) && !isPublic(host)) throw new Refused("bad_link", "Only public pages can be opened.", 400)
}

function get(url: URL, signal: AbortSignal) {
  return new Promise<http.IncomingMessage>((done, fail) => {
    const request = (url.protocol === "https:" ? https : http).get(
      url,
      {
        lookup: resolve,
        signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; MarkdownReader/1.0)",
          accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8",
          "accept-language": "en;q=0.9,*;q=0.5",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      done,
    )
    request.on("error", fail)
  })
}

async function open(link: string, signal: AbortSignal) {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    throw new Refused("bad_link", "This is not a full web address.", 400)
  }
  for (let hop = 0; hop <= HOPS; hop++) {
    check(url)
    const response = await get(url, signal)
    const status = response.statusCode ?? 0
    if (status >= 300 && status < 400 && response.headers.location) {
      response.destroy()
      url = new URL(response.headers.location, url)
      continue
    }
    if (status !== 200) {
      response.destroy()
      const why =
        status === 404 || status === 410 ? "There is no page at this address."
        : status === 401 || status === 402 || status === 403 || status === 429 || status === 503 ? "This site does not let other programs read its pages. Save the page as a PDF and drop that instead."
        : `The site answered with an error (${status}).`
      throw new Refused("page_failed", why)
    }
    return { response, url }
  }
  throw new Refused("page_failed", "This address keeps sending visitors on to another one.")
}

/** Only this site's own pages may use this, so it can't serve as a way around other sites' rules. */
function fromHere(request: Request) {
  const site = request.headers.get("sec-fetch-site")
  if (site) return site === "same-origin"
  const from = request.headers.get("referer")
  return !!from && URL.canParse(from) && new URL(from).host === request.headers.get("host")
}

export async function GET(request: Request) {
  if (!fromHere(request)) return Response.json({ error: "bad_link", message: "Open this from the MDrop page." }, { status: 403 })
  const link = new URL(request.url).searchParams.get("url") ?? ""
  if (link.length > 2048) return Response.json({ error: "bad_link", message: "This address is too long." }, { status: 400 })
  try {
    const { response, url } = await open(link, AbortSignal.any([request.signal, AbortSignal.timeout(TIME)]))
    const large = () => new Refused("too_large", "This page is larger than 20 MB. Download it and drop the file instead.", 413)
    if (Number(response.headers["content-length"] ?? 0) > MOST_BYTES) {
      response.destroy()
      throw large()
    }
    let size = 0
    const limit = new Transform({
      transform(chunk: Buffer, _, next) {
        size += chunk.length
        next(size > MOST_BYTES ? large() : null, chunk)
      },
    })
    const packed = response.headers["content-encoding"]
    const unpack = packed === "gzip" || packed === "x-gzip" ? zlib.createGunzip() : packed === "br" ? zlib.createBrotliDecompress() : packed === "deflate" ? zlib.createInflate() : null
    const stop = (error: Error) => limit.destroy(error)
    response.on("error", stop)
    unpack?.on("error", stop)
    if (unpack) response.pipe(unpack).pipe(limit)
    else response.pipe(limit)
    limit.on("close", () => response.destroy())
    return new Response(Readable.toWeb(limit) as ReadableStream, {
      headers: {
        // The bytes are for our own script only. A browser that opens this address gets a download, never a page.
        "content-type": "application/octet-stream",
        "content-disposition": "attachment",
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
        "x-page-type": (response.headers["content-type"] ?? "text/html").replace(/[^\x20-\x7e]/g, ""),
        "x-page-address": url.href,
      },
    })
  } catch (error) {
    const known = error instanceof Refused ? error : null
    const slow = (error as Error)?.name === "AbortError" || (error as Error)?.name === "TimeoutError"
    return Response.json(
      { error: known?.code ?? "page_failed", message: known?.message ?? (slow ? "The site took too long to answer." : "The site could not be reached.") },
      { status: known?.status ?? 502 },
    )
  }
}
