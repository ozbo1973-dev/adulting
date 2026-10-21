import { serviceRecordCreateSchema, serviceRecordFilterSchema, serviceRecordUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { createServiceRecord, deleteServiceRecord, listServiceRecords, updateServiceRecord } from "../service-records";
import { vehicleFailureResponse } from "./vehicle-failure";

/** Which records to list, from the query string; anything else is a 400 with Zod's issues. */
function filterQuery() {
  return validator("query", (value, c) => {
    const result = serviceRecordFilterSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The signed-in user's Service Records; another user's answer 404, as if they didn't exist. */
export function serviceRecordsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", filterQuery(), async (c) => {
      return c.json(await listServiceRecords(getDb(), c.get("user").id, c.req.valid("query")), 200);
    })
    .post("/", jsonBody(serviceRecordCreateSchema), async (c) => {
      const result = await createServiceRecord(getDb(), c.get("user").id, c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(serviceRecordUpdateSchema), async (c) => {
      const result = await updateServiceRecord(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteServiceRecord(getDb(), c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.body(null, 204);
    });
}
