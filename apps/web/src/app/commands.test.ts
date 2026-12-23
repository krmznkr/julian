import { describe, expect } from "vitest";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import {
  Auth,
  Boot,
  LoadYear,
  MoveEvent,
  MutateEvent,
  OpenExternal,
  SettleScroll,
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
  fontSize: "medium",
  density: "comfortable",
  platform: "Linux",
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
    persistSelection: () => Effect.void,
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
  resetDemo: Effect.void,
};
const commands = (shape: PortsShape) =>
  Layer.mergeAll(...commandLayers).pipe(
    Layer.provide(Layer.succeed(CalendarPorts, CalendarPorts.of(shape))),
  );
const layer = commands(ports);
// The demo seeds its events around today, which the test clock decides.
const onDemoDay = <A, E>(effect: Effect.Effect<A, E, CalendarPorts>) =>
  TestClock.setTime(new Date(2026, 2, 10, 12).getTime()).pipe(
    Effect.andThen(Effect.provide(effect, browserPortsLayer)),
  );

describe("I/O commands", () => {
  it.effect("loads, mutates and authenticates through injectable ports", () =>
    Effect.gen(function* () {
      expect(yield* Boot.make().effect).toMatchObject({ _tag: "Booted", connected: true });
      expect(
        (yield* LoadYear.make({
          year: 2026,
          id: 1,
          demo: false,
          reset: false,
          fresh: true,
          delay: 0,
        }).effect)._tag,
      ).toBe("SucceededLoad");
      expect(
        (yield* LoadYear.make({ year: 2026, id: 2, demo: true, reset: true, fresh: true, delay: 0 })
          .effect)._tag,
      ).toBe("SucceededLoad");
      for (const operation of ["create", "edit", "delete"] as const) {
        expect(
          (yield* MutateEvent.make({
            demo: false,
            operation,
            event,
            calendar,
            title: "New",
            date: event.start,
            lastDate: event.start,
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
          demo: true,
          operation: "create",
          event: null,
          calendar: null,
          title: "New",
          date: event.start,
          lastDate: event.start,
        }).effect)._tag,
      ).toBe("FailedMutation");
      expect(
        (yield* MutateEvent.make({
          demo: true,
          operation: "edit",
          event: null,
          calendar,
          title: "New",
          date: event.start,
          lastDate: event.start,
        }).effect)._tag,
      ).toBe("FailedMutation");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("turns typed load, auth and move failures into Messages", () =>
    Effect.gen(function* () {
      expect(
        (yield* LoadYear.make({
          year: 2026,
          id: 1,
          demo: false,
          reset: false,
          fresh: true,
          delay: 0,
        }).effect)._tag,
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
          source: () => ({ load: () => failing, persistSelection: () => Effect.void }),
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
      const data = yield* browser.source(true).load(2026, true);
      const birthday = data.events.find((item) => item.calendarId === "demo-birthdays")!;
      expect(
        (yield* Effect.flip(browser.api(true).deleteEvent(birthday.calendarId, birthday.id)))._tag,
      ).toBe("CalendarFailure");
      expect(
        (yield* Effect.flip(browser.api(true).deleteEvent("demo-personal", "missing")))._tag,
      ).toBe("CalendarFailure");
      expect((yield* Effect.flip(browser.callback)).message).toContain("authorization code");
    }).pipe(onDemoDay),
  );

  it.effect("waits before loading a year that scrolling may only pass", () =>
    Effect.gen(function* () {
      const load = yield* Effect.forkChild(
        LoadYear.make({ year: 2030, id: 1, demo: false, reset: false, fresh: false, delay: 150 })
          .effect,
      );
      yield* TestClock.adjust(149);
      expect(load.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust(1);
      expect(yield* Fiber.join(load)).toMatchObject({ _tag: "SucceededLoad", year: 2030 });
      const settle = yield* Effect.forkChild(SettleScroll.make().effect);
      yield* TestClock.adjust(200);
      expect((yield* Fiber.join(settle))._tag).toBe("SettledScroll");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("each demo year holds the events that touch it, wherever they moved", () =>
    Effect.gen(function* () {
      const browser = yield* CalendarPorts;
      const source = browser.source(true);
      const data = yield* source.load(2026, true);
      expect(data.events.every((item) => item.start < "2027" && item.end > "2026")).toBe(true);
      const created = yield* browser.api(true).createEvent(data.calendars[0]!, {
        title: "Planning",
        date: "2026-05-01",
        lastDate: "2026-05-03",
      });
      expect(created).toMatchObject({ start: "2026-05-01", end: "2026-05-04" });
      expect((yield* source.load(2026, false)).events).toContainEqual(created);
      const dates = { start: "2026-12-30", end: "2027-01-03" };
      yield* browser.api(true).moveEvent(created.calendarId, created.id, dates);
      const later = yield* source.load(2027, false);
      expect(later.events).toContainEqual({ ...created, ...dates });
      const keys = later.events.map((item) => `${item.calendarId}/${item.id}`);
      expect(new Set(keys).size).toBe(keys.length);
    }).pipe(onDemoDay),
  );
});
