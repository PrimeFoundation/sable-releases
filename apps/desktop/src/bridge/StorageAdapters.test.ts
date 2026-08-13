import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { LocalStorageAdapter } from "./LocalStorageAdapter.js";
import { PersistentStorageAdapter } from "./PersistentStorageAdapter.js";

/**
 * Storage-adapter coverage (backlog items 1618 / 1619 / 1273). These adapters lean on
 * `localStorage` and `window.sableNative` — browser globals that don't exist in the `node`
 * test environment, which is exactly why they'd gone untested. Rather than pull in jsdom, we
 * inject tiny in-memory fakes for both and drive the real adapters against them.
 */

// A minimal in-memory Web Storage — just the subset the adapters touch. Map keeps insertion order,
// so key(i)/length behave like the real thing for the adapters' index scans.
class FakeLocalStorage {
  private m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, String(v));
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  clear(): void {
    this.m.clear();
  }
}

// A minimal stand-in for window.sableNative.store (the origin-independent file store), plus a
// counter so tests can prove migration runs exactly once.
function makeNativeStore() {
  const map = new Map<string, unknown>();
  let sets = 0;
  const store = {
    async get<T>(key: string): Promise<T | null> {
      return map.has(key) ? (map.get(key) as T) : null;
    },
    async set(key: string, value: unknown): Promise<void> {
      sets++;
      map.set(key, value);
    },
    async delete(key: string): Promise<void> {
      map.delete(key);
    },
    async keys(prefix = ""): Promise<string[]> {
      return [...map.keys()].filter((k) => k.startsWith(prefix));
    },
    async path(): Promise<string> {
      return "/fake/store";
    },
  };
  return {
    store,
    map,
    get setCount() {
      return sets;
    },
  };
}

// The adapters read `localStorage` (bare) and `globalThis.window?.sableNative`. In the `node` test
// env `window` is a read-only global, so we install both via vi.stubGlobal (which also cleanly
// reverts them). `ls` is the live fake for a test to seed legacy/corrupt entries directly.
let ls: FakeLocalStorage;

beforeEach(() => {
  ls = new FakeLocalStorage();
  vi.stubGlobal("localStorage", ls);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LocalStorageAdapter (item 1273)", () => {
  it("round-trips JSON-serializable values of every shape", async () => {
    const s = new LocalStorageAdapter("t");
    await s.set("obj", { a: 1, nested: { b: [2, 3] } });
    await s.set("arr", [1, "two", false]);
    await s.set("num", 42);
    await s.set("str", "hello");
    await s.set("bool", true);
    expect(await s.get("obj")).toEqual({ a: 1, nested: { b: [2, 3] } });
    expect(await s.get("arr")).toEqual([1, "two", false]);
    expect(await s.get("num")).toBe(42);
    expect(await s.get("str")).toBe("hello");
    expect(await s.get("bool")).toBe(true);
  });

  it("returns undefined for a missing key", async () => {
    expect(await new LocalStorageAdapter("t").get("nope")).toBeUndefined();
  });

  it("returns undefined (never throws) for corrupt / non-JSON stored data", async () => {
    const s = new LocalStorageAdapter("t");
    // Simulate a truncated or garbage write landing in storage under the namespaced key.
    ls.setItem("t:broken", "{ not: valid json");
    ls.setItem("t:cut", '{"a":');
    await expect(s.get("broken")).resolves.toBeUndefined();
    await expect(s.get("cut")).resolves.toBeUndefined();
  });

  it("deletes a key", async () => {
    const s = new LocalStorageAdapter("t");
    await s.set("k", 1);
    await s.delete("k");
    expect(await s.get("k")).toBeUndefined();
  });

  it("lists keys by prefix, stripped of the namespace", async () => {
    const s = new LocalStorageAdapter("t");
    await s.set("alpha", 1);
    await s.set("apple", 2);
    await s.set("banana", 3);
    expect((await s.keys("a")).sort()).toEqual(["alpha", "apple"]);
    expect((await s.keys("")).sort()).toEqual(["alpha", "apple", "banana"]);
  });

  it("isolates namespaces", async () => {
    const one = new LocalStorageAdapter("one");
    const two = new LocalStorageAdapter("two");
    await one.set("shared", "from-one");
    expect(await two.get("shared")).toBeUndefined();
    expect(await two.keys("")).toEqual([]);
    expect(await one.get("shared")).toBe("from-one");
  });
});

describe("PersistentStorageAdapter — localStorage fallback when native is absent (item 1618)", () => {
  it("routes every operation to localStorage when window.sableNative is undefined", async () => {
    // No window at all → construction sees no native store → pure fallback.
    const s = new PersistentStorageAdapter("sable");
    await s.set("k", { v: 1 });
    expect(await s.get("k")).toEqual({ v: 1 });
    expect(await s.keys("")).toEqual(["k"]);
    // It really went to localStorage, under the namespaced key.
    expect(ls.getItem("sable:k")).toBe(JSON.stringify({ v: 1 }));
    await s.delete("k");
    expect(await s.get("k")).toBeUndefined();
  });

  it("falls back even when window exists but exposes no native store", async () => {
    vi.stubGlobal("window", {}); // window present, sableNative undefined (plain browser preview)
    const s = new PersistentStorageAdapter("sable");
    await s.set("x", 7);
    expect(await s.get("x")).toBe(7);
    expect(ls.getItem("sable:x")).toBe("7");
  });
});

describe("PersistentStorageAdapter — legacy migration into the native store (item 1619)", () => {
  it("copies legacy localStorage entries into native once, without clobbering, skipping junk", async () => {
    const native = makeNativeStore();
    vi.stubGlobal("window", { sableNative: { store: native.store } });

    // Legacy renderer-origin data left in localStorage under the namespace prefix.
    ls.setItem("sable:legacy", JSON.stringify({ owner: "ada" }));
    ls.setItem("sable:keep", JSON.stringify({ from: "localStorage" }));
    ls.setItem("sable:bad", "{ unparseable");
    ls.setItem("other:ignore", JSON.stringify({ n: 1 })); // different namespace — must be left alone
    // A value that already lives in the file store must NOT be overwritten by the legacy copy.
    native.map.set("sable:keep", { from: "fileStore" });

    const s = new PersistentStorageAdapter("sable");
    // Any op triggers the one-time migration.
    expect(await s.get("legacy")).toEqual({ owner: "ada" });

    expect(native.map.get("sable:legacy")).toEqual({ owner: "ada" }); // migrated
    expect(native.map.get("sable:keep")).toEqual({ from: "fileStore" }); // preserved, not clobbered
    expect(native.map.has("sable:bad")).toBe(false); // unparseable → skipped
    expect(native.map.has("other:ignore")).toBe(false); // foreign namespace → untouched

    const setsAfterFirst = native.setCount;
    // A legacy key appearing AFTER the first migration is not re-scanned — migration is once-only.
    ls.setItem("sable:late", JSON.stringify({ too: "late" }));
    await s.get("late");
    expect(native.map.has("sable:late")).toBe(false);
    expect(native.setCount).toBe(setsAfterFirst);
  });

  it("prefers the native store for reads/writes and strips the namespace from keys()", async () => {
    const native = makeNativeStore();
    vi.stubGlobal("window", { sableNative: { store: native.store } });
    const s = new PersistentStorageAdapter("sable");
    await s.set("profile", { id: "p1" });
    expect(native.map.get("sable:profile")).toEqual({ id: "p1" }); // written to native, namespaced
    expect(await s.get("profile")).toEqual({ id: "p1" });
    expect(await s.keys("")).toEqual(["profile"]); // returned without the namespace prefix
    await s.delete("profile");
    expect(native.map.has("sable:profile")).toBe(false);
  });
});
