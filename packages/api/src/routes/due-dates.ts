import { dueDateCreateSchema, dueDateUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { jsonBody } from "../contract-params";
import {
  createDueDate,
  deleteDueDate,
  listDueDates,
  listUpcomingDueDates,
  updateDueDate,
  type DueDateFailure,
} from "../due-dates";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import type { SessionEnv } from "../middleware/require-session";
import { refuseWith, type Refusal } from "./refusal";

/** How each failure of a change to a Due Date is answered: a missing one, or another user's Account, is not found. */
function refusalFor(failure: DueDateFailure): Refusal {
  switch (failure.error) {
    case "not_found":
    case "account_not_found":
      return { status: 404 };
  }
}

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
    });
}
