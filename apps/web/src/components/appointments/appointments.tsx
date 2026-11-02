"use client";

import type { Appointment, AppointmentCalendar } from "@adulting/api";
import {
  APPOINTMENT_LOCATION_MAX_LENGTH,
  APPOINTMENT_NOTES_MAX_LENGTH,
  APPOINTMENT_TITLE_MAX_LENGTH,
  appointmentCreateSchema,
  appointmentUpdateSchema,
  type CalendarChoice,
} from "@adulting/validation";
import { appointmentLinkLabel, appointmentWhen, reminderOffsetLabel } from "@adulting/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { VariantProps } from "class-variance-authority";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { DeleteButton } from "@/components/finance/delete-button";
import { ReminderChoices } from "@/components/reminders/reminder-choices";
import { useApiAction } from "@/components/finance/use-api-action";
import { Badge, type badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  appointmentFields,
  calendarValue,
  linkOptions,
  linkValue,
  type AppointmentDraft,
  type CalendarOptions,
  type LinkGroup,
} from "./appointment-text";

/**
 * A list of Appointments, each changed in place; `userTimeZone` is the user's now. `calendars` are those they can
 * be added to, while connected calendars are switched on.
 */
export function AppointmentList({
  label,
  appointments,
  links,
  userTimeZone,
  calendars,
}: {
  label: string;
  appointments: Appointment[];
  links: LinkGroup[];
  userTimeZone: string | null;
  calendars?: CalendarOptions;
}) {
  return (
    <Card className="py-0">
      <ul aria-label={label} className="flex flex-col divide-y">
        {appointments.map((appointment) => (
          <AppointmentRow
            key={appointment.id}
            appointment={appointment}
            links={links}
            userTimeZone={userTimeZone}
            calendars={calendars}
          />
        ))}
      </ul>
    </Card>
  );
}

function AppointmentRow({
  appointment,
  links,
  userTimeZone,
  calendars,
}: {
  appointment: Appointment;
  links: LinkGroup[];
  userTimeZone: string | null;
  calendars?: CalendarOptions;
}) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  // Asks, once it's marked done, whether to log a Service Record; dismissing it logs nothing.
  const [prompting, setPrompting] = useState(false);
  const param = { id: appointment.id };
  const forWhat = appointmentLinkLabel(appointment);
  // Where a done Appointment for a Vehicle is logged as a Service Record, prefilled from it.
  const logService =
    appointment.done && appointment.vehicle
      ? `/vehicles/${appointment.vehicle.id}?fromAppointment=${appointment.id}#log-service`
      : undefined;

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = appointmentUpdateSchema.safeParse(appointmentFields(event.currentTarget));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.appointments[":id"].$patch({ param, json: parsed.data }))) {
      setEditing(false);
    }
  }

  const setCancelled = (cancelled: boolean) =>
    run(() => getApiClient().api.v1.appointments[":id"].$patch({ param, json: { cancelled } }));

  async function setDone(done: boolean) {
    const marked = await run(() => getApiClient().api.v1.appointments[":id"].$patch({ param, json: { done } }));
    if (marked) setPrompting(done && appointment.vehicle !== null);
  }

  const retryCalendar = () => run(() => getApiClient().api.v1.appointments[":id"].calendar.retry.$post({ param }));

  return (
    // Reminder emails link here by its id.
    <li id={`appointment-${appointment.id}`} aria-label={appointment.title} className="flex scroll-mt-4 flex-col gap-2 p-4">
      {editing ? (
        <form onSubmit={onSave} className="flex flex-col gap-3">
          <AppointmentInputs
            idPrefix={`edit-${appointment.id}`}
            appointment={appointment}
            links={links}
            reminderMinutes={appointment.reminderMinutes}
            calendars={calendars}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("font-medium", appointment.cancelled && "line-through")}>{appointment.title}</span>
              {appointment.cancelled && <Badge variant="outline">Cancelled</Badge>}
              {appointment.done && <Badge variant="secondary">Done</Badge>}
            </div>
            <span className="text-sm">{appointmentWhen(appointment, userTimeZone)}</span>
            {appointment.location && <span className="text-sm text-muted-foreground">{appointment.location}</span>}
            {forWhat && <span className="text-sm text-muted-foreground">For {forWhat}</span>}
            {appointment.notes && <span className="text-sm text-muted-foreground">{appointment.notes}</span>}
            <span className="text-sm text-muted-foreground">{remindersText(appointment.reminderMinutes)}</span>
            {appointment.calendar && (
              <CalendarStatus
                calendar={appointment.calendar}
                label={calendarLabel(calendars, appointment.calendar)}
                pending={pending}
                onRetry={() => void retryCalendar()}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button asChild variant="ghost" size="sm">
              {/* A one-off copy: later edits don't reach a calendar it's imported into. */}
              <a href={`/api/v1/appointments/${appointment.id}/ics`} download>
                Download .ics
              </a>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {/* Still there once the prompt is dismissed, or after a reload. */}
            {logService && !prompting && (
              <Button asChild variant="ghost" size="sm">
                <Link href={logService}>Log service record</Link>
              </Button>
            )}
            {appointment.done ? (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => void setDone(false)}>
                Mark not done
              </Button>
            ) : appointment.cancelled ? (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => void setCancelled(false)}>
                Restore
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => void setDone(true)}>
                  Mark done
                </Button>
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => void setCancelled(true)}>
                  Cancel appointment
                </Button>
              </>
            )}
            <DeleteButton
              confirmation={
                appointment.calendar
                  ? `Delete ${appointment.title}? Its event is deleted from your calendar too.`
                  : `Delete ${appointment.title}? A calendar you imported its .ics file into keeps its copy.`
              }
              disabled={pending}
              onConfirm={() => run(() => getApiClient().api.v1.appointments[":id"].$delete({ param }))}
            />
          </div>
        </div>
      )}
      {prompting && logService && (
        <Card
          role="group"
          aria-label="Log a service record?"
          className="flex-row flex-wrap items-center justify-between gap-2 border-dashed p-3 text-sm shadow-none"
        >
          <span>Log a service record for {forWhat}?</span>
          <div className="flex gap-1">
            <Button asChild size="sm">
              <Link href={logService}>Log service record</Link>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPrompting(false)}>
              Not now
            </Button>
          </div>
        </Card>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

/** The name a calendar is offered by, or its id when it isn't offered (its account can't list it now). */
function calendarLabel(calendars: CalendarOptions | undefined, calendar: CalendarChoice) {
  const value = calendarValue(calendar);
  return calendars?.options.find((option) => option.value === value)?.label ?? calendar.calendarId;
}

/** Whether an Appointment's event is on its calendar, with a retry when a write didn't go through. */
function CalendarStatus({
  calendar,
  label,
  pending,
  onRetry,
}: {
  calendar: AppointmentCalendar;
  label: string;
  pending: boolean;
  onRetry: () => void;
}) {
  const retry = (
    <Button variant="link" size="sm" className="h-auto p-0" disabled={pending} onClick={onRetry}>
      Retry
    </Button>
  );
  switch (calendar.status) {
    case "added":
      return <CalendarBadge variant="secondary">Added to {label}</CalendarBadge>;
    case "removed":
      return <CalendarBadge variant="outline">Removed from {label} while cancelled</CalendarBadge>;
    // A write recorded but not yet carried out, e.g. made while its provider's calendars were switched off.
    case "pending":
      return (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <CalendarBadge variant="warning">Not yet updated on {label}.</CalendarBadge>
          {retry}
        </span>
      );
    case "failed":
      return (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <CalendarBadge variant="destructive">Couldn&apos;t update {label}.</CalendarBadge>
          {retry}
        </span>
      );
    case "reconnect":
      return (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <CalendarBadge variant="destructive">Reconnect this calendar&apos;s account to update {label}.</CalendarBadge>
          <Link href="/settings" className="underline underline-offset-4">
            Reconnect
          </Link>
          {retry}
        </span>
      );
  }
}

/** A Calendar Event's status, wrapping rather than overflowing when its calendar's name is long. */
function CalendarBadge({ variant, children }: { variant: BadgeVariant; children: React.ReactNode }) {
  return (
    <Badge variant={variant} className="max-w-full whitespace-normal">
      {children}
    </Badge>
  );
}

/** When an Appointment's Reminders are sent, e.g. "Reminders: 1 day before, 2 hours before". */
function remindersText(reminderMinutes: number[]) {
  if (reminderMinutes.length === 0) return "No reminders";
  return `Reminders: ${reminderMinutes.map((minutes) => reminderOffsetLabel(minutes).toLowerCase()).join(", ")}`;
}

/**
 * The form to add an Appointment, starting on `today` in the user's time zone with the user's default Reminders, or
 * as `draft` says when one is being scheduled from a Maintenance Item.
 */
export function NewAppointmentForm({
  links,
  today,
  defaultReminderMinutes,
  draft,
  calendars,
}: {
  links: LinkGroup[];
  today: string;
  defaultReminderMinutes: readonly number[];
  draft?: AppointmentDraft;
  calendars?: CalendarOptions;
}) {
  const { run, error, setError, pending } = useApiAction();
  const router = useRouter();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = appointmentCreateSchema.safeParse(appointmentFields(form));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (!(await run(() => getApiClient().api.v1.appointments.$post({ json: parsed.data })))) return;
    // A scheduled one is added: the page drops the draft, and the form, keyed by it, starts afresh.
    if (draft) router.replace("/appointments", { scroll: false });
    else form.reset();
  }

  return (
    // "Schedule" on a Maintenance Item links here.
    <Card id="new-appointment" className="scroll-mt-4 border-dashed">
      <CardContent>
        <form key={draft?.link} onSubmit={onSubmit} aria-label="Add an appointment" className="flex flex-col gap-3">
          <span className="font-semibold">Add an appointment</span>
          <AppointmentInputs
            idPrefix="new-appointment"
            links={links}
            today={today}
            reminderMinutes={defaultReminderMinutes}
            draft={draft}
            calendars={calendars}
          />
          <div>
            <Button type="submit" disabled={pending}>
              Add appointment
            </Button>
          </div>
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * The fields of an Appointment form, `reminderMinutes` ticked; `idPrefix` keeps ids unique. "Add to calendar" is
 * offered when `calendars` has any, or the Appointment is on one: ticked for a new Appointment, or as it is.
 */
function AppointmentInputs({
  idPrefix,
  appointment,
  links,
  today,
  reminderMinutes,
  draft,
  calendars,
}: {
  idPrefix: string;
  appointment?: Appointment;
  links: LinkGroup[];
  today?: string;
  reminderMinutes: readonly number[];
  draft?: AppointmentDraft;
  calendars?: CalendarOptions;
}) {
  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${idPrefix}-${name}`}>{label}</Label>
      <Input id={`${idPrefix}-${name}`} name={name} {...props} />
    </div>
  );
  const current =
    draft?.link ??
    linkValue({
      vehicleId: appointment?.vehicle?.id ?? null,
      maintenanceItemId: appointment?.maintenanceItem?.id ?? null,
    });
  const groups = linkOptions(links);
  const offered = groups.flatMap((group) => group.options.map((option) => option.value));

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        {field("title", "Title", {
          defaultValue: appointment?.title ?? draft?.title ?? "",
          maxLength: APPOINTMENT_TITLE_MAX_LENGTH,
          placeholder: "e.g. Oil change",
        })}
      </div>
      {field("date", "Date", { type: "date", defaultValue: appointment?.date ?? draft?.date ?? today })}
      {field("time", "Time", { type: "time", defaultValue: appointment?.time ?? "" })}
      {field("location", "Location (optional)", {
        defaultValue: appointment?.location ?? "",
        maxLength: APPOINTMENT_LOCATION_MAX_LENGTH,
        placeholder: "e.g. Main St Auto",
      })}
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-for`}>For (optional)</Label>
        <NativeSelect id={`${idPrefix}-for`} name="for" defaultValue={current}>
          <option value="">Nothing in particular</option>
          {/* Its link, kept on an archived Vehicle that isn't otherwise offered. */}
          {current !== "" && !offered.includes(current) && appointment && (
            <option value={current}>{appointmentLinkLabel(appointment)}</option>
          )}
          {groups.map((group) => (
            <optgroup key={group.vehicle.id} label={group.vehicle.name}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
      </div>
      <div className="sm:col-span-2">
        {field("notes", "Notes (optional)", {
          defaultValue: appointment?.notes ?? "",
          maxLength: APPOINTMENT_NOTES_MAX_LENGTH,
        })}
      </div>
      <div className="sm:col-span-2">
        <ReminderChoices legend="Remind me" selected={reminderMinutes} />
      </div>
      {calendars && <CalendarInputs idPrefix={idPrefix} appointment={appointment} calendars={calendars} />}
    </div>
  );
}

/** "Add to calendar", and which one: at most one connected calendar per Appointment. */
function CalendarInputs({
  idPrefix,
  appointment,
  calendars,
}: {
  idPrefix: string;
  appointment?: Appointment;
  calendars: CalendarOptions;
}) {
  const currentCalendar = appointment?.calendar ?? null;
  const current = currentCalendar ? calendarValue(currentCalendar) : undefined;
  const offered = calendars.options.map((option) => option.value);
  if (offered.length === 0 && current === undefined) return null;
  return (
    <div className="flex flex-wrap items-end gap-3 sm:col-span-2">
      <div className="flex items-center gap-2 pb-2">
        <input
          type="checkbox"
          id={`${idPrefix}-add-to-calendar`}
          name="addToCalendar"
          defaultChecked={appointment ? appointment.calendar !== null : true}
          className="size-4"
        />
        <Label htmlFor={`${idPrefix}-add-to-calendar`}>Add to calendar</Label>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-calendar`}>Calendar</Label>
        <NativeSelect id={`${idPrefix}-calendar`} name="calendar" defaultValue={current ?? calendars.defaultValue}>
          {/* Its calendar, kept when its account can't list it now. */}
          {currentCalendar && current !== undefined && !offered.includes(current) && (
            <option value={current}>{calendarLabel(calendars, currentCalendar)}</option>
          )}
          {calendars.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  );
}
