import { createApiClient } from "@adulting/api/client";

export function getApiClient() {
  return createApiClient(window.location.origin);
}
