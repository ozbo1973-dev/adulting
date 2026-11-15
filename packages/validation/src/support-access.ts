import { z } from "zod";

/** Dismissing the "your Support Access was used" banner: the time it showed, so a later session's isn't dismissed with it. */
export const supportAccessNoticeDismissSchema = z.strictObject({
  at: z.iso.datetime(),
});

export type SupportAccessNoticeDismiss = z.infer<typeof supportAccessNoticeDismissSchema>;
