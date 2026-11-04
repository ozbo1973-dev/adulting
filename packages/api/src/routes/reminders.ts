import { reminderUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { idParam } from "../id-param";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { listReminders, markAllRemindersRead, unreadReminderCount, updateReminder } from "../reminders";

/** The signed-in user's Reminders inbox; another user's Reminders answer 404, as if they didn't exist. */
export function remindersRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await listReminders(getDb(), c.get("user").id), 200);
    })
    .get("/unread-count", async (c) => {
      return c.json({ count: await unreadReminderCount(getDb(), c.get("user").id) }, 200);
    })
    .post("/read-all", async (c) => {
      await markAllRemindersRead(getDb(), c.get("user").id);
      return c.body(null, 204);
    })
    .patch("/:id", idParam(), jsonBody(reminderUpdateSchema), async (c) => {
      const reminder = await updateReminder(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (!reminder) return c.json({ error: "not_found" } as const, 404);
      return c.json(reminder, 200);
    });
}
