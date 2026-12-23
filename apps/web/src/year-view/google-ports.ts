// The live year-view ports: Google Calendar for data and writes.
//
// `provide` supplies the app services, which leaves each port an Effect with no
// requirements that the year view can fork and interrupt. The app passes the
// services its browser ports captured; tests pass a layer over a stubbed fetch.
import { Effect, Ref } from "effect";
import type { CalendarSummary } from "@julian/domain";
import { GoogleAuth } from "@julian/google/google-auth";
import { GoogleCalendarApi } from "@julian/google/google-calendar-api";
import type {
  YearViewDataSource,
  YearViewEventApi,
  YearViewLoadResult,
} from "@/year-view/year-view-ports";
import { saveSelectedCalendarIds } from "@/lib/calendar-selection";
import { loadCalendarYear } from "@/lib/effect/calendar-year";
import type { AppServices } from "@/lib/effect/runtime";
import { markSessionHint } from "@/lib/session";

type Provide = <A, E>(effect: Effect.Effect<A, E, AppServices>) => Effect.Effect<A, E>;

const EMPTY_YEAR: YearViewLoadResult = {
  calendars: [],
  selectedCalendarIds: [],
  events: [],
  failures: [],
};

export function makeGoogleDataSource(provide: Provide): YearViewDataSource {
  // Scrolling loads one year after another. They share the calendar list,
  // which is not per year, until a fresh load reads it again.
  const known = Ref.makeUnsafe<ReadonlyArray<CalendarSummary> | null>(null);
  return {
    // No dummy data: until Google Calendar is connected the view is empty and
    // the sidebar just offers the Connect button.
    load: (year, fresh) =>
      provide(
        Effect.gen(function* () {
          const auth = yield* GoogleAuth;
          if (!(yield* auth.isAuthenticated)) return EMPTY_YEAR;
          yield* Effect.sync(markSessionHint);
          const reused = fresh ? null : yield* Ref.get(known);
          const calendars = reused ?? (yield* (yield* GoogleCalendarApi).listCalendars);
          yield* Ref.set(known, calendars);
          return yield* loadCalendarYear(year, calendars);
        }),
      ),
    persistSelection: (available, selected) =>
      provide(saveSelectedCalendarIds(available, selected)),
  };
}

export function makeGoogleEventApi(provide: Provide): YearViewEventApi {
  const withCalendar = <A, E>(
    f: (api: GoogleCalendarApi["Service"]) => Effect.Effect<A, E>,
  ): Effect.Effect<A, E> => provide(Effect.flatMap(GoogleCalendarApi, f));

  return {
    createEvent: (calendar, input) => withCalendar((api) => api.createEvent(calendar, input)),
    updateEvent: (calendarId, eventId, input) =>
      withCalendar((api) => api.updateEvent(calendarId, eventId, input)),
    moveEvent: (calendarId, eventId, dates) =>
      withCalendar((api) => api.moveEvent(calendarId, eventId, dates)),
    deleteEvent: (calendarId, eventId) =>
      withCalendar((api) => api.deleteEvent(calendarId, eventId)),
  };
}
