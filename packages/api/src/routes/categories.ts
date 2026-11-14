import { categoryCreateSchema, categoryFilterSchema, categoryUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { createCategory, deleteCategory, listCategoriesWithUse, updateCategory } from "../categories";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** The Household's Categories; another Household's answer 404, as if they didn't exist. */
export function categoriesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", queryParams(categoryFilterSchema), async (c) => {
      return c.json(await listCategoriesWithUse(getDb(), c.get("caller"), c.req.valid("query")), 200);
    })
    .post("/", jsonBody(categoryCreateSchema), async (c) => {
      return c.json(await createCategory(getDb(), c.get("caller").householdId, c.req.valid("json")), 201);
    })
    .patch("/:id", idParam(), jsonBody(categoryUpdateSchema), async (c) => {
      const result = await updateCategory(getDb(), c.get("caller"), c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteCategory(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
