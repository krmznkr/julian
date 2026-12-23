// Keep usable sources and report each failed calendar or task list.
import { Effect } from "effect";
import { resolveSelectedCalendarIds } from "@/lib/calendar-selection";
import type { AppError, GoogleApiFailure } from "@julian/google/errors";
import {
  startOfNextYear,
  startOfYear,
  toDateInputValue,
  toUtcDateOnly,
  TASKS_CALENDAR_COLOR,
  TASKS_CALENDAR_ID,
  type CalendarEvent,
  type CalendarSummary,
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

type Failure = YearData["failures"][number];

/** What every year shares: the calendars and every open task, whatever its due date. */
export interface CalendarSources {
  readonly calendars: ReadonlyArray<CalendarSummary>;
  readonly tasks: ReadonlyArray<CalendarEvent>;
  readonly failures: ReadonlyArray<Failure>;
}

interface Partial<A> {
  readonly value: A;
  readonly failure: Failure | undefined;
  readonly error?: AppError;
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
          error,
        }),
      ),
    ),
  );

const wasAnswered = (error: AppError) =>
  error._tag === "Google.ApiError" && error.status !== undefined;

const tasksCalendar: CalendarSummary = {
  id: TASKS_CALENDAR_ID,
  summary: "Tasks",
  backgroundColor: TASKS_CALENDAR_COLOR,
  foregroundColor: "#ffffff",
  accessRole: "reader",
};

// The calendar list is critical: without it there is nothing to render, so its
// failure stays in the error channel. Tasks degrade to a reported failure.
export const loadCalendarSources = Effect.gen(function* () {
  const config = yield* AppConfig;
  const calendarApi = yield* GoogleCalendarApi;
  const tasksApi = yield* GoogleTasks;
  const calendars = yield* calendarApi.listCalendars;
  const tasks = yield* optional(
    "tasks",
    { events: [] as ReadonlyArray<CalendarEvent>, failures: [] as YearData["failures"] },
    loadTaskEvents(tasksApi, config.apiConcurrency),
  );
  return {
    calendars,
    tasks: tasks.value.events,
    failures: [...(tasks.failure ? [tasks.failure] : []), ...tasks.value.failures],
  } satisfies CalendarSources;
}).pipe(Effect.withSpan("CalendarYear.loadSources"));

// Loads the events of one calendar year from every calendar in `sources`.
export const loadCalendarYear = Effect.fn("CalendarYear.load")(function* (
  year: number,
  sources: CalendarSources,
) {
  const config = yield* AppConfig;
  const calendarApi = yield* GoogleCalendarApi;
  const { calendars } = sources;
  const startDate = startOfYear(year);
  const endDate = startOfNextYear(year);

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

  // When Google answered for no calendar at all, such as when offline, the year is
  // still unknown and must not pass for an empty one. A refusal is an answer.
  const unanswered = perCalendar[0]?.error;
  if (unanswered && perCalendar.every(({ error }) => error && !wasAnswered(error)))
    return yield* unanswered;

  const first = toDateInputValue(startDate);
  const last = toDateInputValue(endDate);
  const tasks = sources.tasks.filter((event) => event.start >= first && event.start < last);
  const allCalendars = [...calendars, tasksCalendar];
  const failures = [
    ...perCalendar.flatMap((result) => (result.failure ? [result.failure] : [])),
    ...sources.failures,
  ];

  const selectedCalendarIds = yield* resolveSelectedCalendarIds(
    allCalendars.map((calendar) => calendar.id),
  );

  return {
    calendars: allCalendars,
    selectedCalendarIds,
    events: [...perCalendar.flatMap((result) => result.value), ...tasks],
    failures,
  } satisfies YearData;
});

const loadTaskEvents = (
  tasksApi: GoogleTasksShape,
  concurrency: number,
): Effect.Effect<Pick<YearData, "events" | "failures">, GoogleApiFailure> =>
  Effect.gen(function* () {
    const lists = yield* tasksApi.listTaskLists;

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
      });
    return {
      events,
      failures: perList.flatMap((result) => (result.failure === undefined ? [] : [result.failure])),
    };
  });
