import { feedbackCreateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { jsonBody } from "../contract-params";
import { sendFeedback } from "../feedback";
import type { SessionEnv } from "../middleware/require-session";

/** The browser is read from the request, not the body. */
export function feedbackRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().post("/", jsonBody(feedbackCreateSchema), async (c) => {
    await sendFeedback(getDb(), c.get("caller"), c.req.valid("json"), c.req.header("user-agent"));
    return c.body(null, 201);
  });
}
