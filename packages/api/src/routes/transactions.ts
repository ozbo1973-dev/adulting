import { transactionCreateSchema, transactionFilterSchema, transactionUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { createTransaction, deleteTransaction, listTransactions, updateTransaction } from "../transactions";
import { failureResponse } from "./budget-failure";

/** The list's filters from the query string; one that can't match anything is a 400 with Zod's issues. */
function filterQuery() {
  return validator("query", (value, c) => {
    const result = transactionFilterSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The signed-in user's Transactions; another user's answer 404, as if they didn't exist. */
export function transactionsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", filterQuery(), async (c) => {
      return c.json(await listTransactions(getDb(), c.get("user").id, c.req.valid("query")), 200);
    })
    .post("/", jsonBody(transactionCreateSchema), async (c) => {
      const result = await createTransaction(getDb(), c.get("user").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(transactionUpdateSchema), async (c) => {
      const result = await updateTransaction(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteTransaction(getDb(), c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
