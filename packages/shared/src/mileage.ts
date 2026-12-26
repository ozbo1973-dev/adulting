// Only a Vehicle's latest dated mileage counts; there is no projection between readings.
import { daysBetween } from "./calendar-date";

/** `date` is "YYYY-MM-DD"; from a Mileage Reading or a Service Record. */
export type DatedMileage = { date: string; mileage: number };

const miles = new Intl.NumberFormat("en-US");

/** A mileage for people, e.g. 43760 → "43,760 mi". */
export function formatMileage(mileage: number): string {
  return `${miles.format(mileage)} mi`;
}

/** Past this, the user is asked to update the reading. */
const STALE_MILEAGE_DAYS = 30;

/** On a shared date, the highest. */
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

export function staleMileageDays(latest: DatedMileage, today: string): number | undefined {
  const days = daysBetween(latest.date, today);
  return days > STALE_MILEAGE_DAYS ? days : undefined;
}
