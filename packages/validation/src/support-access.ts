import { z } from "zod";

/** `at` is when the banner showed, so a later session's isn't dismissed with it. */
export const supportAccessNoticeDismissSchema = z.strictObject({
  at: z.iso.datetime(),
});

export type SupportAccessNoticeDismiss = z.infer<typeof supportAccessNoticeDismissSchema>;
