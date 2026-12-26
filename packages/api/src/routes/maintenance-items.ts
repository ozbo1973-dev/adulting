import {
  maintenanceItemCreateSchema,
  maintenanceItemFilterSchema,
  maintenanceItemUpdateSchema,
} from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import {
  createMaintenanceItem,
  deleteMaintenanceItem,
  listMaintenanceItems,
  updateMaintenanceItem,
} from "../maintenance-items";
import type { SessionEnv } from "../middleware/require-session";
import { vehicleFailureResponse } from "./vehicle-failure";

/** Another Household's Maintenance Items answer 404, as if they didn't exist. */
export function maintenanceItemsRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>()
    .get("/", queryParams(maintenanceItemFilterSchema), async (c) => {
      return c.json(await listMaintenanceItems(getDb(), c.get("caller"), c.req.valid("query")), 200);
    })
    .post("/", jsonBody(maintenanceItemCreateSchema), async (c) => {
      const result = await createMaintenanceItem(getDb(), c.get("caller"), c.req.valid("json"));
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(maintenanceItemUpdateSchema), async (c) => {
      const result = await updateMaintenanceItem(
        getDb(),
        c.get("caller"),
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteMaintenanceItem(getDb(), c.get("caller"), c.req.valid("param").id);
      if (isFailure(result)) return vehicleFailureResponse(c, result);
      return c.body(null, 204);
    });
}
