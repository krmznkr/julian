import type { Command, Component } from "effect/ui";
import {
  addDays,
  columnMonth,
  columnOf,
  eventYears,
  FIRST_CALENDAR_YEAR,
  getDefaultWritableCalendar,
  LAST_CALENDAR_YEAR,
  moveAllDayDates,
  parseDateInput,
  toDateInputValue,
} from "@julian/domain";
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
  LeavePage,
  LoadYear,
  MoveEvent,
  MutateEvent,
  Navigate,
  OpenExternal,
  PersistSelection,
  Preference,
  RevealDate,
  SettleScroll,
  TourTick,
  focusRef,
} from "./commands";
import {
  CommandSearch,
  ConfirmDelete,
  DialogClose,
  EventSearch,
  EventTitle,
  MainContent,
  MoveDate,
  YearApplication,
  type FocusTarget,
} from "./refs";
import {
  Message,
  canModify,
  dateColumn,
  eventKey,
  eventsForDate,
  eventsInOrder,
  initialModel,
  isPending,
  selectedDays,
  selectedEvent,
  startDay,
  usesRows,
  yearsOnScreen,
  type Dialog,
  type Event,
  type Model,
} from "./model";
import { calendarHref, resolveRoute } from "./routing";
import { commandMatches } from "./command-palette";

type Services =
  | Auth
  | Boot
  | LeavePage
  | LoadYear
  | MoveEvent
  | MutateEvent
  | Navigate
  | OpenExternal
  | PersistSelection
  | Preference;
export type AppCommand = Command.Command<Message | Component.Noop, Services>;
/** What a transition returns: the next Model and the Commands it issues. */
export type Result = { readonly model: Model; readonly commands?: ReadonlyArray<AppCommand> };

const cellFor = (date: string) => ({
  month: Number(date.slice(5, 7)) - 1,
  day: Number(date.slice(8, 10)),
});
const inCalendar = (year: number) => year >= FIRST_CALENDAR_YEAR && year <= LAST_CALENDAR_YEAR;
/** `date`'s month and day in another year, or the month's last day when it is shorter. */
const inYear = (date: string, year: number) => {
  const cell = clampCell(cellFor(date), year);
  return toDateInputValue(new Date(year, cell.month, cell.day));
};

// Rows this near the screen are already mounted, so reaching one is a small step.
const NEARBY_ROWS = 3;
/**
 * Brings `date` into view: the Command that scrolls to it, and the Model with the
 * columns that will be on screen, so they render before the scroll event reports
 * them. Rows jump to a far date's whole year, and `wholeYear` asks for that.
 */
const reveal = (
  model: Model,
  date: string,
  { focus = true, wholeYear = false } = {},
): { readonly model: Model; readonly command: AppCommand } => {
  const column = dateColumn(date);
  const { year } = columnMonth(column);
  const at = (firstMonth: number, lastMonth: number): Model => ({
    ...model,
    year,
    yearInput: String(year),
    firstMonth,
    lastMonth,
  });
  const command = (whole: boolean) => RevealDate.make({ date, focus, wholeYear: whole });
  if (!usesRows(model)) {
    const around = model.width < 768 ? 1 : 2;
    return { model: at(column - around, column + around), command: command(false) };
  }
  const near = column >= model.firstMonth - NEARBY_ROWS && column <= model.lastMonth + NEARBY_ROWS;
  return near && !wholeYear
    ? { model, command: command(false) }
    : { model: at(columnOf(year, 0), columnOf(year, 11)), command: command(true) };
};
/** What to bring back when every month moves: the active day, or the year scrolled to. */
const inView = (model: Model) => {
  const column = dateColumn(model.date);
  return column >= model.firstMonth && column <= model.lastMonth
    ? model.date
    : inYear(model.date, model.year);
};
// Swapping between rows and columns moves every month, and printing shows one year.
const relayout = (model: Model, next: Model): Result => {
  if (next.printing || (usesRows(model) === usesRows(next) && !model.printing))
    return { model: next };
  const revealed = reveal(next, inView(model), { focus: false, wholeYear: true });
  return { model: revealed.model, commands: [revealed.command] };
};

// How long scrolling must need a year before it is asked for.
const SCROLL_LOAD_DELAY = 150;
type LoadOptions = { readonly delay?: number; readonly reset?: boolean };
/**
 * Loads the nearest year that is missing: those on screen first, then one ahead
 * on each side, so scrolling usually finds its months filled in. Each finished
 * load calls this again until nothing is missing.
 */
const loadMissing = (model: Model, { delay = 0, reset = false }: LoadOptions = {}): Result => {
  if ((model.page !== "calendar" && model.page !== "demo") || model.printing) return { model };
  const onScreen = yearsOnScreen(model);
  const wanted = [...onScreen, Math.max(...onScreen) + 1, Math.min(...onScreen) - 1].filter(
    (year) =>
      inCalendar(year) && !model.loadedYears.includes(year) && !model.failedYears.includes(year),
  );
  const [year] = wanted;
  // Let a load that is still useful finish, rather than start it over.
  if (year === undefined || (model.loadingYear !== null && wanted.includes(model.loadingYear)))
    return { model };
  return {
    model: { ...model, loadingYear: year },
    commands: [
      LoadYear.make({
        year,
        id: model.loadId,
        demo: model.page === "demo",
        reset,
        fresh: model.loadedYears.length === 0,
        delay,
      }),
    ],
  };
};
// Loads everything again. Events stay on screen until their year's answer replaces them.
const reload = (model: Model, reset = false): Result =>
  loadMissing(
    {
      ...model,
      error: null,
      failures: [],
      loadId: model.loadId + 1,
      loadedYears: [],
      loadingYear: null,
      failedYears: [],
      staleYears: [...new Set([...model.staleYears, ...model.loadedYears])],
    },
    { reset },
  );
/** `model.events` once `year` has answered with `loaded`. */
const mergeYear = (model: Model, year: number, loaded: readonly Event[]): readonly Event[] => {
  const pending = new Map(model.pending.map((move) => [eventKey(move.before), move]));
  // On a refresh Google's answer wins, except over a move still being saved. A
  // year loaded for the first time only adds events: one already here came with a
  // neighboring year, or was created or moved while this load was under way.
  const fresh = new Set(model.staleYears.includes(year) ? loaded.map(eventKey) : []);
  const kept = model.staleYears.includes(year)
    ? model.events.filter((event) => {
        const key = eventKey(event);
        const years = eventYears(event);
        const answered = years !== null && years.first <= year && years.last >= year;
        return pending.has(key) || (!answered && !fresh.has(key));
      })
    : model.events;
  const known = new Set(kept.map(eventKey));
  return [
    ...kept,
    ...loaded
      .filter((event) => !known.has(eventKey(event)))
      .map((event) => {
        const move = pending.get(eventKey(event));
        return move ? { ...event, start: move.start, end: move.end } : event;
      }),
  ];
};
// The day's open details show the event chosen before, or else its first.
const selectForDetails = (model: Model, key = model.selectedKey): Model => {
  const events = model.details ? eventsForDate(model) : [];
  const selected = events.find((event) => eventKey(event) === key) ?? events[0];
  return { ...model, selectedKey: selected ? eventKey(selected) : null };
};
const navigate = (href: string, replace: boolean): AppCommand => Navigate.make({ href, replace });
const leave = (href: string): AppCommand => LeavePage.make({ href });
const dialogFocus: Readonly<Record<Dialog, FocusTarget>> = {
  none: YearApplication,
  create: EventTitle,
  edit: EventTitle,
  move: MoveDate,
  delete: ConfirmDelete,
  commands: CommandSearch,
  calendars: DialogClose,
  "go-to-date": MoveDate,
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
  model: { ...model, dialog, busy: false, dialogError: null, commandQuery: "", commandIndex: 0 },
  commands: [
    ...(target === "none" ? [] : [focusRef(target, true)]),
    ...(dialog === "none" && model.details
      ? [RevealDate.make({ date: model.date, focus: false, wholeYear: false })]
      : []),
  ],
});
const navigateTo = (
  model: Model,
  date: string,
  details = model.details,
  { replace = true, wholeYear = false, extend = false } = {},
): Result => {
  if (!inCalendar(Number(date.slice(0, 4)))) return { model };
  const revealed = reveal(model, date, { wholeYear });
  const anchor = model.rangeStart ?? model.date;
  const next = selectForDetails({
    ...revealed.model,
    date,
    rangeStart: extend && anchor !== date ? anchor : null,
    details,
    digits: "",
  });
  const loading = loadMissing(next);
  return {
    model: loading.model,
    commands: [
      ...(loading.commands ?? []),
      navigate(calendarHref(next), replace),
      revealed.command,
    ],
  };
};
/** Shows a whole year, on the active day's month and day in it. */
const showYear = (model: Model, year: number): Result =>
  inCalendar(year)
    ? navigateTo(model, inYear(model.date, year), false, { replace: false, wholeYear: true })
    : { model };

const enterRoute = (model: Model, href: string, connected: boolean): Result => {
  const route = resolveRoute(href, model.today, connected);
  const entered = route.page !== model.page;
  const base: Model = {
    ...model,
    page: route.page,
    href: route.page === "callback" ? "/auth/callback" : href,
    date: route.date,
    rangeStart: entered || route.date !== model.date ? null : model.rangeStart,
    details: route.details,
    ...(entered
      ? {
          events: [],
          hydrated: false,
          loadedYears: [],
          loadingYear: null,
          failedYears: [],
          staleYears: [],
          failures: [],
          loadId: model.loadId + 1,
          query: "",
        }
      : {}),
    // A new event is for the days it was opened on.
    ...(entered ||
    route.date.slice(0, 4) !== model.date.slice(0, 4) ||
    (model.dialog === "create" && route.date !== model.date)
      ? { dialog: "none" as const, busy: false }
      : {}),
  };
  const inYearView = { ...base, year: route.year, yearInput: String(route.year) };
  if (route.page === "callback")
    return {
      model: inYearView,
      commands: model.page === "callback" ? [] : [Auth.make({ operation: "callback" })],
    };
  if (route.page !== "calendar" && route.page !== "demo")
    return {
      model: inYearView,
      commands:
        route.page === "signed-out" &&
        new URL(href, "https://julian.invalid").pathname !== `/${route.year}`
          ? [navigate(calendarHref(base), true)]
          : [],
    };
  // The app's own navigation comes back as this route, already in view.
  const moved = entered || route.date !== model.date || route.details !== model.details;
  const wholeYear = entered || !yearsOnScreen(model).includes(route.year);
  const revealed = moved ? reveal(base, route.date, { wholeYear }) : { model: base };
  const loading = loadMissing(selectForDetails(revealed.model));
  const url = new URL(href, "https://julian.invalid");
  const canonical = `${route.page === "demo" ? "/demo" : ""}/${route.year}`;
  return {
    model: loading.model,
    commands: [
      ...(loading.commands ?? []),
      ...(url.pathname !== canonical ||
      (!url.searchParams.has("month") && !url.searchParams.has("day"))
        ? [navigate(calendarHref(base), true)]
        : []),
      ...("command" in revealed ? [revealed.command] : []),
    ],
  };
};

export const init = (): Result => ({ model: initialModel(), commands: [Boot.make()] });

const moveEvent = (model: Model, key: string, date: string): Result => {
  const before = model.events.find((event) => eventKey(event) === key);
  if (!before || !before.allDay || !canModify(model, before) || isPending(model, before))
    return { model };
  const target = parseDateInput(date);
  if (!Number.isFinite(target.getTime()) || !inCalendar(target.getFullYear()))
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
      pending: [...model.pending, { id, before, ...dates }],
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

const goToDate = (model: Model, value: string): Result => {
  const target = parseDateInput(value);
  if (!Number.isFinite(target.getTime()) || !inCalendar(target.getFullYear()))
    return {
      model: {
        ...model,
        dialogError: `Choose a date from ${FIRST_CALENDAR_YEAR} to ${LAST_CALENDAR_YEAR}.`,
      },
    };
  const closed = overlay({ ...model, details: false }, "none");
  const moved = navigateTo(closed.model, value, false, { replace: false });
  return { ...moved, commands: [...(closed.commands ?? []), ...(moved.commands ?? [])] };
};

/**
 * Moves to the next or previous event. With day details open it takes one event at
 * a time; closed, it goes to the next day an event starts on. It stops where a year
 * has yet to load, rather than skip that year's events.
 */
const stepEvent = (model: Model, direction: 1 | -1): Result => {
  const ordered = eventsInOrder(model);
  const at = ordered.findIndex(
    ({ event, day }) =>
      model.details && day === model.date && eventKey(event) === model.selectedKey,
  );
  // An event still running from an earlier day is not among this day's starts.
  const inside = model.details && at === -1;
  const target =
    at !== -1
      ? ordered[at + direction]
      : direction === 1
        ? ordered.find(({ day }) => (inside ? day >= model.date : day > model.date))
        : [...ordered].reverse().find(({ day }) => day < model.date);
  const from = Number(model.date.slice(0, 4));
  const to = target ? Number(target.day.slice(0, 4)) : from;
  const known = new Set([...model.loadedYears, ...model.staleYears]);
  const reachable = Array.from({ length: Math.abs(to - from) + 1 }, (_, index) =>
    known.has(from + index * direction),
  ).every(Boolean);
  if (!target || !reachable)
    return {
      model: { ...model, status: `No ${direction === 1 ? "later" : "earlier"} event loaded.` },
    };
  return navigateTo(
    {
      ...model,
      selectedKey: eventKey(target.event),
      status: `${target.event.title}, ${target.day}`,
    },
    target.day,
  );
};

/** Opens the first match from the active day on, or else the first of all. */
const openMatch = (model: Model): Result => {
  if (!model.query.trim()) return { model };
  const ordered = eventsInOrder(model);
  const target = ordered.find(({ day }) => day >= model.date) ?? ordered[0];
  return target
    ? navigateTo({ ...model, selectedKey: eventKey(target.event) }, target.day, true)
    : { model };
};

const startMutation = (model: Model): Result => {
  if (model.busy) return { model };
  const event = selectedEvent(model) ?? null;
  if (model.dialog === "move")
    return event ? moveEvent(model, eventKey(event), model.moveDate) : { model };
  if (model.dialog === "go-to-date") return goToDate(model, model.moveDate);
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
  const { first } = selectedDays(model);
  const last = parseDateInput(model.moveDate);
  if (model.dialog === "create" && (!inCalendar(last.getFullYear()) || model.moveDate < first))
    return { model: { ...model, dialogError: "Choose a last day on or after the first." } };
  return {
    model: { ...model, busy: true, dialogError: null },
    commands: [
      MutateEvent.make({
        demo: model.page === "demo",
        operation: model.dialog,
        event,
        calendar,
        title,
        date: first,
        lastDate: model.dialog === "create" ? model.moveDate : first,
      }),
    ],
  };
};

const action = (model: Model, name: string): Result => {
  const event = selectedEvent(model);
  switch (name) {
    case "today":
      return navigateTo(model, model.today, false, { replace: false, wholeYear: true });
    case "previous-year":
      return showYear(model, model.year - 1);
    case "next-year":
      return showYear(model, model.year + 1);
    case "refresh":
      return reload(model);
    case "reset-demo":
      return model.page === "demo"
        ? reload(
            {
              ...model,
              events: [],
              pending: [],
              query: "",
              details: false,
              selectedKey: null,
              tourRunning: false,
            },
            true,
          )
        : { model };
    case "calendars":
      return overlay(model, "calendars");
    case "close-dialog":
      return model.busy
        ? { model }
        : overlay(model, "none", model.dialog === "calendars" ? "none" : undefined);
    case "create":
      return overlay({ ...model, titleInput: "", moveDate: selectedDays(model).last }, "create");
    case "edit":
      return event && canModify(model, event)
        ? overlay({ ...model, titleInput: event.title }, "edit")
        : { model };
    case "move":
      return event?.allDay && canModify(model, event)
        ? overlay({ ...model, moveDate: event.start.slice(0, 10) }, "move")
        : { model };
    case "go-to-date":
      return overlay({ ...model, moveDate: model.date }, "go-to-date");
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
            href: `https://calendar.google.com/calendar/u/0/r/day/${model.date.split("-").map(Number).join("/")}`,
          }),
        ],
      };
    case "open-event":
      return event?.htmlLink
        ? { model, commands: [OpenExternal.make({ href: event.htmlLink })] }
        : { model };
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
  if (area === "search")
    return key === "Escape"
      ? action(model, "clear-search")
      : key === "Enter"
        ? openMatch(model)
        : { model };
  if (area === "input") return key === "Escape" ? action(model, "close-dialog") : { model };
  if (key === "/")
    return { ...overlay(model, "none", EventSearch), model: { ...model, dialog: "none" } };
  if (lower === "k" && (model.dialog === "none" || model.dialog === "calendars"))
    return action(model, "commands");
  if (model.dialog === "calendars") {
    const calendar = shift ? undefined : model.calendars[Number(digitFromKeyboardCode(code)) - 1];
    if (calendar) return update(model, Message.ClickedCalendar({ id: calendar.id }));
    if (lower === "c") return action(model, "close-dialog");
  }
  if (model.dialog !== "none") return key === "Escape" ? action(model, "close-dialog") : { model };
  if (key === "Escape")
    // With nothing to close, a scrolled grid stays where it is.
    return model.details
      ? navigateTo(model, model.date, false)
      : { model: { ...model, rangeStart: null }, commands: [focusRef(YearApplication, true)] };
  if (key === "?") return action(model, "help");
  if (lower === "s") return action(model, "settings");
  if (lower === "c") return action(model, "calendars");
  if (lower === "g") return action(model, "go-to-date");
  if (lower === "t") return action(model, shift ? "theme" : "today");
  if (lower === "r") return action(model, "refresh");
  if (lower === "n") return action(model, "create");
  if (lower === "e") return action(model, "edit");
  if (lower === "m") return action(model, "move");
  if (mod && key === "Backspace") return action(model, "delete");
  if (area === "panel" || area === "toolbar") return { model };
  if (key === "Enter")
    return shift
      ? action(model, "open-day")
      : model.details
        ? action(model, "open-event")
        : navigateTo(model, model.date, true);
  if (key === " ") return navigateTo(model, model.date, !model.details);
  if (alt && (key === "ArrowUp" || key === "ArrowDown")) {
    const back = key === "ArrowUp";
    return shift
      ? action(model, back ? "previous-year" : "next-year")
      : stepEvent(model, back ? -1 : 1);
  }
  if (alt && (key === "ArrowLeft" || key === "ArrowRight"))
    return navigateTo(
      model,
      toDateInputValue(addDays(parseDateInput(model.date), key === "ArrowLeft" ? -7 : 7)),
    );
  // Up and down choose an event in the open day; left and right turn to the day beside it.
  if (model.details && !shift && (key === "ArrowLeft" || key === "ArrowRight"))
    return navigateTo(
      model,
      toDateInputValue(addDays(parseDateInput(model.date), key === "ArrowLeft" ? -1 : 1)),
    );
  if (model.details && !shift && (key === "ArrowUp" || key === "ArrowDown")) {
    const events = eventsForDate(model);
    const index = events.findIndex((event) => eventKey(event) === model.selectedKey);
    const next =
      events[Math.max(0, Math.min(events.length - 1, index + (key === "ArrowUp" ? -1 : 1)))];
    return next ? { model: { ...model, selectedKey: eventKey(next) } } : { model };
  }
  const cell = cellFor(model.date);
  const year = Number(model.date.slice(0, 4));
  const step = resolveArrowMoveStep(arrowForLayout(key, usesRows(model)));
  // Shift selects from the active day to wherever the same key would move it.
  const selecting = { extend: shift };
  const details = model.details && !shift;
  if (step) {
    // Month steps run on past December into the next year, as the grid does.
    const month = new Date(year, cell.month + step.horizontalMonths, 1);
    const target = step.verticalDays
      ? addDays(parseDateInput(model.date), step.verticalDays)
      : new Date(
          month.getFullYear(),
          month.getMonth(),
          Math.min(cell.day, daysInMonth(month.getFullYear(), month.getMonth())),
        );
    return navigateTo(model, toDateInputValue(target), details, {
      ...selecting,
      replace: target.getFullYear() === year,
    });
  }
  if (key === "Home" || key === "End")
    return navigateTo(
      model,
      toDateInputValue(
        new Date(year, cell.month, key === "Home" ? 1 : daysInMonth(year, cell.month)),
      ),
      details,
      selecting,
    );
  if (shift && (key === "PageUp" || key === "PageDown"))
    return action(model, key === "PageUp" ? "previous-year" : "next-year");
  if (key === "PageUp" || key === "PageDown")
    return navigateTo(
      model,
      toDateInputValue(addDays(parseDateInput(model.date), key === "PageUp" ? -7 : 7)),
    );
  const digit = shift ? digitFromKeyboardCode(code) : /^\d$/.test(key) ? key : null;
  if (digit !== null) {
    const kind = shift ? "month" : "day";
    const result = resolveDayTypeaheadInput({
      key: digit,
      buffer: model.digitKind === kind ? model.digits : "",
      maxDay: shift ? 12 : daysInMonth(year, cell.month),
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
                year,
                shift ? result.commitDay - 1 : cell.month,
                shift
                  ? Math.min(cell.day, daysInMonth(year, result.commitDay - 1))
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
    Booted: ({ href, today, connected, width, theme, fontSize, density, platform }) => {
      const entered = enterRoute(
        {
          ...model,
          today,
          width,
          theme,
          fontSize,
          density,
          platform,
        },
        href,
        connected,
      );
      return {
        model: entered.model,
        commands: [...(entered.commands ?? []), Preference.make({ key: "theme", value: theme })],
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
      if (id !== model.loadId || model.loadedYears.includes(year)) return { model };
      const reported = new Set(model.failures.map((failure) => failure.source));
      const all = [
        ...model.failures,
        ...failures.filter((failure) => !reported.has(failure.source)),
      ];
      const next = selectForDetails({
        ...model,
        // Later years come with the same calendars, and must not undo a choice made since.
        ...(model.loadedYears.length === 0 ? { calendars, selectedCalendarIds } : {}),
        events: mergeYear(model, year, events),
        failures: all,
        loadedYears: [...model.loadedYears, year],
        loadingYear: model.loadingYear === year ? null : model.loadingYear,
        staleYears: model.staleYears.filter((stale) => stale !== year),
        hydrated: true,
        status: all.length ? "Some calendars could not be loaded." : "Calendar loaded.",
      });
      const loading = loadMissing(next);
      return {
        model: loading.model,
        commands: loading.commands ?? [],
      };
    },
    // A year loading ahead fails quietly, and scrolling on asks for it again. One on
    // screen stays off until the next refresh, so scrolling does not retry it in a
    // loop. The error toast shows it and offers Retry, which loads every year again.
    FailedLoad: ({ id, year, error }) => {
      if (id !== model.loadId || year !== model.loadingYear) return { model };
      if (!yearsOnScreen(model).includes(year)) return { model: { ...model, loadingYear: null } };
      return {
        model: {
          ...model,
          loadingYear: null,
          failedYears: [...model.failedYears, year],
          hydrated: true,
          error: model.hydrated ? `Could not load ${year}: ${error}` : error,
        },
      };
    },
    SubmittedCommand: () => {
      const match = commandMatches(model)[model.commandIndex];
      return match ? update(model, Message.ClickedAction({ action: match.action })) : { model };
    },
    MovedCommand: ({ step }) => {
      const count = commandMatches(model).length;
      return count === 0
        ? { model }
        : { model: { ...model, commandIndex: (model.commandIndex + step + count) % count } };
    },
    ClickedAction: ({ action: name }) => {
      const base = name === "tour" ? model : { ...model, tourRunning: false };
      if (
        model.dialog === "commands" &&
        ["today", "refresh", "theme", "previous-year", "next-year", "connect", "logout"].includes(
          name,
        )
      ) {
        const closed = overlay(base, "none");
        const result = action(closed.model, name);
        return { ...result, commands: [...(closed.commands ?? []), ...(result.commands ?? [])] };
      }
      return action(base, name);
    },
    ChangedField: ({ field, value }) => ({
      model: {
        ...model,
        [field]: value,
        ...(field === "commandQuery" ? { commandIndex: 0 } : {}),
      },
    }),
    SubmittedYear: () => {
      const year = parseYearParam(model.yearInput);
      return year !== null && year !== model.year
        ? showYear(model, year)
        : { model: { ...model, yearInput: String(model.year) } };
    },
    ClickedDate: ({ date }) => navigateTo(model, date, true),
    SelectedThrough: ({ date }) => navigateTo(model, date, false, { extend: true }),
    ClickedEvent: ({ key }) => {
      const event = model.events.find((item) => eventKey(item) === key);
      if (!event) return { model };
      // One that began before the months on screen opens on the first of them.
      const { year, month } = columnMonth(model.firstMonth);
      const top = toDateInputValue(new Date(year, month, 1));
      const start = startDay(event);
      return navigateTo({ ...model, selectedKey: key }, start < top ? top : start, true);
    },
    SelectedEvent: ({ key }) => ({ model: { ...model, selectedKey: key } }),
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
    SelectedMonth: ({ month }) =>
      navigateTo(model, `${model.year}-${String(month + 1).padStart(2, "0")}-01`, false),
    ChangedSetting: ({ field, value }) => ({
      model: { ...model, [field]: value },
      commands: [Preference.make({ key: `julian.settings.${field}`, value })],
    }),
    PressedKey: (key) => pressedKey({ ...model, tourRunning: false }, key),
    ElapsedDigits: ({ id }) => {
      if (id !== model.digitId || !model.digits) return { model };
      const cell = cellFor(model.date);
      const year = Number(model.date.slice(0, 4));
      const value = Number(model.digits);
      return navigateTo(
        model,
        toDateInputValue(
          new Date(
            year,
            model.digitKind === "month" ? value - 1 : cell.month,
            model.digitKind === "month" ? Math.min(cell.day, daysInMonth(year, value - 1)) : value,
          ),
        ),
        false,
      );
    },
    SucceededMutation: ({ operation, event, title }) => {
      if (!event) return { model };
      // Going back or forward while it saved already closed the dialog.
      const closed = model.busy ? overlay(model, "none") : { model };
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
          rangeStart: operation === "create" ? null : closed.model.rangeStart,
          selectedKey: operation === "delete" ? null : eventKey(event),
          status: operation === "delete" ? "Event deleted." : "Event saved.",
        },
      };
    },
    FailedMutation: ({ error }) => ({
      model: model.busy ? { ...model, busy: false, dialogError: error } : { ...model, error },
    }),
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
              events: model.events.map((event) =>
                eventKey(event) === eventKey(pending.before)
                  ? { ...event, start: pending.before.start, end: pending.before.end }
                  : event,
              ),
              error: `Could not move ${pending.before.title}. ${error} Original dates restored.`,
              status: "Move rolled back.",
            },
          }
        : { model };
    },
    DroppedEvent: ({ key, date }) => moveEvent(model, key, date),
    ChangedViewport: ({ width }) => relayout(model, { ...model, width }),
    ScrolledGrid: ({ first, last }) => {
      if (model.printing || (first === model.firstMonth && last === model.lastMonth))
        return { model };
      const { year } = columnMonth(Math.floor((first + last) / 2));
      const loading = loadMissing(
        {
          ...model,
          firstMonth: first,
          lastMonth: last,
          ...(year === model.year ? {} : { year, yearInput: String(year) }),
        },
        { delay: SCROLL_LOAD_DELAY },
      );
      return { model: loading.model, commands: [...(loading.commands ?? []), SettleScroll.make()] };
    },
    // Keys, new events and the link act on the active day, so it follows once
    // scrolling leaves it behind. Open details and a selection hold it in place.
    SettledScroll: () => {
      const column = dateColumn(model.date);
      if (
        model.details ||
        model.rangeStart !== null ||
        model.dialog !== "none" ||
        model.tourRunning ||
        (column >= model.firstMonth && column <= model.lastMonth)
      )
        return { model };
      const month = cellFor(model.date).month;
      const same = [-1, 0, 1]
        .map((step) => columnOf(model.year + step, month))
        .find((candidate) => candidate >= model.firstMonth && candidate <= model.lastMonth);
      // A few columns may not include the same month: take the middle one.
      const target = columnMonth(same ?? Math.floor((model.firstMonth + model.lastMonth) / 2));
      const day = Math.min(cellFor(model.date).day, daysInMonth(target.year, target.month));
      const next = {
        ...model,
        date: toDateInputValue(new Date(target.year, target.month, day)),
        selectedKey: null,
        digits: "",
      };
      return { model: next, commands: [navigate(calendarHref(next), true)] };
    },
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
        const next = overlay(
          { ...model, tour: 2, titleInput: "Dinner with friends", moveDate: model.date },
          "create",
        );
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
