import { afterEach, describe, expect, it } from "vitest";
import { Effect } from "effect";
import { type KeyValueStore, keyValueStoreLayer } from "@julian/google/key-value-store";
import { resolveSelectedCalendarIds, saveSelectedCalendarIds } from "@/lib/calendar-selection";
import { nextThemeMode } from "@/lib/theme";
import { readSidebarCollapsed, storeSidebarCollapsed } from "@/lib/year-view-preferences";

const run = <A>(effect: Effect.Effect<A, never, KeyValueStore>) =>
  Effect.runSync(Effect.provide(effect, keyValueStoreLayer));
const resolve = (ids: ReadonlyArray<string>) => run(resolveSelectedCalendarIds(ids));

describe("calendar selection", () => {
  afterEach(() => localStorage.clear());

  it("selects every calendar until one is hidden", () => {
    expect(resolve(["a", "b"])).toEqual(["a", "b"]);
  });

  it("remembers hidden calendars, so newly discovered ones still show", () => {
    run(saveSelectedCalendarIds(["a", "b"], ["a"]));
    expect(resolve(["a", "b", "tasks"])).toEqual(["a", "tasks"]);
  });

  it.each(["not json", "{}", '["a", 3]'])("tolerates a corrupt stored value %j", (raw) => {
    localStorage.setItem("julian:hidden-calendar-ids", raw);
    expect(resolve(["a", "b"])).toEqual(raw === '["a", 3]' ? ["b"] : ["a", "b"]);
  });
});

describe("sidebar preference", () => {
  afterEach(() => localStorage.clear());

  it("defaults to expanded and round-trips through storage", () => {
    expect(run(readSidebarCollapsed)).toBe(false);
    run(storeSidebarCollapsed(true));
    expect(run(readSidebarCollapsed)).toBe(true);
    run(storeSidebarCollapsed(false));
    expect(run(readSidebarCollapsed)).toBe(false);
  });
});

describe("nextThemeMode", () => {
  it("cycles system → light → dark → system", () => {
    expect(nextThemeMode(undefined)).toBe("light");
    expect(nextThemeMode("system")).toBe("light");
    expect(nextThemeMode("light")).toBe("dark");
    expect(nextThemeMode("dark")).toBe("system");
  });
});
