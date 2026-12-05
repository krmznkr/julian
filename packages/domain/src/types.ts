export type CalendarSummary = {
  readonly id: string;
  readonly summary: string;
  readonly primary?: boolean | undefined;
  readonly backgroundColor?: string | null | undefined;
  readonly foregroundColor?: string | null | undefined;
  readonly accessRole?: string | null | undefined;
};

export type CalendarEvent = {
  readonly id: string;
  readonly title: string;
  readonly description?: string | null | undefined;
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
  readonly isTimed: boolean;
  readonly calendarId: string;
  readonly calendarColor?: string | null | undefined;
  readonly calendarSummary?: string | null | undefined;
  readonly htmlLink?: string | null | undefined;
  readonly recurringEventId?: string | null | undefined;
};

export type EventSegment = {
  /** Classification of the whole event, including clipped month/year tails. */
  readonly isMultiDay?: boolean | undefined;
  readonly id: string;
  readonly title: string;
  readonly startDay: number;
  readonly endDay: number;
  readonly lane: number;
  readonly calendarColor?: string | null | undefined;
  readonly calendarId: string;
  readonly allDay: boolean;
  readonly isTimed: boolean;
  readonly isFirstSegment?: boolean | undefined;
  readonly isLastSegment?: boolean | undefined;
};

export type MonthSegments = {
  readonly month: number;
  readonly lanes: number;
  readonly segments: readonly EventSegment[];
};
