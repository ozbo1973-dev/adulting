import { yearTotalsViewSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import type { SessionEnv } from "../middleware/require-session";
import { getYearTotals } from "../year-totals";
import { failureResponse } from "./budget-failure";

/** The year to view, from the query string; a missing or malformed one is a 400 with Zod's issues. */
function viewQuery() {
  return validator("query", (value, c) => {
    const result = yearTotalsViewSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The signed-in user's totals for one calendar year: cash flow from Transactions, balance movements from snapshots. */
export function yearTotalsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", viewQuery(), async (c) => {
    const result = await getYearTotals(getDb(), c.get("user").id, c.req.valid("query"));
    if (isFailure(result)) return failureResponse(c, result);
    return c.json(result, 200);
  });
}
