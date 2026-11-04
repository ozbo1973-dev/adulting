import { preferencesUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import type { SessionEnv } from "../middleware/require-session";
import { getPreferences, updatePreferences } from "../preferences";
import { jsonBody } from "../contract-params";

/** The signed-in user's own preferences; there is no way to address another user's. */
export function preferencesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await getPreferences(getDb(), c.get("user").id), 200);
    })
    .patch("/", jsonBody(preferencesUpdateSchema), async (c) => {
      return c.json(await updatePreferences(getDb(), c.get("user").id, c.req.valid("json")), 200);
    });
}
