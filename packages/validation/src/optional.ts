import { z } from "zod";

/** A blank value, as an empty form field or `.env` line (`RESEND_API_KEY=`) sends it, counts as unset. */
export const blankAsUnset = (value: unknown) => (value === "" ? undefined : value);

/** The schema, or nothing: left out and blank both count as unset. */
export const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blankAsUnset, schema.optional());
