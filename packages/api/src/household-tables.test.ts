import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { allTables, NOT_RECORDS, recordTables } from "./household-tables";

const nameOf = (table: Parameters<typeof getTableConfig>[0]) => getTableConfig(table).name;

/**
 * Every table with a `household_id`, as records or not. A new one fails this until it's added to one list: as records
 * it's copied when someone leaves and warned of when they join another Household; otherwise, add it to `NOT_RECORDS`.
 */
const RECORDS = [
  "account",
  "balance_snapshot",
  "baseline",
  "budget",
  "budget_month",
  "budget_month_category",
  "category",
  "collection",
  "transaction",
  "transfer",
  "due_date",
  "vehicle",
  "mileage_reading",
  "maintenance_item",
  "service_record",
  "service_record_item",
  "appointment",
].sort();
const NOT = ["household_member", "household_invite", "reminder", "reminder_delivery", "feedback"].sort();

describe("the tables with a Household's id", () => {
  it("are each classified as records or not", () => {
    const withHouseholdId = allTables
      .filter((table) => getTableConfig(table).columns.some(({ name }) => name === "household_id"))
      .map(nameOf);

    expect(withHouseholdId.sort()).toEqual([...RECORDS, ...NOT].sort());
    expect(NOT_RECORDS.map(nameOf).sort()).toEqual(NOT);
    expect(recordTables.map(({ table }) => nameOf(table)).sort()).toEqual(RECORDS);
  });
});
