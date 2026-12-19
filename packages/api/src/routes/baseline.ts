import { baselineInputSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { deleteBaseline, saveBaseline } from "../baseline";
import { getBaselineRun } from "../baseline-run";
import { isFailure } from "../failure";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** The Household's Baselines: read as a run of years, oldest first; saved as a whole run, answered the same way; and removed. */
export function baselineRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      const years = await getBaselineRun(getDb(), c.get("caller").householdId);
      return c.json({ years }, 200);
    })
    .put("/", jsonBody(baselineInputSchema), async (c) => {
      const result = await saveBaseline(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json({ years: result }, 200);
    })
    .delete("/", async (c) => {
      const result = await deleteBaseline(getDb(), c.get("caller").householdId);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
