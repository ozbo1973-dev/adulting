import { transactionCreateSchema, transactionFilterSchema, transactionUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { createTransaction, deleteTransaction, listTransactions, updateTransaction } from "../transactions";
import { failureResponse } from "./budget-failure";

/** Another Household's Transactions answer 404, as if they didn't exist. */
export function transactionsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", queryParams(transactionFilterSchema), async (c) => {
      return c.json(await listTransactions(getDb(), c.get("caller").householdId, c.req.valid("query")), 200);
    })
    .post("/", jsonBody(transactionCreateSchema), async (c) => {
      const result = await createTransaction(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(transactionUpdateSchema), async (c) => {
      const result = await updateTransaction(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteTransaction(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
