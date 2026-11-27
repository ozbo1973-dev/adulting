/**
 * `count` of `noun`, e.g. "1 transaction" or "3 transfers", and 0 is plural too. The plural is `noun` plus "s",
 * so `noun` must have a regular plural.
 */
export function counted(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}
