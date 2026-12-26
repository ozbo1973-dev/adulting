import { Hono } from "hono";
import type { AppDeps } from "../app";
import { getBudget } from "../budget";
import type { SessionEnv } from "../middleware/require-session";

/** There is no way to address another Household's Budget. */
export function budgetRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", async (c) => {
    return c.json(await getBudget(getDb(), c.get("caller").householdId), 200);
  });
}
