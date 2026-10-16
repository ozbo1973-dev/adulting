import { categoryCreateSchema, categoryRenameSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../budget";
import { createCategory, deleteCategory, listCategories, renameCategory } from "../categories";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** The signed-in user's Categories; another user's answer 404, as if they didn't exist. */
export function categoriesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await listCategories(getDb(), c.get("user").id), 200);
    })
    .post("/", jsonBody(categoryCreateSchema), async (c) => {
      return c.json(await createCategory(getDb(), c.get("user").id, c.req.valid("json")), 201);
    })
    .patch("/:id", idParam(), jsonBody(categoryRenameSchema), async (c) => {
      const result = await renameCategory(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteCategory(getDb(), c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
