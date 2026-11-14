import { netWorthViewSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { getNetWorth } from "../net-worth";

/** The Household's assets, debt and net worth, from their Balance Snapshots. */
export function netWorthRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", queryParams(netWorthViewSchema), async (c) => {
    return c.json(await getNetWorth(getDb(), c.get("caller").householdId, c.req.valid("query")), 200);
  });
}
