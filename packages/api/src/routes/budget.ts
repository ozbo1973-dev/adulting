import { Hono } from "hono";
import type { AppDeps } from "../app";
import { getBudget } from "../budget";
import type { SessionEnv } from "../middleware/require-session";

/** The signed-in user's own Budget; there is no way to address another user's. */
export function budgetRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", async (c) => {
    return c.json(await getBudget(getDb(), c.get("user").id), 200);
  });
}
