import { describe, expect, it } from "vitest";
import * as schema from "./schema";
import { createTestDb } from "./testing";

const ada = { id: "ada", name: "Ada", email: "ada@example.com" };

describe("createTestDb", () => {
  it("has the migrated schema", async () => {
    const db = await createTestDb();

    expect(await db.select().from(schema.category)).toEqual([]);
  });

  it("gives each caller its own database", async () => {
    const first = await createTestDb();
    const second = await createTestDb();

    await first.insert(schema.user).values(ada);

    expect(await first.select().from(schema.user)).toHaveLength(1);
    expect(await second.select().from(schema.user)).toEqual([]);
  });

  it("starts empty after another database was written to", async () => {
    const written = await createTestDb();
    await written.insert(schema.user).values(ada);

    const later = await createTestDb();

    expect(await later.select().from(schema.user)).toEqual([]);
  });
});
