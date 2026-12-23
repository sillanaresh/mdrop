import type { NextConfig } from "next"

/*
 * Files are converted in the visitor's browser. `connect-src 'self'` makes the browser hold the site to that:
 * a script on this page can't send anything to another server, whatever it contains.
 */
const policy = [
  "default-src 'self'",
  "connect-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ")

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // The development server needs eval and a socket, so it goes without.
          ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: policy }] : []),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      { source: "/vendor/:file+", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
    ]
  },
}

export default nextConfig
