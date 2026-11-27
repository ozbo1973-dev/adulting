// A Vehicle's mileage comes from its dated readings: its Mileage Readings and, once they exist, the mileage on
// its Service Records. Only the latest counts; there is no projection between readings.
import { daysBetween } from "./calendar-date";

/** A mileage as of a calendar date ("YYYY-MM-DD"), from a Mileage Reading or a Service Record. */
export type DatedMileage = { date: string; mileage: number };

const miles = new Intl.NumberFormat("en-US");

/** A mileage for people, e.g. 43760 → "43,760 mi". */
export function formatMileage(mileage: number): string {
  return `${miles.format(mileage)} mi`;
}

/** How old the latest reading may get, in days, before the user is asked to update it. */
const STALE_MILEAGE_DAYS = 30;

/** The reading that gives a Vehicle's mileage: the latest dated, and on a shared date, the highest. */
export function latestMileage<T extends DatedMileage>(readings: readonly T[]): T | undefined {
  let latest: T | undefined;
  for (const reading of readings) {
    // ISO calendar dates sort as strings.
    if (
      latest === undefined ||
      reading.date > latest.date ||
      (reading.date === latest.date && reading.mileage > latest.mileage)
    ) {
      latest = reading;
    }
  }
  return latest;
}

/**
 * How many days old a Vehicle's latest reading is on `today`, once that's more than STALE_MILEAGE_DAYS and the
 * user is asked to update it; undefined while it's up to date.
 */
export function staleMileageDays(latest: DatedMileage, today: string): number | undefined {
  const days = daysBetween(latest.date, today);
  return days > STALE_MILEAGE_DAYS ? days : undefined;
}
