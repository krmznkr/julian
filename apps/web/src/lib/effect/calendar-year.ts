// Keep usable sources and report each failed calendar or task list.
import { Effect } from "effect";
import { resolveSelectedCalendarIds } from "@/lib/calendar-selection";
import type { AppError, GoogleApiFailure } from "@julian/google/errors";
import {
  INITIAL_YEAR_VIEW_COLUMNS,
  startOfColumn,
  toDateInputValue,
  toUtcDateOnly,
  TASKS_CALENDAR_COLOR,
  TASKS_CALENDAR_ID,
  type CalendarEvent,
  type CalendarSummary,
  type ColumnSpan,
} from "@julian/domain";
import { GoogleCalendarApi } from "@julian/google/google-calendar-api";
import { GoogleTasks, type GoogleTasksShape } from "@julian/google/google-tasks";
import { AppConfig } from "@julian/google/config";

interface YearData {
  readonly calendars: ReadonlyArray<CalendarSummary>;
  readonly selectedCalendarIds: ReadonlyArray<string>;
  readonly events: ReadonlyArray<CalendarEvent>;
  // Sources that could not be loaded. Empty means the year is complete.
  readonly failures: ReadonlyArray<{ readonly source: string; readonly message: string }>;
}

interface Partial<A> {
  readonly value: A;
  readonly failure: { readonly source: string; readonly message: string } | undefined;
}

// Recover a non-critical source to a fallback value while keeping evidence of
// what went wrong, instead of discarding the error.
const optional = <A, E extends AppError, R>(
  source: string,
  fallback: A,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<Partial<A>, never, R> =>
  effect.pipe(
    Effect.map((value): Partial<A> => ({ value, failure: undefined })),
    Effect.catch((error: E) =>
      Effect.logWarning(`Failed to load ${source}`).pipe(
        Effect.annotateLogs({ source, error: error.message }),
        Effect.as<Partial<A>>({
          value: fallback,
          failure: { source, message: error.message },
        }),
      ),
    ),
  );

const tasksCalendar: CalendarSummary = {
  id: TASKS_CALENDAR_ID,
  summary: "Tasks",
  backgroundColor: TASKS_CALENDAR_COLOR,
  foregroundColor: "#ffffff",
  accessRole: "reader",
};

const INITIAL_COLUMNS: ColumnSpan = { from: 0, to: INITIAL_YEAR_VIEW_COLUMNS };

// Loads `columns` of the year view: by default the year and the next year's
// first months, which the grid shows after December. Scrolling on loads later spans.
export const loadCalendarYear = Effect.fn("CalendarYear.load")(function* (
  year: number,
  columns: ColumnSpan = INITIAL_COLUMNS,
) {
  const config = yield* AppConfig;
  const calendarApi = yield* GoogleCalendarApi;
  const tasksApi = yield* GoogleTasks;

  // The calendar list is critical: without it there is nothing to render, so
  // this failure stays in the error channel.
  const calendars = yield* calendarApi.listCalendars;

  const startDate = startOfColumn(year, columns.from);
  const endDate = startOfColumn(year, columns.to);

  const perCalendar = yield* Effect.forEach(
    calendars,
    (calendar) =>
      optional(
        `calendar:${calendar.id}`,
        [] as ReadonlyArray<CalendarEvent>,
        calendarApi.listEvents(calendar.id, startDate, endDate).pipe(
          Effect.map((events) =>
            events.map((event): CalendarEvent => ({
              ...event,
              description: event.description ?? null,
              htmlLink: event.htmlLink ?? null,
              calendarId: calendar.id,
              calendarColor: calendar.backgroundColor ?? null,
              calendarSummary: calendar.summary,
            })),
          ),
        ),
      ),
    { concurrency: config.apiConcurrency },
  );

  const taskEvents = yield* optional(
    "tasks",
    { events: [] as ReadonlyArray<CalendarEvent>, failures: [] as YearData["failures"] },
    loadTaskEvents(tasksApi, startDate, endDate, config.apiConcurrency),
  );

  const allCalendars = [...calendars, tasksCalendar];
  const failures = [...perCalendar, taskEvents]
    .flatMap((result) => (result.failure === undefined ? [] : [result.failure]))
    .concat(taskEvents.value.failures);

  const selectedCalendarIds = yield* resolveSelectedCalendarIds(
    allCalendars.map((calendar) => calendar.id),
  );

  return {
    calendars: allCalendars,
    selectedCalendarIds,
    events: [...perCalendar.flatMap((result) => result.value), ...taskEvents.value.events],
    failures,
  } satisfies YearData;
});

const loadTaskEvents = (
  tasksApi: GoogleTasksShape,
  startDate: Date,
  endDate: Date,
  concurrency: number,
): Effect.Effect<Pick<YearData, "events" | "failures">, GoogleApiFailure> =>
  Effect.gen(function* () {
    const lists = yield* tasksApi.listTaskLists;
    const first = toDateInputValue(startDate);
    const last = toDateInputValue(endDate);

    const perList = yield* Effect.forEach(
      lists,
      (list) => optional(`task-list:${list.id}`, [], tasksApi.listTasks(list.id)),
      { concurrency },
    );

    const events = perList
      .flatMap((result) => result.value)
      .flatMap((task): ReadonlyArray<CalendarEvent> => {
        if (task.due === undefined || task.status === "completed") return [];

        const due = new Date(task.due);
        if (Number.isNaN(due.getTime())) return [];
        const start = toUtcDateOnly(due);
        const end = toUtcDateOnly(
          new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate() + 1)),
        );

        return [
          {
            id: `task:${task.id}`,
            title: task.title === undefined || task.title === "" ? "(No title)" : task.title,
            description: task.notes ?? null,
            start,
            end,
            allDay: true,
            isTimed: false,
            calendarId: TASKS_CALENDAR_ID,
            calendarColor: TASKS_CALENDAR_COLOR,
            calendarSummary: "Tasks",
            htmlLink: null,
          },
        ];
      })
      .filter((event) => event.start >= first && event.start < last);
    return {
      events,
      failures: perList.flatMap((result) => (result.failure === undefined ? [] : [result.failure])),
    };
  });
