import { vehicleCreateSchema, vehicleFilterSchema, vehicleUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";
import { createVehicle, getVehicle, listVehicles, updateVehicle } from "../vehicles";
import { vehicleFailureResponse } from "./vehicle-failure";

/** The signed-in user's Vehicles; another Household's answer 404, as if they didn't exist. */
export function vehiclesRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", queryParams(vehicleFilterSchema), async (c) => {
      return c.json(await listVehicles(getDb(), c.get("caller"), c.req.valid("query")), 200);
    })
    .get("/:id", idParam(), async (c) => {
      const vehicle = await getVehicle(getDb(), c.get("caller"), c.req.valid("param").id);
      if (!vehicle) return c.json({ error: "not_found" } as const, 404);
      return c.json(vehicle, 200);
    })
    .post("/", jsonBody(vehicleCreateSchema), async (c) => {
      return c.json(await createVehicle(getDb(), c.get("caller"), c.req.valid("json")), 201);
    })
    .patch("/:id", idParam(), jsonBody(vehicleUpdateSchema), async (c) => {
      const result = await updateVehicle(getDb(), c.get("caller"), c.req.valid("param").id, c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 200);
    });
}
