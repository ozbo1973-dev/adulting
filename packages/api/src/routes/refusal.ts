import type { Context } from "hono";

/** How a route answers one refused change: its status, and what to tell the user unless it's a 404. */
export type Refusal = { status: 400 | 403 | 404 | 409 | 410 | 502; message?: string };

/**
 * The response handler for a domain's refused changes, from its wording function. A 404 carries no message, as if
 * the thing didn't exist.
 */
export function refuseWith<F extends { error: string }>(refusalFor: (failure: F) => Refusal) {
  return (c: Context, failure: F) => {
    const { status, message } = refusalFor(failure);
    return c.json(status === 404 || message === undefined ? { error: failure.error } : { error: failure.error, message }, status);
  };
}
