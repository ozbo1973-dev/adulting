"use client";

import { useEffect, useState } from "react";
import { getApiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const statuses = {
  checking: { dot: "bg-muted-foreground", label: "Checking API and database…" },
  ok: { dot: "bg-success", label: "API and database are healthy" },
  "database-unreachable": { dot: "bg-destructive", label: "Database is unreachable" },
  "api-unreachable": { dot: "bg-destructive", label: "API is unreachable" },
} as const;

type Status = keyof typeof statuses;

export function HealthStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    async function check() {
      try {
        const res = await getApiClient().api.v1.health.$get();
        const body = await res.json();
        setStatus(body.status === "ok" ? "ok" : "database-unreachable");
      } catch {
        setStatus("api-unreachable");
      }
    }
    void check();
  }, []);

  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <span aria-hidden className={cn("size-2.5 rounded-full", statuses[status].dot)} />
      {statuses[status].label}
    </p>
  );
}
