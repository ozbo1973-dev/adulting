import type { Context } from "hono";
import type { VehicleFailure } from "../vehicles";

type Refusal = { status: 400 | 404 | 409; message?: string };

/** How each failure is answered; a "not found" carries no message, as if the thing didn't exist. */
function refusalFor(failure: VehicleFailure): Refusal {
  switch (failure.error) {
    case "reading_date_taken":
      return { status: 409, message: "This vehicle already has a mileage reading for that date. Edit that one instead." };
    case "reading_in_future":
      return { status: 400, message: "Enter a date no later than today." };
    case "service_in_future":
      return { status: 400, message: "Enter a service date no later than today." };
    case "item_not_on_vehicle":
      return { status: 400, message: "Choose maintenance items of this vehicle." };
    case "invalid_schedule":
      return { status: 400, message: failure.message };
    case "not_found":
    case "vehicle_not_found":
      return { status: 404 };
  }
}

/** The response for a change to a Vehicle, its readings, Maintenance Items or Service Records that didn't happen. */
export function vehicleFailureResponse(c: Context, failure: VehicleFailure) {
  const { status, message } = refusalFor(failure);
  return c.json(message === undefined ? { error: failure.error } : { error: failure.error, message }, status);
}
