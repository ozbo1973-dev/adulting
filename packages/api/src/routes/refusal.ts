import type { Context } from "hono";

/**
 * How a route answers one refused change: its status, what to tell the user unless it's a 404, and any `details`
 * a client needs to show it in place or confirm it, e.g. the year and Account a Baseline balance clashes on.
 */
export type Refusal = {
  status: 400 | 403 | 404 | 409 | 410 | 502;
  message?: string;
  details?: Record<string, string | string[] | number>;
};

/**
 * The response handler for a domain's refused changes, from its wording function. A 404 carries no message, as if
 * the thing didn't exist.
 */
export function refuseWith<F extends { error: string }>(refusalFor: (failure: F) => Refusal) {
  return (c: Context, failure: F) => {
    const { status, message, details } = refusalFor(failure);
    return c.json(
      status === 404 || message === undefined
        ? { error: failure.error }
        : { error: failure.error, message, ...details },
      status,
    );
  };
}
