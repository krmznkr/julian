// Persists which calendars the user has hidden (deselected) rather than which
// are selected. Storing the hidden set means any newly discovered calendar —
// e.g. the Tasks calendar — shows by default unless the user explicitly hides
// it, while still remembering every deselection across refreshes.
import { Effect, Option, Predicate, Schema } from "effect";
import { KeyValueStore } from "@julian/google/key-value-store";

const HIDDEN_CALENDARS_KEY = "julian:hidden-calendar-ids";

// Items stay unknown here, so one bad entry does not discard the others.
const StoredIds = Schema.fromJsonString(Schema.Array(Schema.Unknown));

const readHiddenCalendarIds = Effect.gen(function* () {
  const store = yield* KeyValueStore;
  const stored = yield* store.get(HIDDEN_CALENDARS_KEY);
  if (Option.isNone(stored)) return [];
  const ids = yield* Schema.decodeEffect(StoredIds)(stored.value);
  return ids.filter(Predicate.isString);
}).pipe(
  // Malformed JSON falls back to "nothing hidden": a corrupt preference should
  // never hide the user's calendars.
  Effect.orElseSucceed((): ReadonlyArray<string> => []),
);

export const resolveSelectedCalendarIds = Effect.fn("CalendarSelection.resolveSelected")(function* (
  availableIds: ReadonlyArray<string>,
) {
  const hidden = new Set(yield* readHiddenCalendarIds);
  return availableIds.filter((id) => !hidden.has(id));
});

export const saveSelectedCalendarIds = Effect.fn("CalendarSelection.saveSelected")(function* (
  availableIds: ReadonlyArray<string>,
  selectedIds: ReadonlyArray<string>,
) {
  const store = yield* KeyValueStore;
  const selected = new Set(selectedIds);
  const hidden = availableIds.filter((id) => !selected.has(id));
  const encoded = yield* Schema.encodeEffect(StoredIds)(hidden).pipe(Effect.orDie);
  yield* store.set(HIDDEN_CALENDARS_KEY, encoded);
});
