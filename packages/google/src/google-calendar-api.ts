// Google Calendar API as an Effect service.
//
// Pure calendar/event I/O: no OAuth mechanics (that is `google-auth`), no
// aggregation across sources (that is `calendar-year`). Every method is an
// `Effect.fn` so failures carry an operation label and each call produces a
// span.
import { Context, Effect, Layer, Option, Stream } from "effect";
import { HttpClientRequest } from "effect/http";
import { GoogleApiError, type GoogleApiFailure } from "./errors";
import * as S from "./schemas";
import {
  getEventBounds,
  toUtcDateOnly,
  type CalendarEvent,
  type CalendarSummary,
} from "@julian/domain";
import { GoogleHttp } from "./google-http";

const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3";

// A calendar event normalized away from Google's wire shape.
export interface NormalizedEvent {
  readonly id: string;
  readonly title: string;
  readonly description: string | undefined;
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
  readonly isTimed: boolean;
  readonly htmlLink: string | undefined;
  readonly recurringEventId: string | undefined;
}

export interface GoogleCalendarApiShape {
  readonly listCalendars: Effect.Effect<ReadonlyArray<S.GoogleCalendarListItem>, GoogleApiFailure>;
  readonly listEvents: (
    calendarId: string,
    startDate: Date,
    endDate: Date,
  ) => Effect.Effect<ReadonlyArray<NormalizedEvent>, GoogleApiFailure>;
  /** Creates an all-day event from `date` to `lastDate`, both included; one day without it. */
  readonly createEvent: (
    calendar: Pick<CalendarSummary, "id" | "summary" | "backgroundColor">,
    input: { readonly title: string; readonly date: string; readonly lastDate?: string },
  ) => Effect.Effect<CalendarEvent, GoogleApiFailure>;
  readonly updateEvent: (
    calendarId: string,
    eventId: string,
    input: { readonly title: string },
  ) => Effect.Effect<void, GoogleApiFailure>;
  /** Reschedules an all-day event; `start`/`end` are dates, `end` exclusive. */
  readonly moveEvent: (
    calendarId: string,
    eventId: string,
    dates: { readonly start: string; readonly end: string },
  ) => Effect.Effect<void, GoogleApiFailure>;
  readonly deleteEvent: (
    calendarId: string,
    eventId: string,
  ) => Effect.Effect<void, GoogleApiFailure>;
}

export class GoogleCalendarApi extends Context.Service<GoogleCalendarApi, GoogleCalendarApiShape>()(
  "@julian/GoogleCalendar",
) {}

// The app puts htmlLink in an href and opens it in a new tab, so keep only
// https links; anything else (a `javascript:` URL, say) is dropped.
const httpsLink = (value: string | undefined): string | undefined =>
  value !== undefined && URL.parse(value)?.protocol === "https:" ? value : undefined;

const normalize = (event: S.GoogleCalendarEvent): NormalizedEvent | null => {
  if (event.status === "cancelled") return null;
  const allDay = event.start?.date !== undefined;
  const start = allDay ? event.start?.date : event.start?.dateTime;
  const end = allDay ? event.end?.date : event.end?.dateTime;
  if (!start || !end || !getEventBounds({ start, end, allDay })) return null;
  return {
    id: event.id,
    title: event.summary === undefined || event.summary === "" ? "(No title)" : event.summary,
    description: event.description,
    htmlLink: httpsLink(event.htmlLink),
    recurringEventId: event.recurringEventId,
    start,
    end,
    allDay,
    isTimed: !allDay,
  };
};

// Parses a strict `YYYY-MM-DD` calendar date.
const parseIsoDate = (
  value: string,
): { readonly year: number; readonly month: number; readonly day: number } | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return undefined;

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || toUtcDateOnly(date) !== value) return undefined;
  return { year, month, day };
};

const dayAfter = (date: string): string =>
  toUtcDateOnly(new Date(new Date(`${date}T00:00:00Z`).getTime() + 86_400_000));

export const googleCalendarApiLayer: Layer.Layer<GoogleCalendarApi, never, GoogleHttp> =
  Layer.effect(
    GoogleCalendarApi,
    Effect.gen(function* () {
      const http = yield* GoogleHttp;

      const listCalendars = http
        .paginate(
          S.GoogleCalendarList,
          (pageToken) => {
            const params = new URLSearchParams({ maxResults: "250" });
            if (Option.isSome(pageToken)) params.set("pageToken", pageToken.value);
            return `${CALENDAR_BASE}/users/me/calendarList?${params}`;
          },
          (page) => page.nextPageToken,
          "GoogleCalendar.listCalendars",
          "Failed to fetch calendars",
        )
        .pipe(
          Stream.map((page) => page.items ?? []),
          Stream.flattenIterable,
          Stream.runCollect,
        );

      const listEvents: GoogleCalendarApiShape["listEvents"] = Effect.fn(
        "GoogleCalendar.listEvents",
      )(function* (calendarId: string, startDate: Date, endDate: Date) {
        const baseParams = {
          timeMin: startDate.toISOString(),
          timeMax: endDate.toISOString(),
          singleEvents: "true",
          orderBy: "startTime",
          maxResults: "2500",
        };

        // Pagination is a stream rather than hand-rolled recursion: it is lazy,
        // interruptible, and cannot overflow the stack on a busy calendar.
        const pages = http.paginate(
          S.GoogleCalendarEventsPage,
          (pageToken) => {
            const params = new URLSearchParams(baseParams);
            if (Option.isSome(pageToken)) params.set("pageToken", pageToken.value);
            return `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params}`;
          },
          (page) => page.nextPageToken,
          "GoogleCalendar.listEvents",
          `Failed to fetch events from calendar ${calendarId}`,
        );

        const events = yield* pages.pipe(
          Stream.map((page) => page.items ?? []),
          Stream.flattenIterable,
          Stream.runCollect,
        );

        return events.map(normalize).filter((event) => event !== null);
      });

      const createEvent: GoogleCalendarApiShape["createEvent"] = Effect.fn(
        "GoogleCalendar.createEvent",
      )(function* (
        calendar: Pick<CalendarSummary, "id" | "summary" | "backgroundColor">,
        input: { readonly title: string; readonly date: string; readonly lastDate?: string },
      ) {
        // Reject a malformed date locally. Without this, `Number` yields NaN,
        // the end date becomes "NaN-NaN-NaN", and the user sees a generic
        // Google 400 instead of a clear local failure.
        const lastDate = input.lastDate ?? input.date;
        const invalid = [input.date, lastDate].find((date) => parseIsoDate(date) === undefined);
        if (invalid !== undefined || lastDate < input.date) {
          return yield* new GoogleApiError({
            operation: "GoogleCalendar.createEvent",
            message: `Invalid event date: ${invalid ?? lastDate}`,
            status: undefined,
            cause: undefined,
          });
        }
        const endDate = dayAfter(lastDate);

        const request = HttpClientRequest.post(
          `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendar.id)}/events`,
        ).pipe(
          HttpClientRequest.bodyJsonUnsafe({
            summary: input.title,
            start: { date: input.date },
            end: { date: endDate },
          }),
        );

        const event = yield* http.json(
          S.CreatedEvent,
          request,
          "GoogleCalendar.createEvent",
          "Failed to create event",
        );

        return {
          id: event.id,
          title: event.summary === undefined || event.summary === "" ? input.title : event.summary,
          description: event.description ?? null,
          start: event.start?.dateTime ?? event.start?.date ?? input.date,
          end: event.end?.dateTime ?? event.end?.date ?? endDate,
          allDay: true,
          isTimed: false,
          calendarId: calendar.id,
          calendarColor: calendar.backgroundColor ?? null,
          calendarSummary: calendar.summary,
          htmlLink: httpsLink(event.htmlLink) ?? null,
        } satisfies CalendarEvent;
      });

      const updateEvent: GoogleCalendarApiShape["updateEvent"] = Effect.fn(
        "GoogleCalendar.updateEvent",
      )(function* (calendarId: string, eventId: string, input: { readonly title: string }) {
        const request = HttpClientRequest.patch(
          `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        ).pipe(HttpClientRequest.bodyJsonUnsafe({ summary: input.title }));

        yield* http.send(request, "GoogleCalendar.updateEvent", "Failed to update event");
      });

      const moveEvent: GoogleCalendarApiShape["moveEvent"] = Effect.fn("GoogleCalendar.moveEvent")(
        function* (
          calendarId: string,
          eventId: string,
          dates: { readonly start: string; readonly end: string },
        ) {
          const request = HttpClientRequest.patch(
            `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
          ).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              start: { date: dates.start },
              end: { date: dates.end },
            }),
          );

          yield* http.send(request, "GoogleCalendar.moveEvent", "Failed to move event");
        },
      );

      const deleteEvent: GoogleCalendarApiShape["deleteEvent"] = Effect.fn(
        "GoogleCalendar.deleteEvent",
      )(function* (calendarId: string, eventId: string) {
        const request = HttpClientRequest.delete(
          `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
        );

        // 410 Gone means the event was already deleted, which satisfies the
        // caller's intent just as well as a 204.
        yield* http.send(request, "GoogleCalendar.deleteEvent", "Failed to delete event", [410]);
      });

      return GoogleCalendarApi.of({
        listCalendars,
        listEvents,
        createEvent,
        updateEvent,
        moveEvent,
        deleteEvent,
      });
    }),
  );
