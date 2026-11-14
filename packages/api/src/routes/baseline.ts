import { baselineInputSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { deleteBaseline, getBaseline, saveBaseline } from "../baseline";
import { isFailure } from "../failure";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** The Household's one Baseline: read, saved whole (created, edited or moved), and removed. */
export function baselineRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      const baseline = await getBaseline(getDb(), c.get("caller").householdId);
      if (!baseline) return c.json({ error: "not_found" } as const, 404);
      return c.json(baseline, 200);
    })
    .put("/", jsonBody(baselineInputSchema), async (c) => {
      const result = await saveBaseline(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/", async (c) => {
      const result = await deleteBaseline(getDb(), c.get("caller").householdId);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
