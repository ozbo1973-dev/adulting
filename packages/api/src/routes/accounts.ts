import { accountCreateSchema, accountUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { getAccount } from "../balance-snapshots";
import { createAccount, deleteAccount, updateAccount } from "../budget";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** Another Household's Accounts answer 404, as if they didn't exist. */
export function accountsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/:id", idParam(), async (c) => {
      const account = await getAccount(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (!account) return c.json({ error: "not_found" } as const, 404);
      return c.json(account, 200);
    })
    .post("/", jsonBody(accountCreateSchema), async (c) => {
      const result = await createAccount(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(accountUpdateSchema), async (c) => {
      const result = await updateAccount(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteAccount(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
