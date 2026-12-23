// What each month of the timeline shows, kept between renders. Scrolling renders
// the grid many times a second over events from many years, so a month is laid
// out again only when an event in its year changed. A month that did not change
// stays the same object, which lets `h.lazy` skip its rows altogether.
import {
  FIRST_CALENDAR_YEAR,
  LAST_CALENDAR_YEAR,
  buildEventKey,
  buildMonthSegments,
  columnMonth,
  columnOf,
  eventYears,
  type MonthSegments,
} from "@julian/domain";
import type { Event, Model } from "./model";

/** A month in the grid and the events its segments belong to. */
export type GridMonth = MonthSegments & {
  readonly year: number;
  readonly column: number;
  readonly events: ReadonlyMap<string, Event>;
};
type YearEvents = {
  readonly events: readonly Event[];
  /** Laid out on first use, since most loaded years are off screen. */
  readonly months: () => ReadonlyMap<number, GridMonth>;
};
type Timeline = ReadonlyMap<number, YearEvents>;

const once = <A>(compute: () => A) => {
  const cache = new Map<"value", A>();
  return () => {
    if (!cache.has("value")) cache.set("value", compute());
    return cache.get("value") as A;
  };
};

const layOut = (year: number, events: readonly Event[]) => {
  const byKey = new Map(events.map((event) => [buildEventKey(event.id, event.calendarId), event]));
  const first = columnOf(year, 0);
  return new Map(
    buildMonthSegments(events, year).map((month) => [
      first + month.month,
      { ...month, year, column: first + month.month, events: byKey },
    ]),
  );
};

// Events are immutable, so the years one spans never change.
const spans = new WeakMap<Event, readonly number[]>();
const yearsOf = (event: Event): readonly number[] => {
  const known = spans.get(event);
  if (known) return known;
  const years = eventYears(event);
  const first = Math.max(FIRST_CALENDAR_YEAR, years?.first ?? 0);
  const last = Math.min(LAST_CALENDAR_YEAR, years?.last ?? 0);
  const span = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
  spans.set(event, span);
  return span;
};

const sameEvents = (a: readonly Event[], b: readonly Event[]) =>
  a.length === b.length && a.every((event, index) => event === b[index]);

const build = (
  { events, selectedCalendarIds, query }: Source,
  previous: Timeline | undefined,
): Timeline => {
  const selected = new Set(selectedCalendarIds);
  const needle = query.trim().toLowerCase();
  const byYear = new Map<number, Event[]>();
  events
    .filter(
      (event) =>
        selected.has(event.calendarId) &&
        (!needle ||
          `${event.title} ${event.description ?? ""} ${event.calendarSummary ?? ""}`
            .toLowerCase()
            .includes(needle)),
    )
    .forEach((event) =>
      yearsOf(event).forEach((year) => {
        const inYear = byYear.get(year);
        if (inYear) inYear.push(event);
        else byYear.set(year, [event]);
      }),
    );
  return new Map(
    [...byYear].map(([year, inYear]) => {
      const before = previous?.get(year);
      return [
        year,
        before && sameEvents(before.events, inYear)
          ? before
          : { events: inYear, months: once(() => layOut(year, inYear)) },
      ];
    }),
  );
};

type Source = Pick<Model, "events" | "selectedCalendarIds" | "query">;
const latest = new Map<"timeline", { readonly source: Source; readonly timeline: Timeline }>();
const timelineOf = (source: Source): Timeline => {
  const last = latest.get("timeline");
  if (
    last?.source.events === source.events &&
    last.source.selectedCalendarIds === source.selectedCalendarIds &&
    last.source.query === source.query
  )
    return last.timeline;
  const timeline = build(source, last?.timeline);
  latest.set("timeline", { source, timeline });
  return timeline;
};

const emptyMonths = new Map<number, GridMonth>();
const emptyMonth = (column: number): GridMonth => {
  const known = emptyMonths.get(column);
  if (known) return known;
  const month = { ...columnMonth(column), column, lanes: 0, segments: [], events: new Map() };
  emptyMonths.set(column, month);
  return month;
};

/** The visible events of a calendar year, in load order. */
export const eventsInYear = (source: Source, year: number): readonly Event[] =>
  timelineOf(source).get(year)?.events ?? [];

/** The visible events of every loaded year, each once. */
export const visibleEvents = (source: Source): readonly Event[] => [
  ...new Set([...timelineOf(source).values()].flatMap((year) => year.events)),
];

/** The month a column shows. The same object as before unless its year changed. */
export const monthAt = (source: Source, column: number): GridMonth =>
  timelineOf(source).get(columnMonth(column).year)?.months().get(column) ?? emptyMonth(column);
