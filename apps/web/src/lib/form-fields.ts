import { centsFromText } from "@adulting/shared";

// Reading what someone typed into a form, in a plain module so `*-text.ts` modules and their tests can use it.
// A figure that can't be read is NaN rather than left out, so the contract refuses it instead of it being dropped.

function wholeFromText(text: string) {
  const digits = text.replace(/[,\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

export function centsFromTyped(typed: string) {
  const trimmed = typed.trim();
  return trimmed === "" ? null : (centsFromText(trimmed) ?? Number.NaN);
}

export function formFields(source: FormData | HTMLFormElement) {
  const data = source instanceof FormData ? source : new FormData(source);
  const text = (name: string) => String(data.get(name) ?? "").trim();
  const optionalText = (name: string) => text(name) || null;
  const cents = (name: string) => centsFromTyped(text(name));
  const whole = (name: string) => wholeFromText(text(name));
  const optionalWhole = (name: string) => (text(name) === "" ? null : whole(name));
  /** In the order given, e.g. a field's ticked checkboxes. */
  const list = (name: string) => data.getAll(name).map(String);
  return { text, optionalText, cents, whole, optionalWhole, list };
}
