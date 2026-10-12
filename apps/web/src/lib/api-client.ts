import { createApiClient } from "@adulting/api/client";

/** Browser-side client for the versioned API, served from the same origin. */
export function getApiClient() {
  return createApiClient(window.location.origin);
}
