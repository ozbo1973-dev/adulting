import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import type { SessionEnv } from "../middleware/require-session";
import { endSupportAccessSession } from "../support-access-sessions";

/** The Support Access session an Administrator is using, from inside it (it's started from the admin area). */
export function supportAccessSessionRoutes({ getAuth, getDb }: AppDeps) {
  // End: back to the Administrator's own session, whose cookies the response sets. A user's own session has none to end.
  return new Hono<SessionEnv>().delete("/", async (c) => {
    const viewing = { user: c.get("user"), session: c.get("session") };
    const result = await endSupportAccessSession(getDb(), getAuth(), viewing, c.req.raw.headers);
    if (isFailure(result)) return c.json(result, 404);
    for (const cookie of result.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
    return c.json(result.body, 200);
  });
}
