import { profileUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import type { SessionEnv } from "../middleware/require-session";
import { updateProfile, type Profile } from "../profile";
import { jsonBody } from "../contract-params";

export function meRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", (c) => {
      const { id, name, email } = c.get("user");
      return c.json({ id, name, email } satisfies Profile, 200);
    })
    .patch("/", jsonBody(profileUpdateSchema), async (c) => {
      return c.json(await updateProfile(getDb(), c.get("user").id, c.req.valid("json")), 200);
    });
}
