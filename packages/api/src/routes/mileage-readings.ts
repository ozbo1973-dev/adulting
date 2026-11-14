import { mileageReadingCreateSchema, mileageReadingUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { createMileageReading, deleteMileageReading, updateMileageReading } from "../vehicles";
import { vehicleFailureResponse } from "./vehicle-failure";

/** The signed-in user's Mileage Readings; another Household's answer 404, as if they didn't exist. */
export function mileageReadingsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .post("/", jsonBody(mileageReadingCreateSchema), async (c) => {
      const result = await createMileageReading(getDb(), c.get("caller"), c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(mileageReadingUpdateSchema), async (c) => {
      const result = await updateMileageReading(getDb(), c.get("caller"), c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteMileageReading(getDb(), c.get("caller"), c.req.valid("param").id);
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.body(null, 204);
    });
}
