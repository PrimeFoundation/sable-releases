import { describe, it, expect, vi } from "vitest";
import { EventBus } from "../src/events/EventBus.js";

describe("EventBus", () => {
  it("delivers events to typed and wildcard subscribers", () => {
    const bus = new EventBus();
    const typed = vi.fn();
    const any = vi.fn();
    bus.on("USER_MESSAGE", typed);
    bus.onAny(any);
    bus.emit("USER_MESSAGE", { text: "hi" });
    bus.emit("ERROR", { error: "x" });
    expect(typed).toHaveBeenCalledTimes(1);
    expect(any).toHaveBeenCalledTimes(2);
  });

  it("unsubscribes cleanly", () => {
    const bus = new EventBus();
    const handler = vi.fn();
    const off = bus.on("TASK_CREATED", handler);
    off();
    bus.emit("TASK_CREATED", {});
    expect(handler).not.toHaveBeenCalled();
  });

  it("isolates a throwing subscriber from peers", () => {
    const bus = new EventBus();
    const good = vi.fn();
    bus.on("ERROR", () => {
      throw new Error("boom");
    });
    bus.on("ERROR", good);
    expect(() => bus.emit("ERROR", {})).not.toThrow();
    expect(good).toHaveBeenCalledOnce();
  });

  it("keeps a bounded history", () => {
    const bus = new EventBus(3);
    for (let i = 0; i < 5; i++) bus.emit("STATE_CHANGED", { i });
    expect(bus.history().length).toBe(3);
  });
});
