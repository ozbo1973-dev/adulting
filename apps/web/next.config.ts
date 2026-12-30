import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// One .env at the repo root serves the web app and Drizzle Kit alike. Next has already loaded
// apps/web/.env* by the time this runs, so force a reload from the root.
loadEnvConfig(resolve(process.cwd(), "../.."), process.env.NODE_ENV !== "production", undefined, true);

const nextConfig: NextConfig = {
  transpilePackages: ["@adulting/api", "@adulting/database", "@adulting/shared", "@adulting/validation"],
  serverExternalPackages: ["postgres"],
  headers: () => [
    {
      source: "/:path*",
      headers: [
        // No other site may show the app in a frame. Limiting scripts too would need a nonce for Next's inline ones.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        // Reset-password and invite links carry a token in the URL, which other sites mustn't be sent.
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
};

export default nextConfig;
