// Sidebar collapsed preference, persisted through the app's storage service.
//
// The browser service reads this at startup and writes it from Commands.
import { Effect, Option } from "effect";
import { KeyValueStore } from "@julian/google/key-value-store";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "julian.yearView.sidebarCollapsed";

export const readSidebarCollapsed = Effect.gen(function* () {
  const store = yield* KeyValueStore;
  const stored = yield* store.get(SIDEBAR_COLLAPSED_STORAGE_KEY);

  return Option.exists(stored, (value) => value === "true");
});

export const storeSidebarCollapsed = Effect.fn("YearViewPreferences.storeSidebarCollapsed")(
  function* (collapsed: boolean) {
    const store = yield* KeyValueStore;
    yield* store.set(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? "true" : "false");
  },
);
