import { FEEDBACK_KINDS } from "@adulting/shared";
import { z } from "zod";

// The contract for POST /api/v1/feedback, shared by the API and the web app.

export const FEEDBACK_MESSAGE_MAX_LENGTH = 2_000;

const PAGE_MAX_LENGTH = 2_048;

export const feedbackCreateSchema = z.strictObject({
  kind: z.enum(FEEDBACK_KINDS, "Choose bug, idea or other"),
  message: z
    .string("Write your feedback")
    .trim()
    .min(1, "Write your feedback")
    .max(FEEDBACK_MESSAGE_MAX_LENGTH, `Use at most ${FEEDBACK_MESSAGE_MAX_LENGTH} characters`),
  /** The path of the page it's sent from. */
  page: z.string().startsWith("/").max(PAGE_MAX_LENGTH),
});

export type FeedbackCreate = z.infer<typeof feedbackCreateSchema>;
