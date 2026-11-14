import { investmentsViewSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { queryParams } from "../contract-params";
import { getInvestments } from "../investments";
import type { SessionEnv } from "../middleware/require-session";

/** The Household's Investment, Retirement and Insurance Account balances, from their Balance Snapshots. */
export function investmentsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", queryParams(investmentsViewSchema), async (c) => {
    return c.json(await getInvestments(getDb(), c.get("caller").householdId, c.req.valid("query")), 200);
  });
}
