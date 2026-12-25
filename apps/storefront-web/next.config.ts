import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEGACY_PHOTO_HOST, PHOTO_WIDTHS } from "./src/lib/photo-sizes";

const appDir = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(appDir, "../.."),
  transpilePackages: [
    "@agestyles/api-client",
    "@agestyles/domain",
    "@agestyles/features-buyer",
    "@agestyles/icons",
  ],
  poweredByHeader: false,
  images: {
    // Own media already has these widths; only the previous catalog's photos are reduced here.
    deviceSizes: PHOTO_WIDTHS,
    imageSizes: [96, 200],
    qualities: [75],
    formats: ["image/webp"],
    minimumCacheTTL: 31 * 24 * 60 * 60,
    remotePatterns: [
      {
        protocol: "https",
        hostname: LEGACY_PHOTO_HOST,
        pathname: "/storage/v1/object/public/product-images/**",
      },
    ],
  },
  async headers() {
    return [
      {
        // The service worker must always be fetched fresh so a new version reaches everyone (AG-80).
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
          },
          {
            // Next.js emits inline bootstrap scripts and styles, including on cached pages, so
            // inline code is allowed until those pages can use nonces or hashes (AG-159).
            // Google Analytics (AG-59, Fase 4) only loads with consent, and only
            // then needs its own hosts in this report-only policy.
            key: "Content-Security-Policy-Report-Only",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
              "style-src 'self' 'unsafe-inline'",
              "font-src 'self'",
              "img-src 'self' data: https:",
              "connect-src 'self' https://agestyles-api.eav-labs.com https://www.google-analytics.com https://region1.google-analytics.com",
            ].join("; "),
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
