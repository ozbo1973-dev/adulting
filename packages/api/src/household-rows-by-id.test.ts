import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { describe, expect, it } from "vitest";
import { householdRowsById } from "./household-rows-by-id";
import type { Writer } from "./writer";

async function setup() {
  const db = await createTestDb();
  async function householdWithCollection(name: string) {
    const [household] = await db.insert(schema.household).values({}).returning();
    const [budget] = await db.insert(schema.budget).values({ householdId: household!.id }).returning();
    const [collection] = await db
      .insert(schema.collection)
      .values({ householdId: household!.id, budgetId: budget!.id, name })
      .returning();
    return { householdId: household!.id, budgetId: budget!.id, collectionId: collection!.id };
  }
  return { db, ours: await householdWithCollection("Home"), theirs: await householdWithCollection("Away") };
}

describe("householdRowsById", () => {
  it("has no entry for another Household's row", async () => {
    const { db, ours, theirs } = await setup();

    const rows = await householdRowsById(db, ours.householdId, schema.collection, [
      ours.collectionId,
      theirs.collectionId,
    ]);

    expect([...rows.entries()]).toEqual([[ours.collectionId, { id: ours.collectionId }]]);
  });

  it("has no entry for an id that doesn't exist", async () => {
    const { db, ours } = await setup();

    const rows = await householdRowsById(db, ours.householdId, schema.collection, [
      "00000000-0000-4000-8000-000000000000",
    ]);

    expect(rows.size).toBe(0);
  });

  it("skips null and undefined ids, and gives a repeated id one entry", async () => {
    const { db, ours } = await setup();

    const rows = await householdRowsById(db, ours.householdId, schema.collection, [
      null,
      ours.collectionId,
      undefined,
      ours.collectionId,
    ]);

    expect([...rows.keys()]).toEqual([ours.collectionId]);
  });

  it("queries nothing when every id is missing", async () => {
    // Anything that queried this would throw.
    const noDatabase = {} as Writer;

    const rows = await householdRowsById(noDatabase, "any-household", schema.collection, [null, undefined]);

    expect(rows.size).toBe(0);
  });

  it("returns the columns asked for, always with the id", async () => {
    const { db, ours } = await setup();
    const [category] = await db
      .insert(schema.category)
      .values({ householdId: ours.householdId, budgetId: ours.budgetId, name: "Groceries", type: "expense" })
      .returning();

    const rows = await householdRowsById(db, ours.householdId, schema.category, [category!.id], {
      type: schema.category.type,
      archivedAt: schema.category.archivedAt,
    });

    expect(rows.get(category!.id)).toEqual({ id: category!.id, type: "expense", archivedAt: null });
  });

  it("works inside a transaction", async () => {
    const { db, ours, theirs } = await setup();

    const rows = await db.transaction((tx) =>
      householdRowsById(tx, ours.householdId, schema.collection, [ours.collectionId, theirs.collectionId]),
    );

    expect([...rows.keys()]).toEqual([ours.collectionId]);
  });

  it("only takes a table with an id and a householdId", () => {
    // @ts-expect-error A Household has no `householdId` column.
    void (() => householdRowsById({} as Writer, "any-household", schema.household, []));
  });
});
