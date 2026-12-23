import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import {
  buildEventKey,
  columnMonth,
  columnOf,
  isWritableCalendar,
  parseDateInput,
  parseEventBoundary,
  toDateInputValue,
} from "@julian/domain";
import { eventsInYear, monthAt, visibleEvents } from "./timeline";

// Google adapters may include an explicit undefined for optional wire fields.
const optionalText = Schema.optional(Schema.NullOr(Schema.String));
export const Event = Schema.Struct({
  id: Schema.String,
  calendarId: Schema.String,
  title: Schema.String,
  start: Schema.String,
  end: Schema.String,
  allDay: Schema.Boolean,
  isTimed: Schema.Boolean,
  calendarColor: optionalText,
  calendarSummary: optionalText,
  description: optionalText,
  htmlLink: optionalText,
  recurringEventId: optionalText,
});
export type Event = typeof Event.Type;
export const Calendar = Schema.Struct({
  id: Schema.String,
  summary: Schema.String,
  backgroundColor: optionalText,
  foregroundColor: optionalText,
  accessRole: optionalText,
  primary: Schema.optional(Schema.Boolean),
});
const Failure = Schema.Struct({ source: Schema.String, message: Schema.String });
const Page = Schema.Literals([
  "loading",
  "calendar",
  "demo",
  "signed-out",
  "callback",
  "not-found",
]);
const Dialog = Schema.Literals([
  "none",
  "create",
  "edit",
  "move",
  "delete",
  "help",
  "commands",
  "settings",
  "calendars",
  "go-to-date",
]);
export type Dialog = typeof Dialog.Type;
export const Model = Schema.Struct({
  page: Page,
  href: Schema.String,
  // The year in view. Scrolling changes it; `date` is the active day.
  year: Schema.Finite,
  date: Schema.String,
  today: Schema.String,
  // Where a selection of several days began; it runs to `date`. Null with one day active.
  rangeStart: Schema.NullOr(Schema.String),
  details: Schema.Boolean,
  selectedKey: Schema.NullOr(Schema.String),
  calendars: Schema.Array(Calendar),
  events: Schema.Array(Event),
  failures: Schema.Array(Failure),
  selectedCalendarIds: Schema.Array(Schema.String),
  // Years whose events are in `events`, the one on its way, those that failed until
  // the next refresh, and those a refresh has yet to replace.
  loadedYears: Schema.Array(Schema.Finite),
  loadingYear: Schema.NullOr(Schema.Finite),
  failedYears: Schema.Array(Schema.Finite),
  staleYears: Schema.Array(Schema.Finite),
  hydrated: Schema.Boolean,
  loadId: Schema.Finite,
  error: Schema.NullOr(Schema.String),
  status: Schema.String,
  dialog: Dialog,
  dialogError: Schema.NullOr(Schema.String),
  busy: Schema.Boolean,
  titleInput: Schema.String,
  // The date field of the open dialog: a start date, a date to go to, or a last day.
  moveDate: Schema.String,
  yearInput: Schema.String,
  query: Schema.String,
  commandQuery: Schema.String,
  // The highlighted command, which Enter runs.
  commandIndex: Schema.Finite,
  connecting: Schema.Boolean,
  width: Schema.Finite,
  // The columns on screen; see `columnOf` in packages/domain.
  firstMonth: Schema.Finite,
  lastMonth: Schema.Finite,
  printing: Schema.Boolean,
  theme: Schema.Literals(["system", "light", "dark"]),
  fontSize: Schema.String,
  density: Schema.String,
  platform: Schema.String,
  nextMoveId: Schema.Finite,
  pending: Schema.Array(
    Schema.Struct({
      id: Schema.Finite,
      before: Event,
      start: Schema.String,
      end: Schema.String,
    }),
  ),
  failNextMove: Schema.Boolean,
  digits: Schema.String,
  digitKind: Schema.String,
  digitId: Schema.Finite,
  tour: Schema.Finite,
  tourRunning: Schema.Boolean,
});
export type Model = typeof Model.Type;

const Action = Schema.Literals([
  "today",
  "previous-year",
  "next-year",
  "refresh",
  "calendars",
  "go-to-date",
  "close-dialog",
  "create",
  "edit",
  "move",
  "delete",
  "submit",
  "help",
  "commands",
  "settings",
  "theme",
  "connect",
  "logout",
  "clear-search",
  "reset-demo",
  "tour",
  "fail-next",
  "open-event",
  "open-day",
  "dismiss-error",
]);
export const Message = UiSchema.TaggedEnum({
  Booted: {
    href: Schema.String,
    today: Schema.String,
    connected: Schema.Boolean,
    width: Schema.Finite,
    theme: Schema.Literals(["system", "light", "dark"]),
    fontSize: Schema.String,
    density: Schema.String,
    platform: Schema.String,
  },
  ChangedUrl: { href: Schema.String },
  // `internal` links stay in the app; others leave the page.
  ClickedLink: { href: Schema.String, internal: Schema.Boolean },
  SucceededLoad: {
    id: Schema.Finite,
    year: Schema.Finite,
    calendars: Schema.Array(Calendar),
    events: Schema.Array(Event),
    selectedCalendarIds: Schema.Array(Schema.String),
    failures: Schema.Array(Failure),
  },
  FailedLoad: { id: Schema.Finite, year: Schema.Finite, error: Schema.String },
  ClickedAction: { action: Action },
  ChangedField: {
    field: Schema.Literals(["query", "commandQuery", "titleInput", "yearInput", "moveDate"]),
    value: Schema.String,
  },
  SubmittedYear: {},
  ClickedDate: { date: Schema.String },
  // Shift+click: select every day from the active one to this one.
  SelectedThrough: { date: Schema.String },
  ClickedEvent: { key: Schema.String },
  SelectedEvent: { key: Schema.String },
  ClickedCalendar: { id: Schema.String },
  SelectedMonth: { month: Schema.Finite },
  SubmittedCommand: {},
  MovedCommand: { step: Schema.Finite },
  ChangedSetting: { field: Schema.Literals(["fontSize", "density"]), value: Schema.String },
  PressedKey: {
    key: Schema.String,
    code: Schema.String,
    shift: Schema.Boolean,
    alt: Schema.Boolean,
    mod: Schema.Boolean,
    area: Schema.String,
  },
  ElapsedDigits: { id: Schema.Finite },
  SucceededMutation: {
    operation: Schema.String,
    event: Schema.NullOr(Event),
    key: Schema.NullOr(Schema.String),
    title: Schema.String,
  },
  FailedMutation: { error: Schema.String },
  SucceededMove: { id: Schema.Finite },
  FailedMove: { id: Schema.Finite, error: Schema.String },
  DroppedEvent: { key: Schema.String, date: Schema.String },
  ChangedViewport: { width: Schema.Finite },
  ScrolledGrid: { first: Schema.Finite, last: Schema.Finite },
  SettledScroll: {},
  ChangedPrint: { printing: Schema.Boolean },
  ChangedSystemTheme: { dark: Schema.Boolean },
  SucceededAuth: {},
  FailedAuth: { error: Schema.String },
  LoggedOut: {},
  AdvancedTour: { step: Schema.Finite },
});
export type Message = typeof Message.Type;

export const eventKey = (event: Event) => buildEventKey(event.id, event.calendarId);
export const selectedEvent = (model: Model) =>
  model.events.find((event) => eventKey(event) === model.selectedKey);
export const canModify = (model: Pick<Model, "calendars">, event: Event) =>
  isWritableCalendar(model.calendars.find((calendar) => calendar.id === event.calendarId));
export const isPending = (model: Model, event: Event) =>
  model.pending.some((move) => eventKey(move.before) === eventKey(event));
/** Wide screens lay months out as rows of days. Phones and print keep a column per month. */
export const usesRows = (model: Pick<Model, "width" | "printing">) =>
  model.width >= 1024 && !model.printing;
/** The column a `YYYY-MM-DD` date is in. */
export const dateColumn = (date: string) =>
  columnOf(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1);
/** The calendar years on screen, the one in view first. */
export const yearsOnScreen = (model: Pick<Model, "year" | "firstMonth" | "lastMonth">) => [
  ...new Set([model.year, columnMonth(model.firstMonth).year, columnMonth(model.lastMonth).year]),
];
/** Whether a year on screen is still loading, rather than one loading ahead of scrolling. */
export const isLoading = (model: Model) =>
  model.loadingYear !== null &&
  yearsOnScreen(model).some(
    (year) => !model.loadedYears.includes(year) && !model.failedYears.includes(year),
  );
export const visibleYearEventCount = (model: Model) => eventsInYear(model, model.year).length;
/** The selected days in order: the active day alone, or every day of a selection. */
export const selectedDays = ({ date, rangeStart }: Pick<Model, "date" | "rangeStart">) => {
  const start = rangeStart ?? date;
  return start < date ? { first: start, last: date } : { first: date, last: start };
};
export const eventsForDate = (model: Model): readonly Event[] => {
  const day = parseDateInput(model.date).getDate();
  const month = monthAt(model, dateColumn(model.date));
  const keys = new Set(
    month.segments
      .filter((segment) => segment.startDay <= day && segment.endDay >= day)
      .map((segment) => segment.id),
  );
  return [...month.events.values()].filter((event) => keys.has(eventKey(event)));
};
/** The day an event starts on, in the display time zone. */
export const startDay = (event: Event) =>
  toDateInputValue(parseEventBoundary(event.start, event.allDay));
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Every visible event with the day it starts on, in order: all-day events first on a day. */
export const eventsInOrder = (model: Model) =>
  visibleEvents(model)
    .map((event) => ({ event, day: startDay(event) }))
    .sort(
      (a, b) =>
        compareText(a.day, b.day) ||
        Number(b.event.allDay) - Number(a.event.allDay) ||
        compareText(a.event.start, b.event.start) ||
        compareText(eventKey(a.event), eventKey(b.event)),
    );
export const initialModel = (href = ""): Model => ({
  page: "loading",
  href,
  year: 2026,
  date: "2026-01-01",
  today: "2026-01-01",
  rangeStart: null,
  details: false,
  selectedKey: null,
  calendars: [],
  events: [],
  failures: [],
  selectedCalendarIds: [],
  loadedYears: [],
  loadingYear: null,
  failedYears: [],
  staleYears: [],
  hydrated: false,
  loadId: 0,
  error: null,
  status: "Loading calendar...",
  dialog: "none",
  dialogError: null,
  busy: false,
  titleInput: "",
  moveDate: "",
  yearInput: "2026",
  query: "",
  commandQuery: "",
  commandIndex: 0,
  connecting: false,
  width: 1024,
  firstMonth: columnOf(2026, 0),
  lastMonth: columnOf(2026, 11),
  printing: false,
  theme: "system",
  fontSize: "medium",
  density: "comfortable",
  platform: "",
  nextMoveId: 0,
  pending: [],
  failNextMove: false,
  digits: "",
  digitKind: "",
  digitId: 0,
  tour: 0,
  tourRunning: false,
});
