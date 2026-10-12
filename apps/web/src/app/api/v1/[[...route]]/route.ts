import { createApp } from "@adulting/api";
import { handle } from "hono/vercel";
import { getDb } from "@/server/db";

export const runtime = "nodejs";

const handler = handle(createApp({ getDb }));

// Export each HTTP method as routes using it are added.
export const GET = handler;
