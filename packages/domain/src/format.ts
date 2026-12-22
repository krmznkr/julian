// Display formatting for events: date ranges, time ranges, weekends.
import { getEventBounds, parseEventBoundary, startOfDay } from "./date";
import type { CalendarEvent } from "./types";

// Constructing an Intl.DateTimeFormat does locale negotiation + pattern
// compilation, so these are built once and reused across every event render.
const DATE_RANGE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const TIME_RANGE_FORMAT = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
});

/** Full-span length of the event in calendar days (matches all-day exclusive-end semantics and drag preview). */
export function eventCalendarSpanDays(event: CalendarEvent) {
  return getEventBounds(event)?.spanDays ?? 0;
}

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatDateRange(event: CalendarEvent) {
  const bounds = getEventBounds(event);
  if (!bounds) return "Invalid event dates";
  const { start, lastOccupiedDate: displayEnd } = bounds;
  if (isSameDay(start, displayEnd)) {
    return DATE_RANGE_FORMAT.format(start);
  }
  return `${DATE_RANGE_FORMAT.format(start)} – ${DATE_RANGE_FORMAT.format(displayEnd)}`;
}

/** All-day events, and timed ones that run from local midnight to local midnight. */
export function coversWholeDays(event: CalendarEvent) {
  if (event.allDay) return true;
  const bounds = getEventBounds(event);
  // Compared with the day's start, not 00:00: a DST change can skip midnight.
  return (
    bounds !== null &&
    [bounds.start, bounds.end].every((date) => date.getTime() === startOfDay(date).getTime())
  );
}

export function formatTimeRange(event: CalendarEvent) {
  if (coversWholeDays(event)) {
    return "All day";
  }

  const start = parseEventBoundary(event.start, event.allDay);
  const end = parseEventBoundary(event.end, event.allDay);

  return `${TIME_RANGE_FORMAT.format(start)} – ${TIME_RANGE_FORMAT.format(end)}`;
}

export const DISPLAY_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function isWeekend(year: number, month: number, day: number) {
  const date = new Date(year, month, day);
  const dayOfWeek = date.getDay();
  return dayOfWeek === 0 || dayOfWeek === 6;
}
