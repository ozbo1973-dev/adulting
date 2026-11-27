/** `count` of `noun`, e.g. "1 transaction" or "3 transfers": the plural adds an "s", and 0 is plural too. */
export function counted(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}
