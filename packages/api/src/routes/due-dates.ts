import { dueDateCreateSchema, dueDateUpdateSchema, transactionCreateSchema } from "@adulting/validation";
import { Hono } from "hono";
import { createFactory } from "hono/factory";
import { z } from "zod";
import type { AppDeps } from "../app";
import { jsonBody } from "../contract-params";
import {
  createDueDate,
  deleteDueDate,
  listDueDates,
  listUpcomingDueDates,
  recordPaidDateTransaction,
  setDueDatePaid,
  updateDueDate,
  type DueDateFailure,
} from "../due-dates";
import { isFailure } from "../failure";
import { idParam, routeParams } from "../id-param";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse as transactionFailureResponse } from "./budget-failure";
import { refuseWith, type Refusal } from "./refusal";

/**
 * How each failure of a change to a Due Date is answered: a missing one, or another user's Account or Category, is not
 * found.
 */
function refusalFor(failure: DueDateFailure): Refusal {
  switch (failure.error) {
    case "not_found":
    case "account_not_found":
    case "category_not_found":
      return { status: 404 };
    case "category_not_expense":
      return { status: 400, message: "Choose an expense category. A due date can't have an income one." };
    case "category_archived":
      return { status: 409, message: "This category is archived. Restore it before using it again." };
    case "not_due_on_date":
      return { status: 400, message: "Choose a date this is due on." };
    case "not_paid":
      return { status: 409, message: "Mark this date paid before recording its transaction." };
    case "transaction_recorded":
      return { status: 409, message: "This date's transaction is already recorded." };
  }
}

/** One date of a Due Date: a date that isn't one names nothing. */
const paidDateParamSchema = z.object({ id: z.uuid(), date: z.iso.date() });

/** The response for a change to a Due Date that didn't happen. */
const failureResponse = refuseWith(refusalFor);

/** The signed-in user's Due Dates; another user's answer 404, as if they didn't exist. */
export function dueDatesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await listDueDates(getDb(), c.get("user").id), 200);
    })
    .get("/upcoming", async (c) => {
      return c.json(await listUpcomingDueDates(getDb(), c.get("user").id), 200);
    })
    .post("/", jsonBody(dueDateCreateSchema), async (c) => {
      const result = await createDueDate(getDb(), c.get("user").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(dueDateUpdateSchema), async (c) => {
      const result = await updateDueDate(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteDueDate(getDb(), c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    })
    // Marks one of its dates paid; marking it again changes nothing.
    .put("/:id/paid/:date", ...setPaidHandlers(getDb, true))
    // Undoes marking one of its dates paid.
    .delete("/:id/paid/:date", ...setPaidHandlers(getDb, false))
    // Records the Transaction a paid date offered, linked to that date.
    .post("/:id/paid/:date/transaction", routeParams(paidDateParamSchema), jsonBody(transactionCreateSchema), async (c) => {
      const { id, date } = c.req.valid("param");
      const result = await recordPaidDateTransaction(getDb(), c.get("user").id, id, date, c.req.valid("json"));
      if (!isFailure(result)) return c.json(result, 201);
      if (result.error === "transaction_refused") return transactionFailureResponse(c, result.failure);
      return failureResponse(c, result);
    });
}

/** The handlers that mark one date of a Due Date paid, or with `paid` false undo that. */
function setPaidHandlers(getDb: AppDeps["getDb"], paid: boolean) {
  return createFactory<SessionEnv>().createHandlers(routeParams(paidDateParamSchema), async (c) => {
    const { id, date } = c.req.valid("param");
    const result = await setDueDatePaid(getDb(), c.get("user").id, id, date, paid);
    if (isFailure(result)) return failureResponse(c, result);
    return c.json(result, 200);
  });
}
