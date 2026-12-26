/**
 * Where a Maintenance Item or a Due Date stands. For a Maintenance Item: Overdue once either due point passes,
 * Due Soon within the window of either, otherwise not due; unscheduled with no due point, and done once a
 * one-time item is.
 */
export type DueStatus = "overdue" | "due_soon" | "not_due" | "unscheduled" | "done";

/** The Due statuses a record is called out for. */
export type DueSoonOrOverdue = Extract<DueStatus, "due_soon" | "overdue">;
