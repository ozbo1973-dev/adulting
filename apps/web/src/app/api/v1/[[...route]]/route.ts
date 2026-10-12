import { createApp } from "@adulting/api";
import { getDb } from "@/server/db";

export const runtime = "nodejs";

const app = createApp({ getDb });

// Pass only the Request: Next's second argument (route context) is not Hono's env.
const handler = (req: Request) => app.fetch(req);

// Export each HTTP method as routes using it are added.
export const GET = handler;
