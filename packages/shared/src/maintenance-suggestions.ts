import type { MaintenanceRepeat } from "./maintenance";

// The suggested starting list of Maintenance Items offered when adding a Vehicle. It's configuration in code,
// not seeded rows: production databases only ever get migrations.

/**
 * A Maintenance Item offered when adding a Vehicle, at a typical interval the user can change; only those
 * `tickedByDefault` start ticked. One on a fixed date asks for the date it next falls due, under `dueDateLabel`.
 */
export type MaintenanceSuggestion =
  | {
      name: string;
      repeat: Extract<MaintenanceRepeat, "from_completion">;
      intervalMonths: number | null;
      intervalMiles: number | null;
      tickedByDefault: boolean;
    }
  | {
      name: string;
      repeat: Extract<MaintenanceRepeat, "fixed_date">;
      intervalMonths: number;
      dueDateLabel: string;
      tickedByDefault: boolean;
    };

export const SUGGESTED_MAINTENANCE_ITEMS: readonly MaintenanceSuggestion[] = [
  { name: "Oil change", repeat: "from_completion", intervalMonths: 6, intervalMiles: 5_000, tickedByDefault: false },
  { name: "Tire rotation", repeat: "from_completion", intervalMonths: 6, intervalMiles: 7_500, tickedByDefault: false },
  { name: "Engine air filter", repeat: "from_completion", intervalMonths: 12, intervalMiles: 15_000, tickedByDefault: false },
  { name: "Cabin air filter", repeat: "from_completion", intervalMonths: 12, intervalMiles: 15_000, tickedByDefault: false },
  { name: "Brake inspection", repeat: "from_completion", intervalMonths: 12, intervalMiles: 12_000, tickedByDefault: false },
  {
    name: "Registration renewal",
    repeat: "fixed_date",
    intervalMonths: 12,
    dueDateLabel: "Current registration expires",
    tickedByDefault: true,
  },
];
