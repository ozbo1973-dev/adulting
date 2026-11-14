import { yearTotalsViewSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { queryParams } from "../contract-params";
import { isFailure } from "../failure";
import type { SessionEnv } from "../middleware/require-session";
import { getYearTotals } from "../year-totals";
import { failureResponse } from "./budget-failure";

/** The Household's totals for one calendar year: cash flow from Transactions, balance movements from snapshots. */
export function yearTotalsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", queryParams(yearTotalsViewSchema), async (c) => {
    const result = await getYearTotals(getDb(), c.get("caller").householdId, c.req.valid("query"));
    if (isFailure(result)) return failureResponse(c, result);
    return c.json(result, 200);
  });
}
