import { supportAccessNoticeDismissSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { dismissSupportAccessNotice, supportAccessNoticeFor } from "../support-access-notice";

/** Dismissing the banner is refused during Support Access. */
export function supportAccessNoticeRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(
        { notice: await supportAccessNoticeFor(getDb(), { user: c.get("user"), session: c.get("session") }) },
        200,
      );
    })
    .post("/dismiss", jsonBody(supportAccessNoticeDismissSchema), async (c) => {
      await dismissSupportAccessNotice(getDb(), c.get("user").id, new Date(c.req.valid("json").at));
      return c.json({ dismissed: true }, 200);
    });
}
