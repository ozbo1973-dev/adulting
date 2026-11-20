import { Hono } from "hono";
import type { AppDeps } from "../app";
import type { SessionEnv } from "../middleware/require-session";
import { getSupportAccess, switchOffSupportAccess, switchOnSupportAccess } from "../support-access";

/** The signed-in user's own Support Access; there is no way to address another user's. */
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
