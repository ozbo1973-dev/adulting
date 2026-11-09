import { describe, expect, it, vi } from "vitest";
import { createReminderMailer, isTooLateToEmail, reminderEmailIdempotencyKey } from "./reminder-email";

describe("reminderEmailIdempotencyKey", () => {
  it("is the delivery key under a prefix of its own, so a retried send is one email to Resend", () => {
    expect(reminderEmailIdempotencyKey("appointment:5f0c6b1e-3a3d-4b8e-9d55-0e7a3f1c2b4d:1792078200000:120", "u1")).toBe(
      "reminder-email/u1/appointment:5f0c6b1e-3a3d-4b8e-9d55-0e7a3f1c2b4d:1792078200000:120",
    );
  });

  it("differs for each send of the same Appointment", () => {
    const at = (minutes: number) => reminderEmailIdempotencyKey(`appointment:a1:1792078200000:${minutes}`, "u1");

    expect(at(1440)).not.toBe(at(120));
  });
});

describe("isTooLateToEmail", () => {
  const sendAt = new Date("2026-10-22T13:30:00Z");

  it.each([
    ["on time", "2026-10-22T13:30:00Z", false],
    ["a sweep late", "2026-10-22T13:45:00Z", false],
    ["exactly 24 hours late", "2026-10-23T13:30:00Z", false],
    ["more than 24 hours late", "2026-10-23T13:30:01Z", true],
    ["days late, after an outage", "2026-10-26T09:00:00Z", true],
  ])("%s: %s", (_, now, late) => {
    expect(isTooLateToEmail(sendAt, new Date(now))).toBe(late);
  });
});

describe("createReminderMailer", () => {
  it("without a Resend key, prints each email and says so, so it isn't taken as sent", async () => {
    const print = vi.spyOn(console, "info").mockImplementation(() => {});
    const mailer = createReminderMailer({ from: "", appUrl: "http://localhost:3000" });

    const result = await mailer.sendEmail(
      { to: "avery@example.com", subject: "Reminder: Dentist cleaning", text: "Dentist cleaning" },
      { idempotencyKey: "reminder-email/appointment:a1:1792078200000:120" },
    );

    expect(result).toBe("printed");
    expect(print).toHaveBeenCalledWith(expect.stringContaining("Reminder: Dentist cleaning"));
    print.mockRestore();
  });
});
