import { budgetMonthCreateSchema, budgetMonthViewSchema, monthSchema, plannedAmountSchema } from "@adulting/validation";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import {
  createBudgetMonth,
  getBudgetMonth,
  listBudgetMonths,
  planCategory,
  removeBudgetMonth,
  unplanCategory,
} from "../budget-months";
import { routeParams } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { getMonthlySummary } from "../monthly-summary";
import { failureResponse } from "./budget-failure";

const monthParamSchema = z.object({ month: monthSchema });

const plannedCategoryParamSchema = z.object({ month: monthSchema, categoryId: z.uuid() });

/** Budget Months are addressed by "YYYY-MM"; another Household's answer 404, as if they didn't exist. */
export function budgetMonthsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await listBudgetMonths(getDb(), c.get("caller").householdId), 200);
    })
    .post("/", jsonBody(budgetMonthCreateSchema), async (c) => {
      const result = await createBudgetMonth(getDb(), c.get("caller").householdId, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 201);
    })
    .get("/:month", routeParams(monthParamSchema), queryParams(budgetMonthViewSchema), async (c) => {
      const month = await getBudgetMonth(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").month,
        c.req.valid("query"),
      );
      if (!month) return c.json({ error: "not_found" } as const, 404);
      return c.json(month, 200);
    })
    .delete("/:month", routeParams(monthParamSchema), async (c) => {
      const result = await removeBudgetMonth(getDb(), c.get("caller").householdId, c.req.valid("param").month);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    })
    .get("/:month/summary", routeParams(monthParamSchema), queryParams(budgetMonthViewSchema), async (c) => {
      const result = await getMonthlySummary(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").month,
        c.req.valid("query"),
      );
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .put(
      "/:month/categories/:categoryId",
      routeParams(plannedCategoryParamSchema),
      jsonBody(plannedAmountSchema),
      async (c) => {
        const { month, categoryId } = c.req.valid("param");
        const result = await planCategory(getDb(), c.get("caller").householdId, month, categoryId, c.req.valid("json"));
        if (isFailure(result)) return failureResponse(c, result);
        return c.json(result, 200);
      },
    )
    .delete("/:month/categories/:categoryId", routeParams(plannedCategoryParamSchema), async (c) => {
      const { month, categoryId } = c.req.valid("param");
      const result = await unplanCategory(getDb(), c.get("caller").householdId, month, categoryId);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
