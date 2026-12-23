// Keep usable sources and report each failed calendar.
import { Effect } from "effect";
import { resolveSelectedCalendarIds } from "@/lib/calendar-selection";
import type { AppError } from "@julian/google/errors";
import {
  startOfNextYear,
  startOfYear,
  type CalendarEvent,
  type CalendarSummary,
} from "@julian/domain";
import { GoogleCalendarApi } from "@julian/google/google-calendar-api";
import { AppConfig } from "@julian/google/config";

interface YearData {
  readonly calendars: ReadonlyArray<CalendarSummary>;
  readonly selectedCalendarIds: ReadonlyArray<string>;
  readonly events: ReadonlyArray<CalendarEvent>;
  // Sources that could not be loaded. Empty means the year is complete.
  readonly failures: ReadonlyArray<{ readonly source: string; readonly message: string }>;
}

type Failure = YearData["failures"][number];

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

// Loads the events of one calendar year from every given calendar. The caller
// lists the calendars once and shares them between years.
export const loadCalendarYear = Effect.fn("CalendarYear.load")(function* (
  year: number,
  calendars: ReadonlyArray<CalendarSummary>,
) {
  const config = yield* AppConfig;
  const calendarApi = yield* GoogleCalendarApi;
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

  const failures = perCalendar.flatMap((result) => (result.failure ? [result.failure] : []));

  const selectedCalendarIds = yield* resolveSelectedCalendarIds(
    calendars.map((calendar) => calendar.id),
  );

  return {
    calendars,
    selectedCalendarIds,
    events: perCalendar.flatMap((result) => result.value),
    failures,
  } satisfies YearData;
});
