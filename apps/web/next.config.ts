import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// One .env at the repo root serves the web app and Drizzle Kit alike. Next has already loaded
// apps/web/.env* by the time this runs, so force a reload from the root.
loadEnvConfig(resolve(process.cwd(), "../.."), process.env.NODE_ENV !== "production", undefined, true);

const nextConfig: NextConfig = {
  transpilePackages: ["@adulting/api", "@adulting/database", "@adulting/shared", "@adulting/validation"],
  serverExternalPackages: ["postgres"],
};

export default nextConfig;
