// Helpers for the failures a change answers instead of its result, e.g. a BudgetFailure or VehicleFailure.

/** Whether `result` is the failure among what a change can answer, such as a BudgetFailure or VehicleFailure. */
export function isFailure<R extends object>(result: R): result is Extract<R, { error: string }> {
  return "error" in result;
}

/** Runs a write that may break the unique key `constraint`, which reports as `failure`. */
export async function unlessTaken<T, const F extends { error: string }>(
  constraint: string,
  failure: F,
  write: () => Promise<T>,
): Promise<T | F> {
  try {
    return await write();
  } catch (error) {
    // Drizzle wraps the driver's error, which names the violated constraint.
    const cause = (error as { cause?: { constraint?: string; constraint_name?: string } }).cause;
    if (cause?.constraint === constraint || cause?.constraint_name === constraint) return failure;
    throw error;
  }
}
