import { describe, it, expect } from "vitest";
import { Permission } from "@sable/shared";
import { CurrentTimeTool, CalculatorTool, SaveNoteTool } from "../src/tools/builtins.js";

describe("CurrentTimeTool", () => {
  it("returns the current time (READ)", async () => {
    const t = new CurrentTimeTool();
    const res = await t.execute();
    expect(res.ok).toBe(true);
    expect((res.data as { iso: string }).iso).toMatch(/T/);
  });
});

describe("CalculatorTool", () => {
  const c = new CalculatorTool();
  it("evaluates arithmetic with precedence", async () => {
    const res = await c.execute({ expression: "2 + 3 * 4" });
    expect(res.ok).toBe(true);
    expect((res.data as { result: number }).result).toBe(14);
  });
  it("rejects anything that isn't a math expression", async () => {
    const res = await c.execute({ expression: "process.exit(1)" });
    expect(res.ok).toBe(false);
  });
});

describe("SaveNoteTool", () => {
  it("declares MEMORY_WRITE so the write is audited, not invisible", () => {
    const tool = new SaveNoteTool(async () => true);
    expect(tool.permissions).toEqual([Permission.MEMORY_WRITE]);
  });

  it("delegates to the save callback with a category", async () => {
    const saved: { text: string; category: string }[] = [];
    const tool = new SaveNoteTool(async (text, category) => {
      saved.push({ text, category });
      return true;
    });
    const res = await tool.execute({ text: "Likes espresso", category: "preference" }, {});
    expect(res.ok).toBe(true);
    expect(saved[0]).toEqual({ text: "Likes espresso", category: "preference" });
  });
});
