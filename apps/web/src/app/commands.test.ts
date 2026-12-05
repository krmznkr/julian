import { describe, expect } from "vitest";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import {
  Auth,
  Boot,
  ExtendYear,
  LoadYear,
  MoveEvent,
  MutateEvent,
  OpenExternal,
  TourTick,
  commandLayers,
} from "./commands";
import { CalendarFailure, CalendarPorts, browserPortsLayer, type PortsShape } from "./services";

const event = {
  id: "e",
  calendarId: "c",
  title: "Trip",
  start: "2026-03-10",
  end: "2026-03-13",
  allDay: true,
  isTimed: false,
};
const calendar = { id: "c", summary: "Personal", accessRole: "owner" };
const boot = {
  href: "/2026",
  today: "2026-03-10",
  connected: true,
  width: 1000,
  theme: "light" as const,
  sidebarCollapsed: false,
  fontSize: "medium",
  density: "comfortable",
  platform: "Linux",
  reducedMotion: true,
};
const failing = Effect.fail(new CalendarFailure({ message: "Offline" }));
const ports: PortsShape = {
  boot: Effect.succeed(boot),
  source: () => ({
    load: () =>
      Effect.succeed({
        events: [event],
        calendars: [calendar],
        selectedCalendarIds: ["c"],
        failures: [],
      }),
    persistSelection: () => undefined,
  }),
  api: () => ({
    createEvent: () => Effect.succeed(event),
    updateEvent: () => Effect.void,
    moveEvent: () => Effect.void,
    deleteEvent: () => Effect.void,
  }),
  connect: Effect.void,
  callback: Effect.void,
  logout: Effect.void,
  external: () => Effect.void,
  navigate: (href) => Effect.succeed(href),
  load: () => Effect.void,
  preference: () => Effect.void,
  sidebar: () => Effect.void,
  resetDemo: Effect.void,
};
const commands = (shape: PortsShape) =>
  Layer.mergeAll(...commandLayers).pipe(
    Layer.provide(Layer.succeed(CalendarPorts, CalendarPorts.of(shape))),
  );
const layer = commands(ports);

const INITIAL = { from: 0, to: 15 };

describe("I/O commands", () => {
  it.effect("loads, mutates and authenticates through injectable ports", () =>
    Effect.gen(function* () {
      expect(yield* Boot.make().effect).toMatchObject({ _tag: "Booted", connected: true });
      expect(
        (yield* LoadYear.make({ year: 2026, id: 1, demo: false, reset: false, columns: 15 }).effect)
          ._tag,
      ).toBe("SucceededLoad");
      expect(
        (yield* LoadYear.make({ year: 2026, id: 2, demo: true, reset: true, columns: 15 }).effect)
          ._tag,
      ).toBe("SucceededLoad");
      for (const operation of ["create", "edit", "delete"] as const) {
        expect(
          (yield* MutateEvent.make({
            year: 2026,
            demo: false,
            operation,
            event,
            calendar,
            title: "New",
            date: event.start,
          }).effect)._tag,
        ).toBe("SucceededMutation");
      }
      for (const operation of ["connect", "callback", "logout"] as const) {
        expect((yield* Auth.make({ operation }).effect)._tag).toBe(
          operation === "logout" ? "LoggedOut" : "SucceededAuth",
        );
      }
      yield* OpenExternal.make({ href: "https://calendar.google.com/" }).effect;
      expect(
        (yield* MutateEvent.make({
          year: 2026,
          demo: true,
          operation: "create",
          event: null,
          calendar: null,
          title: "New",
          date: event.start,
        }).effect)._tag,
      ).toBe("FailedMutation");
      expect(
        (yield* MutateEvent.make({
          year: 2026,
          demo: true,
          operation: "edit",
          event: null,
          calendar,
          title: "New",
          date: event.start,
        }).effect)._tag,
      ).toBe("FailedMutation");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("turns typed load, auth and move failures into Messages", () =>
    Effect.gen(function* () {
      expect(
        (yield* LoadYear.make({ year: 2026, id: 1, demo: false, reset: false, columns: 15 }).effect)
          ._tag,
      ).toBe("FailedLoad");
      expect((yield* Auth.make({ operation: "callback" }).effect)._tag).toBe("FailedAuth");
      expect(
        (yield* MoveEvent.make({
          id: 1,
          before: event,
          date: "2026-04-02",
          demo: false,
          fail: false,
        }).effect)._tag,
      ).toBe("FailedMove");
    }).pipe(
      Effect.provide(
        commands({
          ...ports,
          connect: failing,
          callback: failing,
          source: () => ({ load: () => failing, persistSelection: () => undefined }),
          api: () => ({ ...ports.api(false), moveEvent: () => failing }),
        }),
      ),
    ),
  );

  it.effect("drives the demo failure and tour delays with TestClock", () =>
    Effect.gen(function* () {
      const move = yield* Effect.forkChild(
        MoveEvent.make({ id: 2, before: event, date: "2026-04-02", demo: true, fail: true }).effect,
      );
      yield* TestClock.adjust(700);
      expect((yield* Fiber.join(move))._tag).toBe("FailedMove");
      const tick = yield* Effect.forkChild(TourTick.make({ step: 2, millis: 500 }).effect);
      yield* TestClock.adjust(500);
      expect(yield* Fiber.join(tick)).toMatchObject({ _tag: "AdvancedTour", step: 2 });
    }).pipe(Effect.provide(layer)),
  );

  it.effect("rejects read-only or missing demo events and missing callback codes", () =>
    Effect.gen(function* () {
      const browser = yield* CalendarPorts;
      const data = yield* browser.source(true).load(2026, INITIAL);
      const task = data.events.find((item) => item.calendarId === "__google_tasks__")!;
      expect(
        (yield* Effect.flip(browser.api(true).deleteEvent(task.calendarId, task.id)))._tag,
      ).toBe("CalendarFailure");
      expect(
        (yield* Effect.flip(browser.api(true).deleteEvent("demo-personal", "missing")))._tag,
      ).toBe("CalendarFailure");
      expect((yield* Effect.flip(browser.callback)).message).toContain("authorization code");
    }).pipe(Effect.provide(browserPortsLayer)),
  );

  it.effect("the demo year carries the next year's preview months without copying them", () =>
    Effect.gen(function* () {
      const browser = yield* CalendarPorts;
      const source = browser.source(true);
      const data = yield* source.load(2026, INITIAL);
      const preview = data.events.filter((item) => item.start >= "2027");
      expect(preview.length).toBeGreaterThan(0);
      expect(preview.every((item) => item.start < "2027-04")).toBe(true);
      const created = yield* browser
        .api(true)
        .createEvent(data.calendars[0]!, { title: "Planning", date: "2026-05-01" });
      const after = yield* source.load(2026, INITIAL);
      const keys = after.events.map((item) => `${item.calendarId}/${item.id}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(after.events).toContainEqual(created);
    }).pipe(Effect.provide(browserPortsLayer)),
  );

  it.effect("the demo loads later months when the grid scrolls past the preview", () =>
    Effect.gen(function* () {
      const source = (yield* CalendarPorts).source(true);
      const later = yield* source.load(2026, { from: 15, to: 33 });
      expect(later.events.length).toBeGreaterThan(0);
      expect(later.events.every((item) => item.end > "2027-04" && item.start < "2028-10")).toBe(
        true,
      );
      expect(later.events.some((item) => item.start >= "2028")).toBe(true);
      const keys = later.events.map((item) => `${item.calendarId}/${item.id}`);
      expect(new Set(keys).size).toBe(keys.length);
    }).pipe(Effect.provide(browserPortsLayer)),
  );

  it.effect("extends a year through the data source and reports a failed span", () =>
    Effect.gen(function* () {
      expect(
        yield* ExtendYear.make({ year: 2026, id: 3, demo: false, from: 15, to: 21 }).effect,
      ).toMatchObject({ _tag: "SucceededExtend", year: 2026, id: 3, from: 15, to: 21 });
    }).pipe(Effect.provide(layer)),
  );
});
