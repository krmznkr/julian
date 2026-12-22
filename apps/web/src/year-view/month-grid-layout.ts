// Where a month's chips sit. An event uses the column's full width from the day
// it starts, and anything that starts later lies on top of it, indented so the
// longer event's edge stays visible. Only events that start on the same day
// share the width. Every title is on its event's first row, so no chip ever
// covers another's title, and an overlap costs width only where it happens.

import type { EventSegment } from "@julian/domain";

export type ChipPlacement = {
  readonly segment: EventSegment;
  /** Earlier events still running on this one's first day. */
  readonly depth: number;
  /** Position among the events that start on the same day, longest first. */
  readonly index: number;
  readonly count: number;
  /** Rows from the first day until a later event covers this one, or it ends. */
  readonly freeRows: number;
};

/** Placements in paint order: a later one draws over an earlier one. */
export function chipPlacements(
  segments: ReadonlyArray<EventSegment>,
): ReadonlyArray<ChipPlacement> {
  const visible = segments
    .filter((segment) => segment.allDay || segment.isMultiDay)
    .sort((a, b) => a.startDay - b.startDay || b.endDay - a.endDay || a.id.localeCompare(b.id));
  return visible.map((segment) => {
    const siblings = visible.filter((other) => other.startDay === segment.startDay);
    const nextStart = visible.find(
      (other) => other.startDay > segment.startDay && other.startDay <= segment.endDay,
    )?.startDay;
    return {
      segment,
      depth: visible.filter(
        (other) => other.startDay < segment.startDay && other.endDay >= segment.startDay,
      ).length,
      index: siblings.indexOf(segment),
      count: siblings.length,
      freeRows: (nextStart ?? segment.endDay + 1) - segment.startDay,
    };
  });
}
