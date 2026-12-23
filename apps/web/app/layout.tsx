import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import "./globals.css"

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

const title = "MDrop: turn any file into clean Markdown"
const description =
  "Drop a PDF, a Word file, slides, a spreadsheet, a picture or a link, and get Markdown with its headings, lists and tables in place. Files are converted in your browser and never uploaded."

export const metadata: Metadata = {
  applicationName: "MDrop",
  metadataBase: new URL("https://mdrop.nareshsilla.com"),
  title,
  description,
  alternates: { canonical: "/" },
  icons: { icon: { url: "/brand/mdrop-icon.svg", type: "image/svg+xml" }, apple: "/apple-icon.png" },
  openGraph: { title, description, url: "/", siteName: "MDrop", type: "website", images: [{ url: "/brand/mdrop-share.png", width: 1200, height: 630, alt: "A report that turns into Markdown" }] },
  twitter: { card: "summary_large_image", title, description, images: ["/brand/mdrop-share.png"] },
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f1e8" },
    { media: "(prefers-color-scheme: dark)", color: "#14191a" },
  ],
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
