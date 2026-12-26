import { balanceSnapshotCreateSchema, balanceSnapshotUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { createBalanceSnapshot, deleteBalanceSnapshot, updateBalanceSnapshot } from "../balance-snapshots";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** Another Household's Balance Snapshots answer 404, as if they didn't exist. */
export function balanceSnapshotsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .post("/", jsonBody(balanceSnapshotCreateSchema), async (c) => {
      const result = await createBalanceSnapshot(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(balanceSnapshotUpdateSchema), async (c) => {
      const result = await updateBalanceSnapshot(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteBalanceSnapshot(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
