import { centsFromText } from "@adulting/shared";

// Reading what someone typed into a form, in a plain module so `*-text.ts` modules and their tests can use it.
// A figure that can't be read is NaN rather than left out, so the contract refuses it instead of it being dropped.

/** A whole number someone typed ("43,760"), or NaN if it isn't one. */
function wholeFromText(text: string) {
  const digits = text.replace(/[,\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

/** An amount typed into a field in cents: null when blank, NaN when it can't be read. */
export function centsFromTyped(typed: string) {
  const trimmed = typed.trim();
  return trimmed === "" ? null : (centsFromText(trimmed) ?? Number.NaN);
}

/** The readers for a form's data, each taking a field's name. */
export function formFields(source: FormData | HTMLFormElement) {
  const data = source instanceof FormData ? source : new FormData(source);
  /** What was typed, trimmed; empty when blank. */
  const text = (name: string) => String(data.get(name) ?? "").trim();
  /** What was typed, trimmed; null when blank. */
  const optionalText = (name: string) => text(name) || null;
  /** An amount in cents; null when blank, NaN when it can't be read. */
  const cents = (name: string) => centsFromTyped(text(name));
  /** A whole number, commas allowed; NaN when blank or not a whole number. */
  const whole = (name: string) => wholeFromText(text(name));
  /** A whole number, commas allowed; null when blank, NaN when not a whole number. */
  const optionalWhole = (name: string) => (text(name) === "" ? null : whole(name));
  /** Every value given for a field, e.g. its ticked checkboxes, in order; empty when none is. */
  const list = (name: string) => data.getAll(name).map(String);
  return { text, optionalText, cents, whole, optionalWhole, list };
}
