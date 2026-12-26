import { preferencesUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import type { SessionEnv } from "../middleware/require-session";
import { jsonBody } from "../contract-params";
import { changesOwnerOnlySetting } from "../household-settings";
import { getPreferences, updatePreferences } from "../preferences";

/** The signed-in user's own preferences; there is no way to address another user's. */
export function preferencesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await getPreferences(getDb(), c.get("user").id), 200);
    })
    .patch("/", jsonBody(preferencesUpdateSchema), async (c) => {
      const update = c.req.valid("json");
      if (c.get("caller").role !== "owner" && changesOwnerOnlySetting(update)) {
        return c.json(
          { error: "owner_only", message: "Only the Household's Owner can change the due-soon window." } as const,
          403,
        );
      }
      return c.json(await updatePreferences(getDb(), c.get("user").id, update), 200);
    });
}
