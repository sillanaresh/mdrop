import { expect, test, type Page } from "@playwright/test"
import path from "node:path"

const sample = (name: string) => path.join(__dirname, "../public/samples", name)
const add = (page: Page, files: Parameters<ReturnType<Page["locator"]>["setInputFiles"]>[0]) => page.locator('input[type="file"]').setInputFiles(files)
const markdown = (page: Page) => page.getByRole("textbox", { name: /^Markdown/, includeHidden: true }).inputValue()
const text = (name: string, type: string, body: string) => ({ name, mimeType: type, buffer: Buffer.from(body) })
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test("the first screen says what MDrop does and fits the screen", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Drop a file/)
  await expect(page.getByRole("button", { name: "Choose files" })).toBeInViewport()
  await expect(page.getByRole("button", { name: "Convert" })).toBeDisabled()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test("a PDF keeps its headings, its table and its list, and loses its page numbers", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("button", { name: /Report/ }).click()
  await expect(page.getByRole("heading", { name: "Sales by week" })).toBeVisible()
  const out = await markdown(page)
  expect(out).toContain("# Rye & Sons: March report\n")
  expect(out).toContain("## What happened\n")
  expect(out).toContain("**cardamom bun**")
  expect(out).toContain("| Week 2 | 438 | 203 | $1,922.50 |")
  expect(out).toContain("1. Bake a second batch of sourdough at ten, and see whether it sells by three.\n2. Offer")
  expect(out).not.toMatch(/Page \d|monthly report/)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test("a spreadsheet shows dates, money and percentages as the sheet does", async ({ page }) => {
  await page.goto("/")
  await add(page, sample("sales.xlsx"))
  await expect(page.getByRole("heading", { name: "Prices" })).toBeVisible()
  const out = await markdown(page)
  expect(out).toContain("| Week 3 | 2026-03-16 | 397 | 241 | $1,916.50 | -0.3% |")
  expect(out).toContain("## Prices")
})

test("slides keep their order, their notes and the numbers behind their charts", async ({ page }) => {
  await page.goto("/")
  await add(page, sample("plan.pptx"))
  await expect(page.getByRole("heading", { name: /Three things to try/ })).toBeVisible()
  const out = await markdown(page)
  expect(out).toContain("- A second batch of sourdough at ten\n  - Sold out before eleven")
  expect(out).toContain("> **Speaker notes:** Start with the sourdough.")
  expect(out).toContain("| Week 4 | 455 | 268 |")
})

test("a Word file keeps its headings, its table and its numbers", async ({ page }) => {
  await page.goto("/")
  await add(page, sample("recipe.docx"))
  await expect(page.getByRole("heading", { name: "Steps" })).toBeVisible()
  const out = await markdown(page)
  expect(out).toContain("# How we bake the rye loaf\n")
  expect(out).toContain("## What you need\n")
  expect(out).toContain("| Rye flour | 6 kg |")
  expect(out).toContain("4. Bake for 55 minutes.")
})

test("the words in a picture are read", async ({ page }) => {
  await page.goto("/")
  await add(page, sample("receipt.png"))
  await expect(page.getByText("The words were read from the picture.")).toBeVisible({ timeout: 25_000 })
  expect(await markdown(page)).toMatch(/Total\s+\$21\.50/)
})

test("nothing is sent to another site, or to ours, when a file is converted", async ({ page }) => {
  const asked: string[] = []
  page.on("request", (request) => { if (!/^(blob|data):/.test(request.url())) asked.push(`${request.method()} ${request.url()}`) })
  await page.goto("/")
  await add(page, [sample("report.pdf"), sample("receipt.png"), sample("recipe.docx")])
  await expect(page.getByRole("tab")).toHaveCount(3, { timeout: 25_000 })
  expect(asked.length).toBeGreaterThan(5)
  expect(asked.filter((line) => !/^GET http:\/\/localhost:/.test(line))).toEqual([])
})

test("several files become tabs that can be switched and closed", async ({ page }) => {
  await page.goto("/")
  await add(page, [text("a.csv", "text/csv", "name,score\nAda,10\n"), text("b.csv", "text/csv", "name;score\nGrace;12\n")])
  await expect(page.getByRole("tab")).toHaveCount(2)
  await expect(page.getByRole("cell", { name: "Grace" })).toBeVisible()
  await page.getByRole("tab", { name: "a.csv" }).click()
  await expect(page.getByRole("cell", { name: "Ada" })).toBeVisible()
  await page.getByRole("button", { name: "Close a.csv" }).click()
  await expect(page.getByRole("cell", { name: "Grace" })).toBeVisible()
  await expect(page.getByRole("tab")).toHaveCount(0)
})

test("the Markdown can be changed, and the preview follows", async ({ page, isMobile }) => {
  await page.goto("/")
  await add(page, text("a.csv", "text/csv", "name,score\nAda,10\n"))
  await expect(page.getByRole("cell", { name: "Ada" })).toBeVisible()
  if (isMobile) await page.getByRole("button", { name: "Markdown", exact: true }).click()
  await page.getByRole("textbox", { name: /^Markdown/ }).fill("## New words")
  if (isMobile) await page.getByRole("button", { name: "Preview" }).click()
  await expect(page.getByRole("heading", { name: "New words" })).toBeVisible()
})

test("what was converted is still there after a reload, until it is forgotten", async ({ page }) => {
  await page.goto("/")
  await add(page, text("scores.csv", "text/csv", "name,score\nAda,10\n"))
  await expect(page.getByRole("cell", { name: "Ada" })).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: /^scores/ }).click()
  await expect(page.getByRole("cell", { name: "Ada" })).toBeVisible()
  await page.getByRole("button", { name: "Back", exact: true }).click()
  await page.getByRole("button", { name: "Forget them" }).click()
  await expect(page.getByText("Converted earlier")).toBeHidden()
})

test("a file that can't be converted says why and what to do", async ({ page }) => {
  await page.goto("/")
  for (const [file, says] of [
    [text("old.doc", "application/msword", "x"), "save it as .docx"],
    [text("movie.mp4", "video/mp4", "x"), "MDrop can't read this kind of file"],
    [text("empty.pdf", "application/pdf", ""), "This file is empty"],
    [text("broken.pdf", "application/pdf", "not a pdf"), "This file could not be read"],
    [{ name: "locked.docx", mimeType: "", buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0]) }, "This file has a password"],
  ] as const) {
    await add(page, file)
    await expect(page.getByRole("alert").filter({ hasText: says })).toBeVisible()
  }
})

test("copied text keeps its headings and links when it is pasted", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData("text/html", '<h2>Notes</h2><p>See <a href="https://example.com/a">this page</a>.</p><ul><li>One</li><li>Two</li></ul>')
    data.setData("text/plain", "Notes")
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByRole("heading", { level: 2, name: "Notes" })).toBeVisible()
  expect(await markdown(page)).toBe("## Notes\n\nSee [this page](https://example.com/a).\n\n- One\n- Two")
})

test("a web page becomes its article, without the menus", async ({ page }) => {
  const words = "The pond is calm in the morning and the light is low over the water, so the fish come up to look. ".repeat(6)
  await page.route("**/api/page?**", (route) =>
    route.fulfill({
      headers: { "x-page-type": "text/html; charset=utf-8", "x-page-address": "https://example.com/pond" },
      body: `<title>Pond</title><nav><a href="/x">Menu</a></nav><article><h1>The pond</h1><p>${words}</p><p>${words}</p><p>${words}<a href="/more">Read more</a></p></article>`,
    }))
  await page.goto("/")
  await page.getByLabel("Link of a web page").fill("example.com/pond")
  await page.getByRole("button", { name: "Convert" }).click()
  await expect(page.getByRole("link", { name: "https://example.com/pond" })).toBeVisible()
  const out = await markdown(page)
  expect(out).toMatch(/^# The pond\n\nThe pond is calm/)
  expect(out).toContain("[Read more](https://example.com/more)")
  expect(out).not.toContain("Menu")
})

test("the page reader refuses private addresses and other sites", async ({ request }) => {
  const ask = (url: string, site = "same-origin") => request.get(`/api/page?url=${encodeURIComponent(url)}`, { headers: { "sec-fetch-site": site } })
  for (const url of [
    "http://localhost/", "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://10.0.0.1/", "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fd00::1]/", "http://0.0.0.0/", "file:///etc/passwd", "ftp://example.com/", "https://user:pass@example.com/", "http://example.com:8080/", "nonsense",
  ]) {
    const response = await ask(url)
    expect(response.status(), url).toBe(400)
    expect((await response.json()).error, url).toBe("bad_link")
  }
  expect((await ask("https://example.com/", "cross-site")).status()).toBe(403)
  expect((await request.get("/api/page?url=https://example.com/")).status()).toBe(403)
})

test("the icons and the share picture are there", async ({ request }) => {
  for (const [file, type] of [["/brand/mdrop-icon.svg", "image/svg+xml"], ["/favicon.ico", "image/"], ["/apple-icon.png", "image/png"], ["/brand/mdrop-share.png", "image/png"], ["/manifest.webmanifest", "json"]]) {
    const response = await request.get(file)
    expect(response.ok(), file).toBe(true)
    expect(response.headers()["content-type"], file).toContain(type)
  }
})
