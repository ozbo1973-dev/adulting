import { appointmentCreateSchema, appointmentFilterSchema, appointmentUpdateSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import {
  appointmentCalendarFile,
  createAppointment,
  deleteAppointment,
  getAppointment,
  listAppointments,
  retryAppointmentCalendar,
  updateAppointment,
  type AppointmentFailure,
} from "../appointments";
import type { CalendarProviders } from "../calendar-sync";
import { isFailure } from "../failure";
import { calendarSwitchesOf, enabledCalendarProviders } from "../calendar-connections";
import { googleCalendarProvider } from "../google-calendar";
import { idParam } from "../id-param";
import { jsonBody, queryParams } from "../contract-params";
import { callerOf, type SessionEnv } from "../middleware/require-session";
import { outlookCalendarProvider } from "../outlook-calendar";
import { refuseWith, type Refusal } from "./refusal";

/** How each failure of a change to an Appointment is answered. */
function refusalFor(failure: AppointmentFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "link_not_found":
      return { status: 400, message: "Choose one of your vehicles or maintenance items." };
    case "item_not_on_vehicle":
      return { status: 400, message: "Choose a maintenance item of that vehicle." };
    case "calendar_not_found":
      return { status: 400, message: "Choose one of your connected calendars." };
    case "calendar_not_yours":
      return { status: 400, message: "Only the person whose calendar it's on can move it or take it off." };
  }
}

/** The response for a change to an Appointment that didn't happen. */
const appointmentFailureResponse = refuseWith(refusalFor);

/**
 * The signed-in user's Appointments; another Household's answer 404, as if they didn't exist. While connected calendars
 * are switched on, each is kept in step with its event on the calendar it's added to.
 */
export function appointmentsRoutes(deps: AppDeps) {
  const { getDb, getAuth } = deps;
  const providerOf = { google: googleCalendarProvider, microsoft: outlookCalendarProvider };
  /** The providers switched on, by Better Auth provider id; undefined while none is. */
  const calendarProviders = (): CalendarProviders | undefined => {
    const enabled = enabledCalendarProviders(calendarSwitchesOf(deps));
    if (enabled.length === 0) return undefined;
    return Object.fromEntries(enabled.map((provider) => [provider, providerOf[provider](getAuth())]));
  };

  return new Hono<SessionEnv>()
    .get("/", queryParams(appointmentFilterSchema), async (c) => {
      return c.json(await listAppointments(getDb(), callerOf(c), c.req.valid("query")), 200);
    })
    .get("/:id", idParam(), async (c) => {
      const appointment = await getAppointment(getDb(), callerOf(c), c.req.valid("param").id);
      if (!appointment) return c.json({ error: "not_found" } as const, 404);
      return c.json(appointment, 200);
    })
    .get("/:id/ics", idParam(), async (c) => {
      const file = await appointmentCalendarFile(getDb(), callerOf(c), c.req.valid("param").id);
      if (!file) return c.json({ error: "not_found" } as const, 404);
      return c.body(file.ics, 200, {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": `attachment; filename="${file.filename}"`,
      });
    })
    .post("/", jsonBody(appointmentCreateSchema), async (c) => {
      const result = await createAppointment(getDb(), callerOf(c), c.req.valid("json"), calendarProviders());
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(appointmentUpdateSchema), async (c) => {
      const result = await updateAppointment(
        getDb(),
        callerOf(c),
        c.req.valid("param").id,
        c.req.valid("json"),
        calendarProviders(),
      );
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.json(result, 200);
    })
    .post("/:id/calendar/retry", idParam(), async (c) => {
      const providers = calendarProviders();
      if (!providers) return c.json({ error: "not_found" } as const, 404);
      const result = await retryAppointmentCalendar(getDb(), providers, callerOf(c), c.req.valid("param").id);
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteAppointment(getDb(), callerOf(c), c.req.valid("param").id, calendarProviders());
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.body(null, 204);
    });
}
