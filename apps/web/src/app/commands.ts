import { Effect, Option, Schema } from "effect";
import { Command, Component, Renderer } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { moveAllDayDates } from "@julian/domain";
import { CalendarPorts, CalendarFailure } from "./services";
import { Calendar, Event, Message } from "./model";
import { TimelineScroller, YearApplication, type FocusTarget } from "./refs";

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class Boot extends Command.Service<Boot>()("julian/Boot", { success: Message }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return () => Effect.map(ports.boot, (info) => Message.Booted(info));
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class Navigate extends Command.Service<Navigate>()("julian/Navigate", {
  args: { href: Schema.String, replace: Schema.Boolean },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ href, replace }) =>
        Effect.map(ports.navigate(href, replace), (current) =>
          Message.ChangedUrl({ href: current }),
        );
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class LeavePage extends Command.Service<LeavePage>()("julian/LeavePage", {
  args: { href: Schema.String },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ href }) => ports.load(href);
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class LoadYear extends Command.Service<LoadYear>()("julian/LoadYear", {
  args: {
    year: Schema.Number,
    id: Schema.Number,
    demo: Schema.Boolean,
    reset: Schema.Boolean,
    columns: Schema.Number,
  },
  success: Message,
  // A newer load interrupts the one in flight, so a superseded year stops
  // calling Google. The id check in update still drops a late result.
  mode: "switch",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ year, id, demo, reset, columns }) =>
        Effect.gen(function* () {
          if (reset && demo) yield* ports.resetDemo;
          const result = yield* ports.source(demo).load(year, { from: 0, to: columns });
          return Message.SucceededLoad({ ...result, year, id });
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(Message.FailedLoad({ year, id, error: error.message })),
          ),
        );
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class ExtendYear extends Command.Service<ExtendYear>()("julian/ExtendYear", {
  args: {
    year: Schema.Number,
    id: Schema.Number,
    demo: Schema.Boolean,
    from: Schema.Number,
    to: Schema.Number,
  },
  success: Message,
  // Only the latest span matters; update also drops one from a superseded load.
  mode: "switch",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ year, id, demo, from, to }) =>
        ports
          .source(demo)
          .load(year, { from, to })
          .pipe(
            Effect.map(({ events, failures }) =>
              Message.SucceededExtend({ year, id, from, to, events, failures }),
            ),
            Effect.catch((error) =>
              Effect.succeed(Message.FailedExtend({ year, id, from, error: error.message })),
            ),
          );
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class MutateEvent extends Command.Service<MutateEvent>()("julian/MutateEvent", {
  args: {
    year: Schema.Number,
    demo: Schema.Boolean,
    operation: Schema.Literals(["create", "edit", "delete"]),
    event: Schema.NullOr(Event),
    calendar: Schema.NullOr(Calendar),
    title: Schema.String,
    date: Schema.String,
  },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ year, demo, operation, event, calendar, title, date }) =>
        Effect.gen(function* () {
          const api = ports.api(demo);
          if (operation === "create") {
            if (!calendar)
              return yield* Effect.fail(
                new CalendarFailure({ message: "Connect a writable calendar to create events." }),
              );
            const created = yield* api.createEvent(calendar, { title, date });
            return Message.SucceededMutation({ year, operation, event: created, key: null, title });
          }
          if (!event)
            return yield* Effect.fail(new CalendarFailure({ message: "Choose an event first." }));
          if (operation === "edit") yield* api.updateEvent(event.calendarId, event.id, { title });
          else yield* api.deleteEvent(event.calendarId, event.id);
          return Message.SucceededMutation({ year, operation, event, key: null, title });
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(Message.FailedMutation({ year, error: error.message })),
          ),
        );
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class MoveEvent extends Command.Service<MoveEvent>()("julian/MoveEvent", {
  args: {
    id: Schema.Number,
    before: Event,
    date: Schema.String,
    demo: Schema.Boolean,
    fail: Schema.Boolean,
  },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ id, before, date, demo, fail }) =>
        Effect.gen(function* () {
          if (fail && demo) {
            yield* Effect.sleep("700 millis");
            return yield* Effect.fail(new CalendarFailure({ message: "Simulated save failure." }));
          }
          yield* ports
            .api(demo)
            .moveEvent(before.calendarId, before.id, moveAllDayDates(before, date));
          return Message.SucceededMove({ id });
        }).pipe(
          Effect.catch((error) => Effect.succeed(Message.FailedMove({ id, error: error.message }))),
        );
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class PersistSelection extends Command.Service<PersistSelection>()(
  "julian/PersistSelection",
  {
    args: {
      demo: Schema.Boolean,
      available: Schema.Array(Schema.String),
      selected: Schema.Array(Schema.String),
    },
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ demo, available, selected }) =>
        Effect.sync(() => ports.source(demo).persistSelection(available, selected));
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class Preference extends Command.Service<Preference>()("julian/Preference", {
  args: { key: Schema.String, value: Schema.String },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ key, value }) => ports.preference(key, value);
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class SaveSidebar extends Command.Service<SaveSidebar>()("julian/SaveSidebar", {
  args: { demo: Schema.Boolean, collapsed: Schema.Boolean },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ demo, collapsed }) => ports.sidebar(demo, collapsed);
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class Auth extends Command.Service<Auth>()("julian/Auth", {
  args: { operation: Schema.Literals(["connect", "callback", "logout"]) },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ operation }) => {
        const run: Effect.Effect<Message, { readonly message: string }> =
          operation === "logout"
            ? Effect.as(ports.logout, Message.LoggedOut())
            : Effect.as(
                operation === "callback" ? ports.callback : ports.connect,
                Message.SucceededAuth(),
              );
        return run.pipe(
          Effect.catch((error) => Effect.succeed(Message.FailedAuth({ error: error.message }))),
        );
      };
    }),
  );
}

// oxlint-disable-next-line functional/no-classes -- Effect UI Command services are classes.
export class OpenExternal extends Command.Service<OpenExternal>()("julian/OpenExternal", {
  args: { href: Schema.String },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const ports = yield* CalendarPorts;
      return ({ href }) => ports.external(href);
    }),
  );
}

export const commandLayers = [
  Boot.layer,
  Navigate.layer,
  LeavePage.layer,
  LoadYear.layer,
  ExtendYear.layer,
  MutateEvent.layer,
  MoveEvent.layer,
  PersistSelection.layer,
  Preference.layer,
  SaveSidebar.layer,
  Auth.layer,
  OpenExternal.layer,
] as const;

/** Focuses `ref` once the render that asked for it is on screen. */
export const focusRef = (ref: FocusTarget, preventScroll = false) =>
  HtmlCommand.Focus.make({ ref, options: { preventScroll } }).pipe(Command.asNoop);

export const RevealTimeline = Command.make(
  "RevealTimeline",
  { args: { index: Schema.Number, focus: Schema.Boolean } },
  ({ index, focus }) =>
    Effect.gen(function* () {
      const refs = yield* Renderer.Refs;
      const root = yield* refs.lookup(TimelineScroller);
      if (Option.isNone(root)) return Component.noop;
      const scroller = root.value;
      if (focus) scroller.focus({ preventScroll: true });
      const track = scroller.querySelector<HTMLElement>(".timeline-track");
      if (track)
        scroller.scrollTo({
          left: index * (Number.parseFloat(track.style.getPropertyValue("--day-width")) || 6),
          behavior: "instant",
        });
      return Component.noop;
    }),
);

export const RevealDate = Command.make(
  "RevealDate",
  { args: { date: Schema.String, focus: Schema.Boolean } },
  ({ date, focus }) =>
    Effect.gen(function* () {
      const refs = yield* Renderer.Refs;
      const found = yield* refs.lookup(YearApplication);
      if (Option.isNone(found)) return Component.noop;
      const root = found.value;
      if (focus) root.focus({ preventScroll: true });
      const page = root.ownerDocument;
      const view = page.defaultView ?? window;
      const cell = page.getElementById(
        `year-grid-cell-${date.slice(0, 4)}-${Number(date.slice(5, 7)) - 1}-${Number(date.slice(8, 10))}`,
      );
      const column = cell?.closest<HTMLElement>("[data-month-column]");
      const header = root.querySelector<HTMLElement>("[data-year-grid-header]");
      if (!cell || !column || !header) return Component.noop;
      const area = root.getBoundingClientRect();
      const box = cell.getBoundingClientRect();
      const columnBox = column.getBoundingClientRect();
      // A row only scrolls sideways when the day itself is out of view, clear of
      // the month names stuck to the left. A column is centered.
      const label = root.querySelector<HTMLElement>("[data-month-header]");
      const inset = area.left + (label?.offsetWidth ?? 0);
      const left = root.matches("[data-layout='rows']")
        ? box.left < inset
          ? root.scrollLeft + box.left - inset
          : box.right > area.left + root.clientWidth
            ? root.scrollLeft + box.right - area.left - root.clientWidth
            : root.scrollLeft
        : columnBox.left -
          area.left +
          root.scrollLeft -
          Math.max(0, (root.clientWidth - columnBox.width) / 2);
      const top =
        box.top < header.getBoundingClientRect().bottom
          ? root.scrollTop + box.top - header.getBoundingClientRect().bottom
          : box.bottom > area.top + root.clientHeight
            ? root.scrollTop + box.bottom - area.top - root.clientHeight + 4
            : root.scrollTop;
      root.scrollTo({ left: Math.max(0, left), top: Math.max(0, top), behavior: "instant" });
      const panel = page.getElementById("day-details");
      if (panel) {
        const nextBox = cell.getBoundingClientRect();
        const width = Math.min(panel.offsetWidth || 340, view.innerWidth - 16);
        const panelLeft =
          nextBox.right + width + 6 <= view.innerWidth
            ? nextBox.right + 6
            : Math.max(8, nextBox.left - width - 6);
        panel.style.setProperty("left", `${panelLeft}px`);
        panel.style.setProperty(
          "top",
          `${Math.max(8, Math.min(nextBox.top, view.innerHeight - panel.offsetHeight - 8))}px`,
        );
      }
      return Component.noop;
    }),
);

export const DigitTimeout = Command.make(
  "DigitTimeout",
  { args: { id: Schema.Number }, mode: "switch" },
  ({ id }) => Effect.sleep("450 millis").pipe(Effect.as(Message.ElapsedDigits({ id }))),
);

export const TourTick = Command.make(
  "TourTick",
  { args: { step: Schema.Number, millis: Schema.Number }, mode: "switch" },
  ({ step, millis }) => Effect.sleep(millis).pipe(Effect.as(Message.AdvancedTour({ step }))),
);
