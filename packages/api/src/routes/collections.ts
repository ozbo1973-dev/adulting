import { collectionInputSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { createCollection, deleteCollection, renameCollection } from "../budget";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";

/** The signed-in user's Collections; another user's answer 404, as if they didn't exist. */
export function collectionsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .post("/", jsonBody(collectionInputSchema), async (c) => {
      return c.json(await createCollection(getDb(), c.get("user").id, c.req.valid("json")), 201);
    })
    .patch("/:id", idParam(), jsonBody(collectionInputSchema), async (c) => {
      const collection = await renameCollection(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (!collection) return c.json({ error: "not_found" } as const, 404);
      return c.json(collection, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteCollection(getDb(), c.get("user").id, c.req.valid("param").id);
      if (result.deleted) return c.body(null, 204);
      if (result.reason === "not_found") return c.json({ error: "not_found" } as const, 404);
      const accounts = result.accounts === 1 ? "1 account" : `${result.accounts} accounts`;
      return c.json(
        {
          error: "collection_not_empty",
          message: `Move or delete this collection's ${accounts} before deleting it.`,
        } as const,
        409,
      );
    });
}
