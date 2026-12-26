import { transferCreateSchema, transferFilterSchema, transferUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { createTransfer, deleteTransfer, listTransfers, updateTransfer } from "../transfers";
import { failureResponse } from "./budget-failure";

/** Another Household's Transfers answer 404, as if they didn't exist. */
export function transfersRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", queryParams(transferFilterSchema), async (c) => {
      return c.json(await listTransfers(getDb(), c.get("caller").householdId, c.req.valid("query")), 200);
    })
    .post("/", jsonBody(transferCreateSchema), async (c) => {
      const result = await createTransfer(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(transferUpdateSchema), async (c) => {
      const result = await updateTransfer(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteTransfer(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
