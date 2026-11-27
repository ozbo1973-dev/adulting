import { describe, expect, it } from "vitest";
import { counted } from "./index";

describe("counted", () => {
  it("counts none in the plural", () => {
    expect(counted(0, "transfer")).toBe("0 transfers");
  });

  it("counts one in the singular", () => {
    expect(counted(1, "transfer")).toBe("1 transfer");
  });

  it("counts many in the plural", () => {
    expect(counted(3, "transfer")).toBe("3 transfers");
  });
});
