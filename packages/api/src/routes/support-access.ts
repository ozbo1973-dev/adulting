import { Hono } from "hono";
import type { AppDeps } from "../app";
import type { SessionEnv } from "../middleware/require-session";
import { getSupportAccess, switchOffSupportAccess, switchOnSupportAccess } from "../support-access";

/** There is no way to address another user's Support Access. */
export function supportAccessRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await getSupportAccess(getDb(), c.get("user").id), 200);
    })
    .post("/", async (c) => {
      return c.json(await switchOnSupportAccess(getDb(), c.get("user").id), 200);
    })
    .delete("/", async (c) => {
      return c.json(await switchOffSupportAccess(getDb(), c.get("user").id), 200);
    });
}
