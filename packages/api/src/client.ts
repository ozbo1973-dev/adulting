import { hc } from "hono/client";
import type { AppType } from "./app";

/** Typed Hono RPC client; request and response types come straight from the route definitions. */
export function createApiClient(baseUrl: string) {
  return hc<AppType>(baseUrl);
}

export type ApiClient = ReturnType<typeof createApiClient>;
