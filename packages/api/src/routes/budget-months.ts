import { budgetMonthCreateSchema, budgetMonthViewSchema, monthSchema, plannedAmountSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { createBudgetMonth, getBudgetMonth, listBudgetMonths, planCategory, unplanCategory } from "../budget-months";
import { routeParams } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { getMonthlySummary } from "../monthly-summary";
import { failureResponse } from "./budget-failure";

const monthParamSchema = z.object({ month: monthSchema });

/** Which of the Budget's Collections to view, from the query string; a malformed one is a 400 with Zod's issues. */
function viewQuery() {
  return validator("query", (value, c) => {
    const result = budgetMonthViewSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

const plannedCategoryParamSchema = z.object({ month: monthSchema, categoryId: z.uuid() });

/** The signed-in user's Budget Months, by "YYYY-MM"; another user's answer 404, as if they didn't exist. */
export function budgetMonthsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await listBudgetMonths(getDb(), c.get("user").id), 200);
    })
    .post("/", jsonBody(budgetMonthCreateSchema), async (c) => {
      const result = await createBudgetMonth(getDb(), c.get("user").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .get("/:month", routeParams(monthParamSchema), viewQuery(), async (c) => {
      const month = await getBudgetMonth(getDb(), c.get("user").id, c.req.valid("param").month, c.req.valid("query"));
      if (!month) return c.json({ error: "not_found" } as const, 404);
      return c.json(month, 200);
    })
    .get("/:month/summary", routeParams(monthParamSchema), viewQuery(), async (c) => {
      const result = await getMonthlySummary(getDb(), c.get("user").id, c.req.valid("param").month, c.req.valid("query"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .put("/:month/categories/:categoryId", routeParams(plannedCategoryParamSchema), jsonBody(plannedAmountSchema), async (c) => {
      const { month, categoryId } = c.req.valid("param");
      const result = await planCategory(getDb(), c.get("user").id, month, categoryId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:month/categories/:categoryId", routeParams(plannedCategoryParamSchema), async (c) => {
      const { month, categoryId } = c.req.valid("param");
      const result = await unplanCategory(getDb(), c.get("user").id, month, categoryId);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
