import { createApp } from "@adulting/api";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { getInviteMail, getReminderMailer } from "@/server/email";
import { getServerEnv } from "@/server/env";

export const runtime = "nodejs";

// One Hono app serves Better Auth at /api/auth/* and the versioned API at /api/v1/*.
const app = createApp({
  getDb,
  getAuth,
  getQStashSigningKeys: () => getServerEnv().qstashSigningKeys,
  getReminderMailer,
  getInviteMail,
  isGoogleCalendarEnabled: () => getServerEnv().googleCalendarEnabled,
  isOutlookCalendarEnabled: () => getServerEnv().outlookCalendarEnabled,
});

// Pass only the Request: Next's second argument (route context) is not Hono's env.
const handler = (req: Request) => app.fetch(req);

// Next answers 405 to any method not exported here, so export each one the API serves (route.test.ts checks).
export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
