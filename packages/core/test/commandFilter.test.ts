import { describe, it, expect } from "vitest";
import { filterCommands, type Command } from "../src/infrastructure/commandFilter.js";

const cmds: Command[] = [
  { id: "new", title: "New Session", keywords: ["chat", "conversation"] },
  { id: "sys", title: "Open System", keywords: ["settings", "config"] },
  { id: "voice", title: "Toggle Voice", keywords: ["mic", "speak"] },
  { id: "export", title: "Export My Data", keywords: ["download", "backup"] },
];

describe("filterCommands", () => {
  it("returns all commands for an empty query", () => {
    expect(filterCommands(cmds, "").length).toBe(4);
  });

  it("ranks a title prefix above a mid-title/keyword match", () => {
    // "new" prefixes "New Session"; "conversation" is only a keyword there.
    expect(filterCommands(cmds, "new")[0]!.id).toBe("new");
    // both "Toggle Voice" and "New Session"/"Open System" contain no 'export';
    // "export" prefixes only "Export My Data".
    expect(filterCommands(cmds, "export")[0]!.id).toBe("export");
  });

  it("matches on keywords", () => {
    expect(filterCommands(cmds, "mic")[0]!.id).toBe("voice");
    expect(filterCommands(cmds, "backup")[0]!.id).toBe("export");
  });

  it("requires every term to match (AND)", () => {
    expect(filterCommands(cmds, "export nonexistent")).toEqual([]);
    expect(filterCommands(cmds, "my data").map((c) => c.id)).toEqual(["export"]);
  });
});
