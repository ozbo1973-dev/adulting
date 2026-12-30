import { feedbackCreateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { jsonBody } from "../contract-params";
import { sendFeedback, tooMuchFeedbackMessage } from "../feedback";
import type { SessionEnv } from "../middleware/require-session";

/** The browser is read from the request, not the body. */
export function feedbackRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().post("/", jsonBody(feedbackCreateSchema), async (c) => {
    const result = await sendFeedback(getDb(), c.get("caller"), c.req.valid("json"), c.req.header("user-agent"));
    if (!result.sent) {
      const waitMs = Math.max(0, result.retryAt.getTime() - Date.now());
      c.header("Retry-After", String(Math.ceil(waitMs / 1000)));
      return c.json(
        {
          error: "too_much_feedback",
          message: tooMuchFeedbackMessage(waitMs),
          retryAt: result.retryAt.toISOString(),
        } as const,
        429,
      );
    }
    return c.body(null, 201);
  });
}
