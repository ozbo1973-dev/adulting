import { addMonths } from "@adulting/shared";

// Helpers for the filters the Transaction and Transfer lists share.

/** The first and last-plus-one days of `month` ("YYYY-MM"), as calendar dates. */
export function monthRange(month: string) {
  return { from: `${month}-01`, until: `${addMonths(month, 1)}-01` };
}

/** `text` as a LIKE pattern matching itself anywhere: its wildcards and escapes are taken literally. */
export function containing(text: string) {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}
