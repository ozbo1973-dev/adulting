// Amounts of money are whole cents everywhere they are stored or sent, so sums never drift.

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** An amount in cents for people, e.g. 123456 → "$1,234.56". */
export function formatCents(cents: number) {
  return dollars.format(cents / 100);
}

/** Cents as people type an amount, without symbols, e.g. 123456 → "1234.56". */
export function textFromCents(cents: number) {
  return (cents / 100).toFixed(2);
}

const typedAmount = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** An amount someone typed ("1,234.56", "$20") in cents, or undefined if it isn't one. */
export function centsFromText(text: string): number | undefined {
  const match = typedAmount.exec(text.trim().replace(/[$,]/g, ""));
  if (!match) return undefined;
  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return sign ? -cents : cents;
}
