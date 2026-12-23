import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { columnOf } from "@julian/domain";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { buildDemoYear } from "@/demo/demo-data";
import { JulianNoDeps } from "./component";
import { MoveEvent } from "./commands";
import { AnchorDayPanel, KeepFocusInside } from "./dialogs";
import { EVENT_DRAG_TYPE } from "./event-chip";
import { Message, eventKey, initialModel, type Model } from "./model";
import { KeepMonthInPlace } from "./scroll-anchor";

const demo = buildDemoYear(2026, new Date(2026, 2, 10));
const seed: Model = {
  ...initialModel("/2026"),
  ...demo,
  page: "calendar",
  year: 2026,
  today: "2026-03-10",
  date: "2026-03-10",
  yearInput: "2026",
  loadedYears: [2026],
  hydrated: true,
  selectedCalendarIds: demo.calendars.map((calendar) => calendar.id),
};
const { role } = HtmlLocator;
const { attr, text } = Locator;

// A Scene renders the real view from a given Model, with nothing running.
const scene = (model: Model) =>
  Effect.map(HtmlScene.make(JulianNoDeps, {}), (steps) => {
    const given = steps.given(model);
    return model.page === "calendar" ? given.expectMount(KeepMonthInPlace()) : given;
  });

describe("view", () => {
  it.effect("a connected calendar offers Disconnect and reports sync failures", () =>
    Effect.gen(function* () {
      (yield* scene({
        ...seed,
        dialog: "calendars",
        failures: [{ source: "Work", message: "Forbidden" }],
      }))
        .expectMount(KeepFocusInside())
        .expect(text("Work: Forbidden"))
        .toExist();
      (yield* scene({
        ...seed,
        failures: [{ source: "Work", message: "Forbidden" }],
        error: "Could not reach Google.",
      }))
        .expect(text("Could not load Work"))
        .toExist()
        .expect(role("alert"))
        .toHaveText(/Could not reach Google/)
        .expect(role("button", { name: "Dismiss" }))
        .toExist();
      (yield* scene({ ...seed, dialog: "settings" }))
        .expectMount(KeepFocusInside())
        .expect(role("button", { name: "Disconnect Google Calendar" }))
        .toExist();
    }),
  );

  it.effect("loading states show the calendar skeleton, the empty grid and a notice", () =>
    Effect.gen(function* () {
      (yield* scene({
        ...seed,
        dialog: "calendars",
        calendars: [],
        events: [],
        loadedYears: [],
        loadingYear: 2026,
        hydrated: false,
      }))
        .expectMount(KeepFocusInside())
        .expect(text("Loading calendars..."))
        .toExist()
        .expect(text("Loading calendar..."))
        .toExist();
      (yield* scene({ ...seed, loadedYears: [], loadingYear: 2026 }))
        .expect(text("Loading events..."))
        .toExist();
      (yield* scene({
        ...seed,
        dialog: "calendars",
        calendars: [],
        selectedCalendarIds: [],
        events: [],
      }))
        .expectMount(KeepFocusInside())
        .expect(text("No calendars to show. Reload, or reconnect Google Calendar in Settings."))
        .toExist();
      (yield* scene({ ...seed, query: "nothing matches this" }))
        .expect(text("0 matching events"))
        .toExist();
    }),
  );

  it.effect("dialogs render like the shadcn dialogs they replace", () =>
    Effect.gen(function* () {
      (yield* scene({ ...seed, dialog: "help" }))
        .expectMount(KeepFocusInside())
        .expect(role("heading", { name: "Keyboard shortcuts" }))
        .toExist();
      (yield* scene({ ...seed, dialog: "settings" }))
        .expectMount(KeepFocusInside())
        .expect(attr("id", "font-size"))
        .toExist()
        .expect(role("button", { name: "Switch to light theme" }))
        .toExist();
      (yield* scene({ ...seed, dialog: "commands", commandQuery: "zzz" }))
        .expectMount(KeepFocusInside())
        .expect(text("No matching commands."))
        .toExist();
      (yield* scene({ ...seed, dialog: "move", moveDate: "2026-03-12", dialogError: "Nope" }))
        .expectMount(KeepFocusInside())
        .expect(role("button", { name: "Move" }))
        .toBeDisabled(false)
        .expect(text("Nope"))
        .toExist();
      (yield* scene({ ...seed, dialog: "create", calendars: [], busy: true }))
        .expectMount(KeepFocusInside())
        .expect(text("Connect a writable Google calendar to create events."))
        .toExist()
        .expect(role("button", { name: "Adding…" }))
        .toExist();
      (yield* scene({ ...seed, dialog: "calendars" }))
        .expectMount(KeepFocusInside())
        .expect(attr("data-calendars-panel"))
        .toExist()
        .expect(role("checkbox", { name: "Travel" }))
        .toExist();
      (yield* scene({ ...seed, dialog: "go-to-date", moveDate: "2026-03-12" }))
        .expectMount(KeepFocusInside())
        .expect(role("button", { name: "Go" }))
        .toBeDisabled(false);
    }),
  );

  it.effect("the calendars button says when some are hidden", () =>
    Effect.gen(function* () {
      (yield* scene({ ...seed, selectedCalendarIds: seed.selectedCalendarIds.slice(1) }))
        .expect(attr("aria-label", "Open calendars, 4 of 5 shown"))
        .toExist();
    }),
  );

  it.effect("the grid runs on past December into the next year's first months", () =>
    Effect.gen(function* () {
      const next = buildDemoYear(2027, new Date(2026, 2, 10));
      (yield* scene({
        ...seed,
        width: 900,
        date: "2026-12-10",
        firstMonth: columnOf(2026, 11),
        lastMonth: columnOf(2027, 0),
        events: [...seed.events, ...next.events],
      }))
        .expect(attr("data-month-header", "2027-0"))
        .toHaveText("January2027")
        .expect(attr("data-month-header", "2027-2"))
        .toHaveText("March2027")
        .expect(attr("data-month-column", "2027-5"))
        .toBeAbsent()
        .expect(attr("id", "year-grid-cell-2027-0-1"))
        .toExist()
        .expect(text("New year at the cabin"))
        .toExist();
      (yield* scene({ ...seed, date: "2026-12-10", printing: true }))
        .expect(attr("data-month-column", "2027-0"))
        .toBeAbsent();
    }),
  );

  it.effect("dropping a chip on a month column moves its event to the day under the pointer", () =>
    Effect.gen(function* () {
      const event = seed.events.find((item) => item.title === "Deep work sprint")!;
      (yield* scene({ ...seed, width: 900 }))
        .expect(attr("data-event-key", eventKey(event)))
        .toHaveAttribute("draggable", "true")
        // 30px rows: 5px into the eleventh row of February.
        .drop(attr("data-month-column", "2026-1"), {
          data: { [EVENT_DRAG_TYPE]: eventKey(event) },
          y: 10 * 30 + 5,
        })
        .expectExact(MoveEvent)
        .check(({ pending }) => {
          expect(pending[0]?.command.args).toMatchObject({ date: "2026-02-11" });
        })
        .resolve(MoveEvent, Message.SucceededMove({ id: 0 }));
    }),
  );

  it.effect("wide screens lay the year out as rows, running on into the years around it", () =>
    Effect.gen(function* () {
      const next = buildDemoYear(2027, new Date(2026, 2, 10));
      (yield* scene({ ...seed, events: [...seed.events, ...next.events] }))
        .expect(attr("data-layout", "rows"))
        .toExist()
        .expect(attr("data-month-header", "2026-0"))
        .toHaveText("Jan2026")
        .expect(attr("data-month-header", "2027-0"))
        .toHaveText("Jan2027")
        .expect(attr("data-month-header", "2025-11"))
        .toHaveText("Dec")
        .expect(attr("data-month-column", "2027-8"))
        .toBeAbsent()
        // Three spans run over March 10, so its one-day events lie on top of them.
        .expect(text("Renew the passport"))
        .toExist()
        .expect(attr("data-hidden-events"))
        .toBeAbsent();
      const errand = seed.events.find((item) => item.allDay && item.start === "2026-03-10");
      const more = [1, 2, 3].map((index) => ({ ...errand!, id: `extra-${index}` }));
      (yield* scene({ ...seed, events: [...seed.events, ...more] }))
        .expect(attr("data-hidden-events", "2"))
        .toHaveText("+2");
      (yield* scene({ ...seed, printing: true })).expect(attr("data-layout", "columns")).toExist();
    }),
  );

  it.effect("dropping a chip on a month row moves its event to the day under the pointer", () =>
    Effect.gen(function* () {
      const event = seed.events.find((item) => item.title === "Deep work sprint")!;
      (yield* scene(seed))
        .expect(attr("data-event-key", eventKey(event)))
        .toHaveAttribute("draggable", "true")
        // February 2026 starts on a Sunday, six 10px columns in.
        .drop(attr("data-month-column", "2026-1"), {
          data: { [EVENT_DRAG_TYPE]: eventKey(event) },
          x: (6 + 10) * 10 + 5,
          width: 370,
        })
        .expectExact(MoveEvent)
        .check(({ pending }) => {
          expect(pending[0]?.command.args).toMatchObject({ date: "2026-02-11" });
        })
        .resolve(MoveEvent, Message.SucceededMove({ id: 0 }));
    }),
  );

  it.effect("grid day details anchor beside the selected day", () =>
    Effect.gen(function* () {
      (yield* scene({ ...seed, details: true, date: "2026-03-11" }))
        .expectMount(AnchorDayPanel({ cellId: "year-grid-cell-2026-2-11" }))
        .expect(role("dialog", { name: "March 11 events" }))
        .toExist();
    }),
  );

  it.effect("day details show read-only events", () =>
    Effect.gen(function* () {
      (yield* scene({
        ...seed,
        details: true,
        date: "2026-03-11",
        calendars: [],
      }))
        .expectMount(AnchorDayPanel({ cellId: "year-grid-cell-2026-2-11" }))
        .expect(role("dialog", { name: "March 11 events" }))
        .toExist();
    }),
  );

  it.effect("route screens", () =>
    Effect.gen(function* () {
      (yield* scene({ ...seed, page: "signed-out", error: "Popup blocked" }))
        .expect(role("heading", { name: "Connect a calendar to see 2026" }))
        .toExist()
        .expect(role("link", { name: "Open the demo" }))
        .toExist()
        .expect(role("alert"))
        .toHaveText("Popup blocked");
      (yield* scene({ ...seed, page: "not-found" }))
        .expect(role("link", { name: "Go home" }))
        .toExist();
      (yield* scene({ ...seed, page: "callback", error: "Denied" }))
        .expect(role("heading", { name: "Authentication failed" }))
        .toExist();
      (yield* scene({ ...seed, page: "callback" }))
        .expect(role("heading", { name: "Authorizing with Google..." }))
        .toExist();
      (yield* scene({ ...seed, page: "loading" }))
        .expect(role("heading", { name: "Loading calendar..." }))
        .toExist();
    }),
  );
});
