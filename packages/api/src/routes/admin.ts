import { adminUserFilterSchema } from "@adulting/validation";
import { Hono } from "hono";
import { listUsers } from "../admin-users";
import type { AppDeps } from "../app";
import { queryParams } from "../contract-params";
import { requireAdministrator, type AdministratorEnv } from "../middleware/require-session";

/** The admin area's API. Every route under it is for signed-in Administrators only. */
export function adminRoutes({ getAuth, getDb }: AppDeps) {
  return (
    new Hono<AdministratorEnv>()
      .use(requireAdministrator(getAuth))
      // The signed-in Administrator.
      .get("/", (c) => {
        const { id, name, email } = c.get("user");
        return c.json({ id, name, email }, 200);
      })
      // Every user, or those matching `?search=` by name or email.
      .get("/users", queryParams(adminUserFilterSchema), async (c) => {
        const users = await listUsers(getDb(), c.req.valid("query"));
        return c.json({ users }, 200);
      })
  );
}
