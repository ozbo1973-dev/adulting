import { describe, expect, it } from "vitest";
import { dueStatusBadgeVariant } from "./due-status-text";

describe("dueStatusBadgeVariant", () => {
  it("shows Due Soon as a warning and Overdue as destructive", () => {
    expect(dueStatusBadgeVariant("due_soon")).toBe("warning");
    expect(dueStatusBadgeVariant("overdue")).toBe("destructive");
  });

  it("shows the quiet statuses without alarm", () => {
    expect(dueStatusBadgeVariant("not_due")).toBe("secondary");
    expect(dueStatusBadgeVariant("unscheduled")).toBe("outline");
    expect(dueStatusBadgeVariant("done")).toBe("outline");
  });
});
