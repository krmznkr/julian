import { describe, expect, it } from "vitest";
import type { EventSegment } from "@julian/domain";
import { chipPlacements } from "./month-grid-layout";

const segment = (
  id: string,
  startDay: number,
  endDay: number,
  overrides: Partial<EventSegment> = {},
): EventSegment => ({
  id,
  title: id,
  startDay,
  endDay,
  lane: 1,
  calendarId: "cal",
  allDay: true,
  isTimed: false,
  isMultiDay: endDay > startDay,
  ...overrides,
});

const place = (...segments: readonly EventSegment[]) =>
  chipPlacements(segments).map(({ segment: { id }, depth, index, count, freeRows }) => ({
    id,
    depth,
    index,
    count,
    freeRows,
  }));

describe("chipPlacements", () => {
  it("keeps full width for events that overlap nothing, whatever else the month holds", () => {
    expect(
      place(segment("task", 8, 8), segment("trip", 22, 31), segment("holiday", 25, 25)),
    ).toEqual([
      { id: "task", depth: 0, index: 0, count: 1, freeRows: 1 },
      { id: "trip", depth: 0, index: 0, count: 1, freeRows: 3 },
      { id: "holiday", depth: 1, index: 0, count: 1, freeRows: 1 },
    ]);
  });

  it("shares the width only between events that start on the same day, longest first", () => {
    expect(place(segment("hotel", 23, 24), segment("trip", 23, 26))).toEqual([
      { id: "trip", depth: 0, index: 0, count: 2, freeRows: 4 },
      { id: "hotel", depth: 0, index: 1, count: 2, freeRows: 2 },
    ]);
  });

  it("indents once per event still running, and not for one that has ended", () => {
    expect(
      place(segment("a", 1, 20), segment("b", 5, 10), segment("c", 10, 12), segment("d", 13, 14)),
    ).toMatchObject([{ depth: 0 }, { depth: 1 }, { depth: 2 }, { depth: 1 }]);
  });

  it("leaves out timed events within a day", () => {
    const timed = { allDay: false, isTimed: true };
    expect(place(segment("meeting", 3, 3, timed), segment("overnight", 3, 5, timed))).toMatchObject(
      [{ id: "overnight", count: 1 }],
    );
  });
});
