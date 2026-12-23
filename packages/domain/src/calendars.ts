import type { CalendarSummary } from "./types";

const WRITABLE_ROLES = new Set(["owner", "writer"]);

/**
 * Whether we may create or modify events on this calendar.
 *
 * A missing `accessRole` is treated as writable: the field is optional on the
 * Calendar API's response, and locally constructed calendars (the landing-page
 * fixtures) omit it.
 */
export function isWritableCalendar(
  calendar: Pick<CalendarSummary, "accessRole"> | undefined | null,
): boolean {
  if (!calendar) return false;
  return calendar.accessRole == null || WRITABLE_ROLES.has(calendar.accessRole);
}

/** Where a quick-added event should land: the primary calendar, else any writable one. */
export function getDefaultWritableCalendar(
  calendars: ReadonlyArray<CalendarSummary>,
): CalendarSummary | null {
  const primary = calendars.find((calendar) => calendar.primary && isWritableCalendar(calendar));
  if (primary) return primary;
  return calendars.find((calendar) => isWritableCalendar(calendar)) ?? null;
}
