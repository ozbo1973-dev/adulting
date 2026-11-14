import { serviceRecordCreateSchema, serviceRecordFilterSchema, serviceRecordUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { createServiceRecord, deleteServiceRecord, listServiceRecords, updateServiceRecord } from "../service-records";
import { vehicleFailureResponse } from "./vehicle-failure";

/** The signed-in user's Service Records; another Household's answer 404, as if they didn't exist. */
export function serviceRecordsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", queryParams(serviceRecordFilterSchema), async (c) => {
      return c.json(await listServiceRecords(getDb(), c.get("caller"), c.req.valid("query")), 200);
    })
    .post("/", jsonBody(serviceRecordCreateSchema), async (c) => {
      const result = await createServiceRecord(getDb(), c.get("caller"), c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(serviceRecordUpdateSchema), async (c) => {
      const result = await updateServiceRecord(getDb(), c.get("caller"), c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteServiceRecord(getDb(), c.get("caller"), c.req.valid("param").id);
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.body(null, 204);
    });
}
