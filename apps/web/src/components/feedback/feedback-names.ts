import type { FeedbackKind, FeedbackStatus } from "@adulting/shared";

export const FEEDBACK_KIND_NAMES: Record<FeedbackKind, string> = { bug: "Bug", idea: "Idea", other: "Other" };

export const FEEDBACK_STATUS_NAMES: Record<FeedbackStatus, string> = {
  new: "New",
  seen: "Seen",
  in_progress: "In progress",
  closed: "Closed",
};
