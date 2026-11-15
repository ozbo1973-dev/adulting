import { Hono } from "hono";
import type { AppDeps } from "../app";
import { requireAdministrator, type AdministratorEnv } from "../middleware/require-session";

/** The admin area's API. Every route under it is for signed-in Administrators only. */
export function adminRoutes({ getAuth }: AppDeps) {
  return new Hono<AdministratorEnv>()
    .use(requireAdministrator(getAuth))
    // The signed-in Administrator.
    .get("/", (c) => {
      const { id, name, email } = c.get("user");
      return c.json({ id, name, email }, 200);
    });
}
