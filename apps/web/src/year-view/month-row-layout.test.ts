import { describe, expect, it } from "vitest";
import type { EventSegment } from "@julian/domain";
import { dayAtRowPosition, rowLayout, rowOffset } from "./month-row-layout";

const segment = (
  id: string,
  startDay: number,
  endDay = startDay,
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

const lay = (segments: readonly EventSegment[], titleDays = 4, lastDay = 31) => {
  const { placements, hidden } = rowLayout(segments, lastDay, () => titleDays);
  return {
    placed: placements.map((item) => [item.segment.id, item.line, item.reach]),
    hidden: [...hidden],
  };
};

describe("rowLayout", () => {
  it("lets a one-day title run over the free days after it, up to the row's end", () => {
    expect(lay([segment("a", 3), segment("b", 30)]).placed).toEqual([
      ["a", 0, 6],
      ["b", 0, 31],
    ]);
  });

  it("puts the next event on another line rather than cut a title short", () => {
    expect(lay([segment("a", 3), segment("b", 4)]).placed).toEqual([
      ["a", 0, 6],
      ["b", 1, 7],
    ]);
  });

  it("cuts a title short, never an event's own days, when every line has one", () => {
    const { placed, hidden } = lay([1, 2, 3, 4].map((day) => segment(`e${day}`, day)));
    expect(placed).toEqual([
      ["e1", 0, 3],
      ["e2", 1, 5],
      ["e3", 2, 6],
      ["e4", 0, 7],
    ]);
    expect(hidden).toEqual([]);
  });

  it("lays a short event on top of a longer one, past its title, when no line is free", () => {
    const { placements, hidden } = rowLayout(
      [segment("a", 1, 20), segment("b", 5, 20), segment("c", 8, 20), segment("d", 8)],
      31,
      () => 4,
    );
    expect(placements.map((item) => [item.segment.id, item.line, item.titleReach])).toEqual([
      ["a", 0, 7],
      ["b", 1, 20],
      ["c", 2, 20],
      ["d", 0, 11],
    ]);
    // The longer event keeps its whole bar.
    expect(placements[0]?.reach).toBe(20);
    expect(hidden.size).toBe(0);
  });

  it("cuts a longer event's title rather than hide a short event", () => {
    const { placements } = rowLayout(
      [segment("a", 1, 9), segment("b", 1, 8), segment("c", 1, 7), segment("d", 3)],
      31,
      () => 5,
    );
    expect(placements.map((item) => [item.segment.id, item.line, item.titleReach])).toEqual([
      ["a", 0, 2],
      ["b", 1, 8],
      ["c", 2, 7],
      ["d", 0, 7],
    ]);
  });

  it("counts events without a line on each of their days", () => {
    const { placed, hidden } = lay([
      segment("a", 1, 9),
      segment("b", 1, 8),
      segment("c", 1, 7),
      segment("d", 1, 2),
      segment("e", 2, 12),
    ]);
    expect(placed.map(([id]) => id)).toEqual(["a", "b", "c"]);
    expect(hidden.slice(0, 3)).toEqual([
      [1, 1],
      [2, 2],
      [3, 1],
    ]);
  });

  it("leaves out timed events within one day, as the month columns do", () => {
    expect(lay([segment("call", 3, 3, { allDay: false, isTimed: true })]).placed).toEqual([]);
  });
});

describe("row positions", () => {
  it("starts weeks on Monday so weekends line up", () => {
    // March 2026 starts on a Sunday, June 2026 on a Monday.
    expect(rowOffset(2026, 2)).toBe(6);
    expect(rowOffset(2026, 5)).toBe(0);
  });

  it("finds the day under a pointer, and none outside the month", () => {
    expect(dayAtRowPosition(65, 370, 6, 31)).toBe(1);
    expect(dayAtRowPosition(369, 370, 6, 31)).toBe(31);
    expect(dayAtRowPosition(59, 370, 6, 31)).toBeNull();
    expect(dayAtRowPosition(305, 370, 0, 30)).toBeNull();
  });
});
