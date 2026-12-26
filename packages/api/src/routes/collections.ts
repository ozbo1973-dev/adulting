import { collectionInputSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { createCollection, deleteCollection, renameCollection } from "../budget";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { failureResponse } from "./budget-failure";

/** Another Household's Collections answer 404, as if they didn't exist. */
export function collectionsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .post("/", jsonBody(collectionInputSchema), async (c) => {
      return c.json(await createCollection(getDb(), c.get("caller").householdId, c.req.valid("json")), 201);
    })
    .patch("/:id", idParam(), jsonBody(collectionInputSchema), async (c) => {
      const result = await renameCollection(
        getDb(),
        c.get("caller").householdId,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (isFailure(result)) return failureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteCollection(getDb(), c.get("caller").householdId, c.req.valid("param").id);
      if (isFailure(result)) return failureResponse(c, result);
      return c.body(null, 204);
    });
}
