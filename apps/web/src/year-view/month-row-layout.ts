// Where a month's events sit when the month is a row of days. Every day has the
// same few lines. An event takes a line for its own days, and its title may run
// on over the free days after it, so a one-day event still has a readable name.
// When every line is taken, a short event lies on top of a longer one, so a
// trip never hides what happens during it.

import type { EventSegment } from "@julian/domain";

/** Weekend-aligned columns: up to six days before the 1st, then 31 days. */
export const ROW_COLUMNS = 37;
export const ROW_LINES = 3;

export type RowPlacement = {
  readonly segment: EventSegment;
  /** Zero-based line under the date. */
  readonly line: number;
  /** Last day the chip covers: its own last day, or later where the title runs on. */
  readonly reach: number;
  /** Last day the title may cover: it stops where another event lies on top. */
  readonly titleReach: number;
};

type RowLayout = {
  readonly placements: ReadonlyArray<RowPlacement>;
  /** Events that found no free line, counted for each of their days. */
  readonly hidden: ReadonlyMap<number, number>;
};

/** Empty columns before the 1st, with Monday first. */
export const rowOffset = (year: number, month: number) =>
  (new Date(year, month, 1).getDay() + 6) % 7;

/** The day a pointer `x` pixels into a `width` pixel row of days is on, if any. */
export const dayAtRowPosition = (
  x: number,
  width: number,
  offset: number,
  daysInMonth: number,
): number | null => {
  const day = Math.floor((x / width) * ROW_COLUMNS) - offset + 1;
  return day >= 1 && day <= daysInMonth ? day : null;
};

/**
 * `titleDays` estimates how many days a title needs. `lastDay` is the last
 * column a title may run into, counted as a day: past the month's end when the
 * row has empty columns there.
 */
export function rowLayout(
  segments: ReadonlyArray<EventSegment>,
  lastDay: number,
  titleDays: (title: string) => number,
): RowLayout {
  const visible = segments
    .filter((segment) => segment.allDay || segment.isMultiDay)
    .sort((a, b) => a.startDay - b.startDay || b.endDay - a.endDay || a.id.localeCompare(b.id));
  const lines = Array.from({ length: ROW_LINES }, (_, line) => line);
  const titleEnd = ({ startDay, title }: EventSegment) => startDay + titleDays(title) - 1;
  const placed = visible.reduce<ReadonlyArray<RowPlacement>>((earlier, segment) => {
    const { startDay, endDay } = segment;
    const onLine = (line: number) => earlier.filter((item) => item.line === line);
    const running = (line: number) =>
      onLine(line).filter((item) => item.segment.endDay >= startDay);
    // Best is a line where no title is cut short, then any line without an event.
    const free = lines.filter((line) => running(line).length === 0);
    const clear = free.find((line) => onLine(line).every((item) => item.reach < startDay));
    // With none left, lie on top of one longer event that started earlier,
    // clear of its title where possible.
    const covering = lines.filter((line) => {
      const [under, ...others] = running(line);
      return (
        under !== undefined &&
        others.length === 0 &&
        under.segment.startDay < startDay &&
        under.segment.endDay >= endDay
      );
    });
    const pastTitle = covering.find((line) =>
      running(line).every((item) => titleEnd(item.segment) < startDay),
    );
    const line = clear ?? free[0] ?? pastTitle ?? covering[0];
    const reach = Math.max(endDay, Math.min(lastDay, titleEnd(segment)));
    return line === undefined
      ? earlier
      : earlier.concat({ segment, line, reach, titleReach: reach });
  }, []);
  const placements = placed.map((item, index) => {
    const next = placed.slice(index + 1).find((other) => other.line === item.line);
    if (!next) return item;
    const titleReach = Math.min(item.reach, next.segment.startDay - 1);
    return { ...item, titleReach, reach: Math.max(item.segment.endDay, titleReach) };
  });
  const shown = new Set(placed.map(({ segment }) => segment));
  const hiddenDays = visible
    .filter((segment) => !shown.has(segment))
    .flatMap(({ startDay, endDay }) =>
      Array.from({ length: endDay - startDay + 1 }, (_, index) => startDay + index),
    );
  return {
    placements,
    hidden: new Map(
      [...new Set(hiddenDays)].map((day) => [
        day,
        hiddenDays.filter((item) => item === day).length,
      ]),
    ),
  };
}
