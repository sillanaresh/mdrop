# MDrop

Drop a file, get clean Markdown. Live at <https://mdrop.nareshsilla.com>.

MDrop turns PDFs, Word files, slides, spreadsheets, CSV files, e-books, HTML, pictures and web pages into Markdown with its headings, lists, tables and links in place, ready for notes or a language model.

**Files are converted in the browser and never uploaded.** The page's own security rules (`connect-src 'self'` in `apps/web/next.config.ts`) stop it from sending anything to another server.

## How it works

Everything is in `apps/web`, a Next.js app.

| Part | What it does |
| --- | --- |
| `lib/convert/pdf.ts` | Reads the places and sizes of the words with pdf.js, and works out columns, headings, paragraphs, lists and tables from them. Reads scanned pages as pictures. |
| `lib/convert/docx.ts` | Word, through mammoth. |
| `lib/convert/xlsx.ts`, `csv.ts` | Sheets, with dates, money and percentages as the sheet shows them. |
| `lib/convert/pptx.ts` | Slides in order, with speaker notes and the numbers behind charts. |
| `lib/convert/image.ts` | The words in a picture, with Tesseract. English only for now. |
| `lib/convert/html.ts`, `epub.ts` | Web pages (only the article), saved pages, pasted text and e-books. |
| `app/api/page/route.ts` | Fetches a public web page for the browser, which may not read other sites itself. It refuses private addresses. |
| `components/` | The page: the sheet that turns into Markdown, the result, and the list of earlier conversions (kept on the device only). |
| `scripts/vendor.mjs` | Copies the PDF and picture readers into `public/vendor`, so no other site is involved. Runs before `dev` and `build`. |
| `scripts/samples.py` | Makes the sample files. The bakery in them is made up. |

Each converter is downloaded the first time a file needs it.

`apps/api` is the first version's server: a small FastAPI wrapper around Microsoft's MarkItDown. The site no longer uses it.

## Working on it

```bash
cd apps/web
npm install
npm run dev         # http://localhost:3000
npm run lint
npm run typecheck
npm run test:e2e    # builds the site and tests it on port 3230
```

## What it can't do

- YouTube does not let other sites read its transcripts. Copy the transcript and paste it on the page.
- Some sites refuse to be read by programs. Save the page as a PDF and drop that.
- Pictures inside documents are left out, and the result says so.
- Files with a password, and the old `.doc`, `.xls` and `.ppt` formats, have to be saved again first.
