import { appointmentCreateSchema, appointmentFilterSchema, appointmentUpdateSchema } from "@adulting/validation";
import type { Context } from "hono";
import { Hono } from "hono";
import { validator } from "hono/validator";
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
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";
import { outlookCalendarProvider } from "../outlook-calendar";

/** Which Appointments to list, from the query string; anything else is a 400 with Zod's issues. */
function filterQuery() {
  return validator("query", (value, c) => {
    const result = appointmentFilterSchema.safeParse(value);
    if (!result.success) return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    return result.data;
  });
}

/** The response for a change to an Appointment that didn't happen; "not found" carries no message. */
function appointmentFailureResponse(c: Context, failure: AppointmentFailure) {
  switch (failure.error) {
    case "not_found":
      return c.json({ error: failure.error }, 404);
    case "link_not_found":
      return c.json({ error: failure.error, message: "Choose one of your vehicles or maintenance items." }, 400);
    case "item_not_on_vehicle":
      return c.json({ error: failure.error, message: "Choose a maintenance item of that vehicle." }, 400);
    case "calendar_not_found":
      return c.json({ error: failure.error, message: "Choose one of your connected calendars." }, 400);
  }
}

/**
 * The signed-in user's Appointments; another user's answer 404, as if they didn't exist. While connected calendars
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
    .get("/", filterQuery(), async (c) => {
      return c.json(await listAppointments(getDb(), c.get("user").id, c.req.valid("query")), 200);
    })
    .get("/:id", idParam(), async (c) => {
      const appointment = await getAppointment(getDb(), c.get("user").id, c.req.valid("param").id);
      if (!appointment) return c.json({ error: "not_found" } as const, 404);
      return c.json(appointment, 200);
    })
    .get("/:id/ics", idParam(), async (c) => {
      const file = await appointmentCalendarFile(getDb(), c.get("user").id, c.req.valid("param").id);
      if (!file) return c.json({ error: "not_found" } as const, 404);
      return c.body(file.ics, 200, {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": `attachment; filename="${file.filename}"`,
      });
    })
    .post("/", jsonBody(appointmentCreateSchema), async (c) => {
      const result = await createAppointment(getDb(), c.get("user").id, c.req.valid("json"), calendarProviders());
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.json(result, 201);
    })
    .patch("/:id", idParam(), jsonBody(appointmentUpdateSchema), async (c) => {
      const result = await updateAppointment(
        getDb(),
        c.get("user").id,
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
      const result = await retryAppointmentCalendar(getDb(), providers, c.get("user").id, c.req.valid("param").id);
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/:id", idParam(), async (c) => {
      const result = await deleteAppointment(getDb(), c.get("user").id, c.req.valid("param").id, calendarProviders());
      if (isFailure(result)) return appointmentFailureResponse(c, result);
      return c.body(null, 204);
    });
}
