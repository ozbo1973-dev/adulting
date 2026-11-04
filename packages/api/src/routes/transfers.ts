import { transferCreateSchema, transferFilterSchema, transferUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { createTransfer, deleteTransfer, listTransfers, updateTransfer } from "../transfers";
import { failureResponse } from "./budget-failure";

/** The list's filters from the query string; one that can't match anything is a 400 with Zod's issues. */
function filterQuery() {
  return validator("query", (value, c) => {
    const result = transferFilterSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The signed-in user's Transfers; another user's answer 404, as if they didn't exist. */
export function transfersRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", filterQuery(), async (c) => {
      return c.json(await listTransfers(getDb(), c.get("user").id, c.req.valid("query")), 200);
    })
    .post("/", jsonBody(transferCreateSchema), async (c) => {
      const result = await createTransfer(getDb(), c.get("user").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(transferUpdateSchema), async (c) => {
      const result = await updateTransfer(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteTransfer(getDb(), c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
