import { feedbackListFilterSchema, userListFilterSchema } from "@adulting/validation";
import { describe, expect, it } from "vitest";
import { eachFilterFrom } from "./url-filters";

describe("eachFilterFrom", () => {
  it("keeps every filter given", () => {
    expect(eachFilterFrom(feedbackListFilterSchema, { status: "new", kind: "bug" })).toEqual({
      status: "new",
      kind: "bug",
    });
  });

  it("drops a bad filter but keeps the good one", () => {
    expect(eachFilterFrom(feedbackListFilterSchema, { status: "open", kind: "idea" })).toEqual({ kind: "idea" });
  });

  it("drops a filter left out, empty, or repeated", () => {
    expect(eachFilterFrom(feedbackListFilterSchema, { status: "", kind: ["bug", "idea"] })).toEqual({});
  });

  it("gives what the schema makes of a value", () => {
    expect(eachFilterFrom(userListFilterSchema, { search: "  avery " })).toEqual({ search: "avery" });
  });
});
