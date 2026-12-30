import { FEEDBACK_KINDS, FEEDBACK_STATUSES } from "@adulting/shared";
import { z } from "zod";

// The contracts for POST /api/v1/feedback and the admin Feedback endpoints, shared by the API and the web app.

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

export const FEEDBACK_ISSUE_URL_MESSAGE = "Use a link to a GitHub issue, starting with https://github.com/";

const ISSUE_URL_MAX_LENGTH = 2_048;

const GITHUB_ORIGIN = "https://github.com";

/** Only stored and shown: nothing in Adulting follows it (ADR 0009). */
function isGitHubLink(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.origin === GITHUB_ORIGIN && value.startsWith(`${GITHUB_ORIGIN}/`) && url.pathname !== "/";
}

/** Empty, or null, removes the link. */
const issueUrlSchema = z
  .string(FEEDBACK_ISSUE_URL_MESSAGE)
  .trim()
  .max(ISSUE_URL_MAX_LENGTH, FEEDBACK_ISSUE_URL_MESSAGE)
  .refine((value) => value === "" || isGitHubLink(value), FEEDBACK_ISSUE_URL_MESSAGE)
  .transform((value) => value || null)
  .nullable();

/** The contract for PATCH /api/v1/admin/feedback/:id: a new status, a new issue link, or both. */
export const feedbackUpdateSchema = z
  .strictObject({
    status: z.enum(FEEDBACK_STATUSES, "Choose a status").optional(),
    issueUrl: issueUrlSchema.optional(),
  })
  .refine((update) => update.status !== undefined || update.issueUrl !== undefined, "Change the status or the link");

export type FeedbackUpdate = z.infer<typeof feedbackUpdateSchema>;
