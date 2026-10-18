import { netWorthViewSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { AppDeps } from "../app";
import type { SessionEnv } from "../middleware/require-session";
import { getNetWorth } from "../net-worth";

/** The month and Collection to view, from the query string; a missing or malformed one is a 400 with Zod's issues. */
function viewQuery() {
  return validator("query", (value, c) => {
    const result = netWorthViewSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The signed-in user's assets, debt and net worth, from their Balance Snapshots. */
export function netWorthRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", viewQuery(), async (c) => {
    return c.json(await getNetWorth(getDb(), c.get("user").id, c.req.valid("query")), 200);
  });
}
