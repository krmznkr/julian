import type { Command, Component } from "effect/ui";
import {
  addDays,
  buildTimelineRows,
  getDefaultWritableCalendar,
  INITIAL_YEAR_VIEW_COLUMNS,
  maxYearViewColumns,
  moveAllDayDates,
  parseDateInput,
  shiftTimelineWindow,
  TIMELINE_ZOOMS,
  toDateInputValue,
  YEAR_VIEW_EXTEND_COLUMNS,
} from "@julian/domain";
import { adjacentTimelineBar, stepZoom, windowStartIndex } from "@/year-view/timeline-layout";
import {
  clampCell,
  daysInMonth,
  digitFromKeyboardCode,
  arrowForLayout,
  resolveArrowMoveStep,
  resolveDayTypeaheadInput,
} from "@/year-view/year-grid-keyboard";
import { parseYearParam } from "@/lib/year-view-url";
import { nextThemeMode } from "@/lib/theme";
import {
  Auth,
  Boot,
  DigitTimeout,
  ExtendYear,
  LeavePage,
  LoadYear,
  MoveEvent,
  MutateEvent,
  Navigate,
  OpenExternal,
  PersistSelection,
  Preference,
  RevealDate,
  RevealTimeline,
  SaveSidebar,
  TourTick,
  focusRef,
} from "./commands";
import {
  CommandSearch,
  ConfirmDelete,
  DialogClose,
  DrawerConnect,
  EventSearch,
  EventTitle,
  MainContent,
  MoveDate,
  TimelineBar,
  YearApplication,
  type FocusTarget,
} from "./refs";
import {
  Message,
  canModify,
  eventKey,
  eventsForDate,
  initialModel,
  isPending,
  selectedEvent,
  timelineEnd,
  usesRows,
  visibleEvents,
  type Dialog,
  type Model,
} from "./model";
import { calendarHref, resolveRoute } from "./routing";
import { commandMatches } from "./command-palette";

type Services =
  | Auth
  | Boot
  | ExtendYear
  | LeavePage
  | LoadYear
  | MoveEvent
  | MutateEvent
  | Navigate
  | OpenExternal
  | PersistSelection
  | Preference
  | SaveSidebar;
export type AppCommand = Command.Command<Message | Component.Noop, Services>;
/** What a transition returns: the next Model and the Commands it issues. */
export type Result = { readonly model: Model; readonly commands?: ReadonlyArray<AppCommand> };

const cellFor = (date: string) => ({
  month: Number(date.slice(5, 7)) - 1,
  day: Number(date.slice(8, 10)),
});
// The months to mount around `month` until the next scroll reports the real ones.
// Rows show the whole year at once, and moving within it may not scroll at all,
// so rows already scrolled to stay mounted.
const monthWindow = (model: Model, month: number, sameYear: boolean) => {
  const around = model.width < 768 ? 1 : 3;
  return usesRows(model)
    ? { firstMonth: 0, lastMonth: Math.max(11, sameYear ? model.lastMonth : 0) }
    : { firstMonth: Math.max(0, month - around), lastMonth: month + around };
};
// Swapping between rows and columns moves every day, so bring the active one back.
const relayout = (model: Model, next: Model): Result =>
  usesRows(model) === usesRows(next) || next.printing
    ? { model: next }
    : {
        model: { ...next, ...monthWindow(next, cellFor(next.date).month, false) },
        commands: next.mode === "grid" ? [RevealDate.make({ date: next.date, focus: false })] : [],
      };
// LoadYear runs in switch mode, so a load still in flight is interrupted and
// stops calling Google for a year nobody is looking at. Its result would be
// dropped anyway by the id check in SucceededLoad and FailedLoad.
// It reloads every column already scrolled through, so a refresh keeps them.
const loadYear = (model: Model, reset = false): Result => ({
  model: { ...model, loading: true, error: null, loadId: model.loadId + 1, extending: "idle" },
  commands: [
    LoadYear.make({
      year: model.year,
      id: model.loadId + 1,
      demo: model.page === "demo",
      reset,
      columns: model.columns,
    }),
  ],
});
// Once the grid or timeline reaches its last loaded month, the next months load
// and append, so scrolling right never runs out of months.
const extendYear = (model: Model, reach: number): Result => {
  const to = Math.min(model.columns + YEAR_VIEW_EXTEND_COLUMNS, maxYearViewColumns(model.year));
  if (
    (model.page !== "calendar" && model.page !== "demo") ||
    model.printing ||
    !model.hydrated ||
    model.loading ||
    model.extending !== "idle" ||
    reach < model.columns - 1 ||
    to <= model.columns
  )
    return { model };
  return {
    model: { ...model, extending: "loading" },
    commands: [
      ExtendYear.make({
        year: model.year,
        id: model.loadId,
        demo: model.page === "demo",
        from: model.columns,
        to,
      }),
    ],
  };
};
// How far right the view reaches: the grid's last scrolled-to column, or the
// last loaded month while the timeline sits near its edge.
const reach = (model: Model) =>
  model.mode === "timeline" && model.timelineNearEnd ? model.columns : model.lastMonth;
// A new year starts again from its own months and the next year's preview.
const freshYear = { events: [], hydrated: false, columns: INITIAL_YEAR_VIEW_COLUMNS } as const;
const navigate = (href: string, replace: boolean): AppCommand => Navigate.make({ href, replace });
const leave = (href: string): AppCommand => LeavePage.make({ href });
const dialogFocus: Readonly<Record<Dialog, FocusTarget>> = {
  none: YearApplication,
  create: EventTitle,
  edit: EventTitle,
  move: MoveDate,
  delete: ConfirmDelete,
  commands: CommandSearch,
  calendars: DrawerConnect,
  help: DialogClose,
  settings: DialogClose,
};
// The dialog itself opens and closes from the Model; this moves focus into it,
// or back out to `target` ("none" leaves focus where it is).
const overlay = (
  model: Model,
  dialog: Dialog,
  target: FocusTarget | "none" = dialogFocus[dialog],
): Result => ({
  model: { ...model, dialog, busy: false, dialogError: null, commandQuery: "" },
  commands: [
    ...(target === "none" ? [] : [focusRef(target, true)]),
    ...(dialog === "none" && model.details
      ? [RevealDate.make({ date: model.date, focus: false })]
      : []),
  ],
});
const navigateTo = (
  model: Model,
  date: string,
  details = model.details,
  replace = true,
  mode = model.mode,
): Result => {
  const year = Number(date.slice(0, 4));
  if (year < 1970 || year > 2100) return { model };
  const changedYear = year !== model.year;
  const cell = cellFor(date);
  const next: Model = {
    ...model,
    year,
    date,
    details,
    mode,
    yearInput: String(year),
    digits: "",
    selectedKey: details ? model.selectedKey : null,
    ...monthWindow(model, cell.month, !changedYear),
    ...(changedYear ? { ...freshYear, selectedKey: null } : {}),
    timelineStart: windowStartIndex(model.zoom, parseDateInput(date), year),
  };
  const pending = changedYear ? loadYear(next) : { model: next, commands: [] };
  const selected = details
    ? (eventsForDate(pending.model).find(
        (event) => eventKey(event) === pending.model.selectedKey,
      ) ?? eventsForDate(pending.model)[0])
    : undefined;
  return {
    model: { ...pending.model, selectedKey: selected ? eventKey(selected) : null },
    commands: [
      ...(pending.commands ?? []),
      navigate(calendarHref(next), replace),
      ...(mode === "grid"
        ? [RevealDate.make({ date, focus: true })]
        : [RevealTimeline.make({ index: next.timelineStart, focus: true })]),
    ],
  };
};

const enterRoute = (model: Model, href: string, connected: boolean): Result => {
  const route = resolveRoute(href, model.today, connected);
  const changed = route.year !== model.year || route.page !== model.page;
  const next: Model = {
    ...model,
    ...route,
    href: route.page === "callback" ? "/auth/callback" : href,
    yearInput: String(route.year),
    ...monthWindow(model, cellFor(route.date).month, !changed),
    timelineStart: windowStartIndex(model.zoom, parseDateInput(route.date), route.year),
    ...(changed ? { ...freshYear, selectedKey: null, dialog: "none", query: "" } : {}),
  };
  if (route.page === "callback")
    return {
      model: next,
      commands: model.page === "callback" ? [] : [Auth.make({ operation: "callback" })],
    };
  if (route.page !== "calendar" && route.page !== "demo")
    return {
      model: { ...next, loading: false },
      commands:
        route.page === "signed-out" &&
        new URL(href, "https://julian.invalid").pathname !== `/${route.year}`
          ? [navigate(calendarHref(next), true)]
          : [],
    };
  const loaded = changed || !model.hydrated ? loadYear(next) : { model: next, commands: [] };
  const selected = route.details
    ? (eventsForDate(loaded.model).find((event) => eventKey(event) === model.selectedKey) ??
      eventsForDate(loaded.model)[0])
    : undefined;
  const url = new URL(href, "https://julian.invalid");
  const canonical = `${route.page === "demo" ? "/demo" : ""}/${route.year}`;
  return {
    model: { ...loaded.model, selectedKey: selected ? eventKey(selected) : null },
    commands: [
      ...(loaded.commands ?? []),
      ...(url.pathname !== canonical ||
      (!url.searchParams.has("month") && !url.searchParams.has("day"))
        ? [navigate(calendarHref(next), true)]
        : []),
      ...(route.mode === "grid"
        ? [RevealDate.make({ date: route.date, focus: true })]
        : [RevealTimeline.make({ index: next.timelineStart, focus: true })]),
    ],
  };
};

export const init = (): Result => ({ model: initialModel(), commands: [Boot.make()] });

const moveEvent = (model: Model, key: string, date: string): Result => {
  const before = model.events.find((event) => eventKey(event) === key);
  if (!before || !before.allDay || !canModify(model, before) || isPending(model, before))
    return { model };
  const target = parseDateInput(date);
  if (
    !Number.isFinite(target.getTime()) ||
    target.getFullYear() < 1970 ||
    target.getFullYear() > 2100
  )
    return { model: { ...model, dialogError: "Choose a valid start date." } };
  const closed = model.dialog === "move" ? overlay(model, "none") : { model, commands: [] };
  if (before.start.slice(0, 10) === date) return closed;
  const dates = moveAllDayDates(before, date);
  const id = model.nextMoveId;
  return {
    model: {
      ...closed.model,
      events: model.events.map((event) =>
        eventKey(event) === key ? { ...event, ...dates } : event,
      ),
      nextMoveId: id + 1,
      pending: [...model.pending, { id, year: model.year, before, ...dates }],
      error: null,
      failNextMove: false,
      status: `Saving ${before.title}…`,
    },
    commands: [
      ...(closed.commands ?? []),
      MoveEvent.make({ id, before, date, demo: model.page === "demo", fail: model.failNextMove }),
    ],
  };
};

const startMutation = (model: Model): Result => {
  if (model.busy) return { model };
  const event = selectedEvent(model) ?? null;
  if (model.dialog === "move")
    return event ? moveEvent(model, eventKey(event), model.moveDate) : { model };
  if (model.dialog !== "create" && model.dialog !== "edit" && model.dialog !== "delete")
    return { model };
  const calendar = getDefaultWritableCalendar(model.calendars);
  if (model.dialog !== "create" && (!event || !canModify(model, event))) return { model };
  if (model.dialog === "create" && !calendar)
    return {
      model: { ...model, dialogError: "Connect a writable Google calendar to create events." },
    };
  const title = model.titleInput.trim();
  if (model.dialog !== "delete" && !title)
    return { model: { ...model, dialogError: "Enter an event title." } };
  return {
    model: { ...model, busy: true, dialogError: null },
    commands: [
      MutateEvent.make({
        year: model.year,
        demo: model.page === "demo",
        operation: model.dialog,
        event,
        calendar,
        title,
        date: model.date,
      }),
    ],
  };
};

const action = (model: Model, name: string): Result => {
  const event = selectedEvent(model);
  switch (name) {
    case "today":
      return navigateTo(model, model.today, false, false);
    case "toggle-mode":
      return navigateTo(
        model,
        model.date,
        false,
        true,
        model.mode === "grid" ? "timeline" : "grid",
      );
    case "previous-year":
    case "next-year": {
      const year = model.year + (name === "next-year" ? 1 : -1);
      const cell = clampCell(cellFor(model.date), year);
      return navigateTo(
        model,
        toDateInputValue(new Date(year, cell.month, cell.day)),
        false,
        false,
      );
    }
    case "refresh":
      return loadYear(model);
    case "reset-demo":
      return model.page === "demo"
        ? loadYear(
            { ...model, query: "", details: false, selectedKey: null, tourRunning: false },
            true,
          )
        : { model };
    case "sidebar":
      return model.width < 768
        ? overlay(model, model.dialog === "calendars" ? "none" : "calendars")
        : {
            model: { ...model, sidebarCollapsed: !model.sidebarCollapsed },
            commands: [
              SaveSidebar.make({ demo: model.page === "demo", collapsed: !model.sidebarCollapsed }),
            ],
          };
    case "calendars":
      return overlay(model, "calendars");
    case "close-dialog":
      return model.busy
        ? { model }
        : overlay(model, "none", model.dialog === "calendars" ? "none" : undefined);
    case "create":
      return overlay({ ...model, titleInput: "" }, "create");
    case "edit":
      return event && canModify(model, event)
        ? overlay({ ...model, titleInput: event.title }, "edit")
        : { model };
    case "move":
      return event?.allDay && canModify(model, event)
        ? overlay({ ...model, moveDate: event.start.slice(0, 10) }, "move")
        : { model };
    case "delete":
      return event && canModify(model, event) ? overlay(model, "delete") : { model };
    case "submit":
      return startMutation(model);
    case "help":
    case "commands":
    case "settings":
      return overlay(model, name);
    case "clear-search":
      return {
        model: { ...model, query: "" },
        commands: [focusRef(YearApplication)],
      };
    case "theme": {
      const theme = nextThemeMode(model.theme);
      return {
        model: { ...model, theme },
        commands: [Preference.make({ key: "theme", value: theme })],
      };
    }
    case "connect":
      return {
        model: { ...model, connecting: true, error: null },
        commands: [Auth.make({ operation: "connect" })],
      };
    case "logout":
      return { model, commands: [Auth.make({ operation: "logout" })] };
    case "dismiss-error":
      return { model: { ...model, error: null } };
    case "fail-next":
      return { model: { ...model, failNextMove: !model.failNextMove } };
    case "open-day":
      return {
        model,
        commands: [
          OpenExternal.make({
            href: `https://calendar.google.com/calendar/u/0/r/day/${model.year}/${Number(model.date.slice(5, 7))}/${Number(model.date.slice(8, 10))}`,
          }),
        ],
      };
    case "open-event":
      return event?.htmlLink
        ? { model, commands: [OpenExternal.make({ href: event.htmlLink })] }
        : event?.calendarId === "__google_tasks__"
          ? action(model, "open-day")
          : { model };
    case "previous-window":
    case "next-window":
      return navigateTo(
        model,
        toDateInputValue(
          shiftTimelineWindow(
            model.zoom,
            parseDateInput(model.date),
            name === "next-window" ? 1 : -1,
          ),
        ),
        false,
      );
    case "tour":
      return model.tourRunning
        ? { model: { ...model, tourRunning: false, tour: 0 } }
        : {
            model: { ...model, tourRunning: true },
            commands: [TourTick.make({ step: 1, millis: 300 })],
          };
    default:
      return { model };
  }
};

const pressedKey = (model: Model, message: Extract<Message, { _tag: "PressedKey" }>): Result => {
  const { key, code, shift, alt, mod, area } = message;
  const lower = key.toLowerCase();
  if (area === "search") return key === "Escape" ? action(model, "clear-search") : { model };
  if (area === "input") return key === "Escape" ? action(model, "close-dialog") : { model };
  if (key === "/")
    return { ...overlay(model, "none", EventSearch), model: { ...model, dialog: "none" } };
  if (mod && lower === "k") return action(model, "commands");
  if (model.dialog !== "none") return key === "Escape" ? action(model, "close-dialog") : { model };
  if (key === "Escape") return navigateTo(model, model.date, false);
  if (key === "?") return action(model, "help");
  if (lower === "s") return action(model, "sidebar");
  if (lower === "t") return action(model, shift ? "theme" : "today");
  if (lower === "r") return action(model, "refresh");
  if (lower === "v")
    return navigateTo(model, model.date, false, true, model.mode === "grid" ? "timeline" : "grid");
  if (lower === "n") return action(model, "create");
  if (lower === "e") return action(model, "edit");
  if (lower === "m") return action(model, "move");
  if (mod && key === "Backspace") return action(model, "delete");
  if (area === "sidebar" || area === "toolbar") return { model };
  if (model.mode === "timeline") {
    if (key === "+" || key === "=" || key === "-")
      return update(
        model,
        Message.ChangedZoom({ zoom: stepZoom(TIMELINE_ZOOMS, model.zoom, key === "-" ? 1 : -1) }),
      );
    if (key === "[" || key === "]")
      return action(model, key === "[" ? "previous-window" : "next-window");
    if (key.startsWith("Arrow") && model.timelineKey) {
      const rows = buildTimelineRows(
        visibleEvents(model),
        model.selectedCalendarIds,
        model.year,
        undefined,
        timelineEnd(model),
      );
      const next = adjacentTimelineBar(
        rows,
        model.timelineKey,
        key.slice(5).toLowerCase() as "left" | "right" | "up" | "down",
      );
      return next
        ? {
            model: { ...model, timelineKey: next, selectedKey: next },
            commands: [focusRef(TimelineBar.at(next))],
          }
        : { model };
    }
  }
  if (key === "Enter")
    return shift
      ? action(model, "open-day")
      : model.details
        ? action(model, "open-event")
        : navigateTo(model, model.date, true);
  if (key === " ") return navigateTo(model, model.date, !model.details);
  if (
    model.details &&
    ["ArrowUp", "ArrowDown", "[", "]", "ArrowLeft", "ArrowRight"].includes(key)
  ) {
    const events = eventsForDate(model);
    const index = events.findIndex((event) => eventKey(event) === model.selectedKey);
    const next =
      events[
        Math.max(
          0,
          Math.min(
            events.length - 1,
            index + (["ArrowUp", "ArrowLeft", "["].includes(key) ? -1 : 1),
          ),
        )
      ];
    return next ? { model: { ...model, selectedKey: eventKey(next) } } : { model };
  }
  const cell = cellFor(model.date);
  const step = resolveArrowMoveStep({
    key: arrowForLayout(key, alt, usesRows(model)),
    shiftKey: shift,
    altKey: alt,
  });
  if (step) {
    // Month steps run on past December into the next year, as the grid does.
    const month = new Date(model.year + step.yearDelta, cell.month + step.horizontalMonths, 1);
    const target = step.verticalDays
      ? addDays(parseDateInput(model.date), step.verticalDays)
      : new Date(
          month.getFullYear(),
          month.getMonth(),
          Math.min(cell.day, daysInMonth(month.getFullYear(), month.getMonth())),
        );
    return navigateTo(model, toDateInputValue(target), false, target.getFullYear() === model.year);
  }
  if (key === "Home" || key === "End")
    return navigateTo(
      model,
      toDateInputValue(
        new Date(model.year, cell.month, key === "Home" ? 1 : daysInMonth(model.year, cell.month)),
      ),
      false,
    );
  if (key === "PageUp" || key === "PageDown")
    return navigateTo(
      model,
      toDateInputValue(addDays(parseDateInput(model.date), key === "PageUp" ? -7 : 7)),
      false,
    );
  const digit = shift ? digitFromKeyboardCode(code) : /^\d$/.test(key) ? key : null;
  if (digit !== null) {
    const kind = shift ? "month" : "day";
    const result = resolveDayTypeaheadInput({
      key: digit,
      buffer: model.digitKind === kind ? model.digits : "",
      maxDay: shift ? 12 : daysInMonth(model.year, cell.month),
    });
    if (!result) return { model };
    const base = {
      ...model,
      digits: result.nextBuffer,
      digitKind: kind,
      digitId: model.digitId + 1,
    };
    const target =
      result.commitDay === null
        ? { model: base, commands: [] }
        : navigateTo(
            base,
            toDateInputValue(
              new Date(
                model.year,
                shift ? result.commitDay - 1 : cell.month,
                shift
                  ? Math.min(cell.day, daysInMonth(model.year, result.commitDay - 1))
                  : result.commitDay,
              ),
            ),
            false,
          );
    return {
      model: { ...target.model, digits: result.nextBuffer, digitKind: kind, digitId: base.digitId },
      commands: [...(target.commands ?? []), DigitTimeout.make({ id: base.digitId })],
    };
  }
  return { model };
};

export const update = (model: Model, message: Message): Result =>
  Message.match(message, {
    Booted: ({
      href,
      today,
      connected,
      width,
      theme,
      sidebarCollapsed,
      fontSize,
      density,
      platform,
      reducedMotion,
    }) => {
      const entered = enterRoute(
        {
          ...model,
          today,
          width,
          theme,
          sidebarCollapsed,
          fontSize,
          density,
          platform,
          reducedMotion,
        },
        href,
        connected,
      );
      const autoplay = entered.model.page === "demo" && width >= 1024 && !reducedMotion;
      return {
        model: {
          ...entered.model,
          sidebarCollapsed: entered.model.page === "demo" ? false : entered.model.sidebarCollapsed,
          tourRunning: autoplay,
        },
        commands: [
          ...(entered.commands ?? []),
          Preference.make({ key: "theme", value: theme }),
          ...(autoplay ? [TourTick.make({ step: 1, millis: 300 })] : []),
        ],
      };
    },
    ChangedUrl: ({ href }) => enterRoute(model, href, model.page === "calendar"),
    ClickedLink: ({ href, internal }) => {
      if (!internal) return { model, commands: [leave(href)] };
      const url = new URL(href, "https://julian.invalid");
      if (url.hash === "#main-content") return { model, commands: [focusRef(MainContent)] };
      // The marketing pages are prerendered HTML outside the app.
      return {
        model,
        commands: [
          ["/home", "/privacy", "/terms"].includes(url.pathname)
            ? leave(href)
            : navigate(href, false),
        ],
      };
    },
    SucceededLoad: ({ id, year, calendars, events, selectedCalendarIds, failures }) => {
      if (id !== model.loadId || year !== model.year) return { model };
      const merged = events.map((event) => {
        const pending = model.pending.find(
          (move) => move.year === year && eventKey(move.before) === eventKey(event),
        );
        return pending ? { ...event, start: pending.start, end: pending.end } : event;
      });
      const next = {
        ...model,
        calendars,
        events: merged,
        selectedCalendarIds,
        failures,
        loading: false,
        hydrated: true,
        error: null,
        status: failures.length ? "Some calendars could not be loaded." : "Calendar loaded.",
      };
      const selected = model.details
        ? (eventsForDate(next).find((event) => eventKey(event) === model.selectedKey) ??
          eventsForDate(next)[0])
        : undefined;
      const extended = extendYear(
        { ...next, selectedKey: selected ? eventKey(selected) : null },
        reach(model),
      );
      return {
        model: extended.model,
        commands: [
          ...(model.mode === "grid" ? [RevealDate.make({ date: model.date, focus: true })] : []),
          ...(extended.commands ?? []),
        ],
      };
    },
    FailedLoad: ({ id, year, error }) =>
      id === model.loadId && year === model.year
        ? { model: { ...model, loading: false, hydrated: true, error } }
        : { model },
    SucceededExtend: ({ id, year, from, to, events, failures }) => {
      if (id !== model.loadId || year !== model.year || from !== model.columns) return { model };
      // Events crossing into the new months were already loaded with the earlier ones.
      const known = new Set(model.events.map(eventKey));
      const added = events
        .filter((event) => !known.has(eventKey(event)))
        .map((event) => {
          const pending = model.pending.find(
            (move) => move.year === year && eventKey(move.before) === eventKey(event),
          );
          return pending ? { ...event, start: pending.start, end: pending.end } : event;
        });
      const reported = new Set(model.failures.map((failure) => failure.source));
      return extendYear(
        {
          ...model,
          events: [...model.events, ...added],
          failures: [
            ...model.failures,
            ...failures.filter((failure) => !reported.has(failure.source)),
          ],
          columns: to,
          extending: "idle",
        },
        reach(model),
      );
    },
    // A failed span stays off until the next load, so scrolling does not retry it in a loop.
    FailedExtend: ({ id, year, from, error }) =>
      id === model.loadId && year === model.year && from === model.columns
        ? {
            model: {
              ...model,
              extending: "failed" as const,
              // The error toast shows it and offers Retry, which reloads every month.
              error: `More months failed to load: ${error}`,
            },
          }
        : { model },
    SubmittedCommand: () => {
      const match = commandMatches(model)[0];
      return match ? update(model, Message.ClickedAction({ action: match.action })) : { model };
    },
    ClickedAction: ({ action: name }) => {
      const base = name === "tour" ? model : { ...model, tourRunning: false };
      if (
        model.dialog === "commands" &&
        [
          "today",
          "refresh",
          "sidebar",
          "theme",
          "toggle-mode",
          "previous-year",
          "next-year",
          "connect",
          "logout",
        ].includes(name)
      ) {
        const closed = overlay(base, "none");
        const result = action(closed.model, name);
        return { ...result, commands: [...(closed.commands ?? []), ...(result.commands ?? [])] };
      }
      return action(base, name);
    },
    ChangedField: ({ field, value }) => ({ model: { ...model, [field]: value } }),
    SubmittedYear: () => {
      const year = parseYearParam(model.yearInput);
      const cell = year === null ? null : clampCell(cellFor(model.date), year);
      return year !== null && cell
        ? navigateTo(model, toDateInputValue(new Date(year, cell.month, cell.day)), false, false)
        : { model: { ...model, yearInput: String(model.year) } };
    },
    ClickedDate: ({ date }) => navigateTo(model, date, true),
    ClickedEvent: ({ key }) => {
      const event = model.events.find((item) => eventKey(item) === key);
      if (!event) return { model };
      // An event from the next year's preview months opens in its own year.
      const date =
        Number(event.start.slice(0, 4)) >= model.year
          ? event.start.slice(0, 10)
          : `${model.year}-01-01`;
      const result = navigateTo({ ...model, selectedKey: key, timelineKey: key }, date, true);
      return { ...result, model: { ...result.model, selectedKey: key, timelineKey: key } };
    },
    SelectedEvent: ({ key }) => ({ model: { ...model, selectedKey: key, timelineKey: key } }),
    ClickedCalendar: ({ id }) => {
      const selected = model.selectedCalendarIds.includes(id)
        ? model.selectedCalendarIds.filter((item) => item !== id)
        : [...model.selectedCalendarIds, id];
      return {
        model: { ...model, selectedCalendarIds: selected },
        commands: [
          PersistSelection.make({
            demo: model.page === "demo",
            available: model.calendars.map((calendar) => calendar.id),
            selected,
          }),
        ],
      };
    },
    ChangedMode: ({ mode }) => navigateTo(model, model.date, false, true, mode),
    SelectedMonth: ({ month }) =>
      navigateTo(model, `${model.year}-${String(month + 1).padStart(2, "0")}-01`, false),
    ChangedZoom: ({ zoom }) => ({
      model: {
        ...model,
        zoom,
        timelineStart: windowStartIndex(zoom, parseDateInput(model.date), model.year),
      },
      commands: [
        RevealTimeline.make({
          index: windowStartIndex(zoom, parseDateInput(model.date), model.year),
          focus: false,
        }),
      ],
    }),
    ChangedSetting: ({ field, value }) => ({
      model: { ...model, [field]: value },
      commands: [Preference.make({ key: `julian.settings.${field}`, value })],
    }),
    PressedKey: (key) => pressedKey({ ...model, tourRunning: false }, key),
    ElapsedDigits: ({ id }) => {
      if (id !== model.digitId || !model.digits) return { model };
      const cell = cellFor(model.date);
      const value = Number(model.digits);
      return navigateTo(
        model,
        toDateInputValue(
          new Date(
            model.year,
            model.digitKind === "month" ? value - 1 : cell.month,
            model.digitKind === "month"
              ? Math.min(cell.day, daysInMonth(model.year, value - 1))
              : value,
          ),
        ),
        false,
      );
    },
    SucceededMutation: ({ year, operation, event, title }) => {
      if (year !== model.year || !event) return { model };
      const closed = overlay(model, "none");
      const events =
        operation === "create"
          ? [...model.events, event]
          : operation === "delete"
            ? model.events.filter((item) => eventKey(item) !== eventKey(event))
            : model.events.map((item) =>
                eventKey(item) === eventKey(event) ? { ...item, title } : item,
              );
      return {
        ...closed,
        model: {
          ...closed.model,
          events,
          selectedKey: operation === "delete" ? null : eventKey(event),
          status: operation === "delete" ? "Event deleted." : "Event saved.",
        },
      };
    },
    FailedMutation: ({ year, error }) =>
      year === model.year ? { model: { ...model, busy: false, dialogError: error } } : { model },
    SucceededMove: ({ id }) => ({
      model: {
        ...model,
        pending: model.pending.filter((move) => move.id !== id),
        status: "Event moved.",
      },
    }),
    FailedMove: ({ id, error }) => {
      const pending = model.pending.find((move) => move.id === id);
      return pending
        ? {
            model: {
              ...model,
              pending: model.pending.filter((move) => move.id !== id),
              events:
                pending.year === model.year
                  ? model.events.map((event) =>
                      eventKey(event) === eventKey(pending.before)
                        ? { ...event, start: pending.before.start, end: pending.before.end }
                        : event,
                    )
                  : model.events,
              error: `Could not move ${pending.before.title}. ${error} Original dates restored.`,
              status: "Move rolled back.",
            },
          }
        : { model };
    },
    DroppedEvent: ({ key, date }) => moveEvent(model, key, date),
    ChangedViewport: ({ width }) =>
      width >= 768 && model.dialog === "calendars"
        ? overlay({ ...model, width }, "none")
        : relayout(model, { ...model, width }),
    ScrolledTimeline: ({ nearEnd }) => {
      const next =
        nearEnd === model.timelineNearEnd ? model : { ...model, timelineNearEnd: nearEnd };
      return nearEnd ? extendYear(next, next.columns) : { model: next };
    },
    ScrolledGrid: ({ first, last }) =>
      extendYear(
        first === model.firstMonth && last === model.lastMonth
          ? model
          : { ...model, firstMonth: first, lastMonth: last },
        last,
      ),
    ChangedPrint: ({ printing }) => relayout(model, { ...model, printing }),
    ChangedSystemTheme: () =>
      model.theme === "system"
        ? { model, commands: [Preference.make({ key: "theme", value: "system" })] }
        : { model },
    SucceededAuth: () =>
      model.page === "callback"
        ? {
            model: { ...model, status: "Connected to Google." },
            commands: [leave(`/${model.today.slice(0, 4)}`)],
          }
        : { model },
    FailedAuth: ({ error }) => ({ model: { ...model, error, connecting: false, loading: false } }),
    LoggedOut: () => ({
      model: { ...model, page: "signed-out" as const, events: [], calendars: [], pending: [] },
      commands: [leave("/")],
    }),
    AdvancedTour: ({ step }) => {
      if (!model.tourRunning || model.page !== "demo") return { model };
      if (step === 1) {
        const next = navigateTo({ ...model, tour: 1 }, model.today, true);
        return {
          ...next,
          commands: [...(next.commands ?? []), TourTick.make({ step: 2, millis: 4000 })],
        };
      }
      if (step === 2) {
        const next = overlay({ ...model, tour: 2, titleInput: "Dinner with friends" }, "create");
        return {
          ...next,
          commands: [...(next.commands ?? []), TourTick.make({ step: 20, millis: 1500 })],
        };
      }
      if (step === 20) {
        const next = startMutation(model);
        return {
          ...next,
          commands: [...(next.commands ?? []), TourTick.make({ step: 3, millis: 2000 })],
        };
      }
      if (step === 3) {
        const next = overlay({ ...model, tour: 3 }, "commands");
        return {
          ...next,
          commands: [...(next.commands ?? []), TourTick.make({ step: 4, millis: 3500 })],
        };
      }
      return overlay({ ...model, tour: 0, tourRunning: false }, "none");
    },
  });
