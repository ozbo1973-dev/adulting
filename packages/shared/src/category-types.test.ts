import { describe, expect, it } from "vitest";
import { byStanding } from "./category-types";

describe("byStanding", () => {
  it("lists the active Categories by type and the archived ones apart, each in the order given", () => {
    const salary = { id: "1", type: "income", archived: false } as const;
    const gifts = { id: "2", type: "expense", archived: true } as const;
    const fuel = { id: "3", type: "expense", archived: false } as const;
    const bonus = { id: "4", type: "income", archived: true } as const;
    const rent = { id: "5", type: "expense", archived: false } as const;

    expect(byStanding([salary, gifts, fuel, bonus, rent])).toEqual({
      active: { income: [salary], expense: [fuel, rent] },
      archived: [gifts, bonus],
    });
  });
});
