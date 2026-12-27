import type { NextConfig } from "next";
import { parseLibraryHosts } from "./src/server/library-hosts";

const dev = process.env.NODE_ENV === "development";

/**
 * Pages are prerendered, so a per-request nonce can't reach their inline scripts: Next's own inline
 * bootstrap needs 'unsafe-inline'. Everything else is limited to this origin, so injected markup can't
 * load code, send data elsewhere or frame the site. 'wasm-unsafe-eval' runs the barcode reader.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // The scanner uses the camera; nothing uses the rest.
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
  },
  // Browsers ignore this over plain http, so localhost is unaffected.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Only the Docker build asks for the self-contained server.
  ...(process.env.KOSHA_STANDALONE === "1"
    ? { output: "standalone" as const }
    : {}),
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  // The cover belongs to the demo library, with its two personas. At another library's address the
  // front door is its shelves.
  async redirects() {
    return Object.keys(parseLibraryHosts(process.env.KOSHA_LIBRARY_HOSTS)).map(
      (host) => ({
        source: "/",
        has: [{ type: "host" as const, value: host.replace(/:\d+$/, "") }],
        destination: "/walk",
        permanent: false,
      }),
    );
  },
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
