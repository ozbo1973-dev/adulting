import { FEEDBACK_KINDS, FEEDBACK_STATUSES } from "@adulting/shared";
import { z } from "zod";

// The contracts for POST /api/v1/feedback and GET /api/v1/admin/feedback, shared by the API and the web app.

export const FEEDBACK_MESSAGE_MAX_LENGTH = 2_000;

const PAGE_MAX_LENGTH = 2_048;

export const feedbackCreateSchema = z.strictObject({
  kind: z.enum(FEEDBACK_KINDS, "Choose a kind"),
  message: z
    .string("Write your feedback")
    .trim()
    .min(1, "Write your feedback")
    .max(FEEDBACK_MESSAGE_MAX_LENGTH, `Use at most ${FEEDBACK_MESSAGE_MAX_LENGTH} characters`),
  page: z.string().startsWith("/").max(PAGE_MAX_LENGTH),
});

export type FeedbackCreate = z.infer<typeof feedbackCreateSchema>;

/** Left out or empty, as a form's "All" option sends it, it's no filter. */
function optionalFilter<Values extends readonly [string, ...string[]]>(values: Values) {
  return z.preprocess((value) => (value === "" ? undefined : value), z.enum(values).optional());
}

/** Leaving either out lists every status or kind. */
export const feedbackListFilterSchema = z.object({
  status: optionalFilter(FEEDBACK_STATUSES),
  kind: optionalFilter(FEEDBACK_KINDS),
});

export type FeedbackListFilter = z.infer<typeof feedbackListFilterSchema>;
