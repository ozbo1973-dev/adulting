import { accountCreateSchema, accountUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { createAccount, deleteAccount, updateAccount } from "../budget";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";

/** The signed-in user's Accounts; another user's answer 404, as if they didn't exist. */
export function accountsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .post("/", jsonBody(accountCreateSchema), async (c) => {
      const account = await createAccount(getDb(), c.get("user").id, c.req.valid("json"));
      if (!account) return c.json({ error: "collection_not_found" } as const, 404);
      return c.json(account, 201);
    })
    .patch("/:id", idParam(), jsonBody(accountUpdateSchema), async (c) => {
      const result = await updateAccount(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (result === "not_found" || result === "collection_not_found") return c.json({ error: result } as const, 404);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      if (!(await deleteAccount(getDb(), c.get("user").id, c.req.valid("param").id))) {
        return c.json({ error: "not_found" } as const, 404);
      }
      return c.body(null, 204);
    });
}
