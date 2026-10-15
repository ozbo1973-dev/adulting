import { Hono } from "hono";
import type { SessionEnv } from "../middleware/require-session";

export function meRoutes() {
  return new Hono<SessionEnv>().get("/", (c) => {
    const { id, name, email } = c.get("user");
    return c.json({ id, name, email }, 200);
  });
}
