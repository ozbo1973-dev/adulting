import { categoryCreateSchema, categoryFilterSchema, categoryUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { createCategory, deleteCategory, listCategoriesWithUse, updateCategory } from "../categories";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** Which Categories to list, from the query string; anything else is a 400 with Zod's issues. */
function filterQuery() {
  return validator("query", (value, c) => {
    const result = categoryFilterSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The signed-in user's Categories; another user's answer 404, as if they didn't exist. */
export function categoriesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", filterQuery(), async (c) => {
      return c.json(await listCategoriesWithUse(getDb(), c.get("user").id, c.req.valid("query")), 200);
    })
    .post("/", jsonBody(categoryCreateSchema), async (c) => {
      return c.json(await createCategory(getDb(), c.get("user").id, c.req.valid("json")), 201);
    })
    .patch("/:id", idParam(), jsonBody(categoryUpdateSchema), async (c) => {
      const result = await updateCategory(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteCategory(getDb(), c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
