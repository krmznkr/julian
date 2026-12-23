import { describe, expect, it } from "vitest";
import { columnOf } from "@julian/domain";
import type { Event } from "./model";
import { eventsInYear, monthAt } from "./timeline";

const event = (id: string, start: string, end: string, title = id): Event => ({
  id,
  calendarId: "c",
  title,
  start,
  end,
  allDay: true,
  isTimed: false,
});
const source = (events: readonly Event[], query = "", selectedCalendarIds = ["c"]) => ({
  events,
  query,
  selectedCalendarIds,
});

describe("timeline", () => {
  it("puts an event in every year it touches", () => {
    const cabin = event("cabin", "2026-12-30", "2027-01-03");
    const model = source([cabin]);
    expect(eventsInYear(model, 2026)).toEqual([cabin]);
    expect(eventsInYear(model, 2027)).toEqual([cabin]);
    expect(eventsInYear(model, 2028)).toEqual([]);
    expect(monthAt(model, columnOf(2027, 0)).segments).toMatchObject([{ startDay: 1, endDay: 2 }]);
  });

  it("filters by calendar and search", () => {
    const trip = event("trip", "2026-03-10", "2026-03-12", "Lisbon");
    expect(eventsInYear(source([trip], "lisb"), 2026)).toEqual([trip]);
    expect(eventsInYear(source([trip], "kyoto"), 2026)).toEqual([]);
    expect(eventsInYear(source([trip], "", []), 2026)).toEqual([]);
  });

  it("keeps a year's months as they are while other years load or change", () => {
    const trip = event("trip", "2026-03-10", "2026-03-12");
    const march = monthAt(source([trip]), columnOf(2026, 2));
    const later = source([trip, event("later", "2027-03-10", "2027-03-12")]);
    expect(monthAt(later, columnOf(2026, 2))).toBe(march);
    expect(monthAt(later, columnOf(1999, 4))).toBe(monthAt(later, columnOf(1999, 4)));
    const moved = source([{ ...trip, start: "2026-03-11" }]);
    expect(monthAt(moved, columnOf(2026, 2))).not.toBe(march);
  });
});
