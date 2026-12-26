import { APPOINTMENT_REMINDER_CHOICES, reminderOffsetLabel } from "@adulting/shared";

/** An offset set some other way than the choices is offered too, so saving keeps it. */
export function ReminderChoices({ legend, selected }: { legend: string; selected: readonly number[] }) {
  const offered = [...new Set([...APPOINTMENT_REMINDER_CHOICES, ...selected])].sort((a, b) => b - a);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {offered.map((minutes) => (
          <label key={minutes} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="reminderMinutes"
              value={minutes}
              defaultChecked={selected.includes(minutes)}
              className="size-4 accent-primary"
            />
            {reminderOffsetLabel(minutes)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
