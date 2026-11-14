import { Hono } from "hono";
import type { AppDeps } from "../app";
import { getBudget } from "../budget";
import type { SessionEnv } from "../middleware/require-session";

/** The Budget of the signed-in user's Household; there is no way to address another Household's. */
export function budgetRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", async (c) => {
    return c.json(await getBudget(getDb(), c.get("caller").householdId), 200);
  });
}
