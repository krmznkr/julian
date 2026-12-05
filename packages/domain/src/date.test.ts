import { describe, it, expect } from "vitest";
import {
  toDateInputValue,
  parseDateInput,
  isDateOnlyString,
  parseEventBoundary,
  serializeEventBoundary,
  addDays,
  clampDate,
  startOfYear,
  startOfNextYear,
  moveAllDayDates,
  navigateYearDate,
  columnMonth,
  INITIAL_YEAR_VIEW_COLUMNS,
  maxYearViewColumns,
  startOfColumn,
  overlapsYear,
  NEXT_YEAR_PREVIEW_MONTHS,
} from "./index";

describe("year navigation", () => {
  it("clamps month jumps and handles leap years", () => {
    expect(navigateYearDate("2026-01-31", "ArrowRight")).toBe("2026-02-28");
    expect(navigateYearDate("2028-01-31", "ArrowRight")).toBe("2028-02-29");
    expect(navigateYearDate("2026-03-31", "ArrowLeft")).toBe("2026-02-28");
  });
  it("moves over DST and stays within the year", () => {
    expect(navigateYearDate("2026-03-29", "ArrowDown")).toBe("2026-03-30");
    expect(navigateYearDate("2026-03-30", "ArrowUp")).toBe("2026-03-29");
    expect(navigateYearDate("2026-01-01", "ArrowUp")).toBe("2026-01-01");
    expect(navigateYearDate("2026-12-31", "ArrowRight")).toBe("2026-12-31");
  });
  it("supports month edges and ignores unsupported input", () => {
    expect(navigateYearDate("2026-02-15", "Home")).toBe("2026-02-01");
    expect(navigateYearDate("2026-02-15", "End")).toBe("2026-02-28");
    expect(navigateYearDate("2026-02-15", "Enter")).toBe("2026-02-15");
    expect(navigateYearDate("invalid", "ArrowUp")).toBe("invalid");
  });
});

describe("moveAllDayDates", () => {
  it("preserves exclusive-end duration over month, year and DST boundaries", () => {
    const event = { start: "2026-03-30", end: "2026-04-02" };
    expect(moveAllDayDates(event, "2026-02-27")).toEqual({
      start: "2026-02-27",
      end: "2026-03-02",
    });
    expect(moveAllDayDates(event, "2026-12-30")).toEqual({
      start: "2026-12-30",
      end: "2027-01-02",
    });
    expect(moveAllDayDates({ start: "2026-03-28", end: "2026-03-29" }, "2026-03-29")).toEqual({
      start: "2026-03-29",
      end: "2026-03-30",
    });
  });
});

describe("toDateInputValue", () => {
  it("returns YYYY-MM-DD for a given date", () => {
    expect(toDateInputValue(new Date(2026, 1, 9))).toBe("2026-02-09");
  });

  it("pads month and day with zero", () => {
    expect(toDateInputValue(new Date(2026, 0, 1))).toBe("2026-01-01");
    expect(toDateInputValue(new Date(2026, 8, 5))).toBe("2026-09-05");
  });

  it("handles Dec 31", () => {
    expect(toDateInputValue(new Date(2026, 11, 31))).toBe("2026-12-31");
  });
});

describe("parseDateInput", () => {
  it("parses valid YYYY-MM-DD string", () => {
    const d = parseDateInput("2026-02-09");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(1);
    expect(d.getDate()).toBe(9);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
  });

  it("parses Jan 1", () => {
    const d = parseDateInput("2026-01-01");
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(1);
  });

  it("parses Dec 31", () => {
    const d = parseDateInput("2025-12-31");
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(31);
  });
});

describe("isDateOnlyString", () => {
  it("returns true for YYYY-MM-DD", () => {
    expect(isDateOnlyString("2026-02-09")).toBe(true);
  });

  it("returns false for ISO datetime strings", () => {
    expect(isDateOnlyString("2026-02-09T00:00:00.000Z")).toBe(false);
  });
});

describe("parseEventBoundary", () => {
  it("parses all-day date-only strings as local midnight", () => {
    const d = parseEventBoundary("2026-01-15", true);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
  });

  it("parses all-day ISO strings into local midnight of UTC day", () => {
    const d = parseEventBoundary("2026-01-15T00:00:00.000Z", true);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
  });

  it("parses timed boundaries as regular datetimes", () => {
    const d = parseEventBoundary("2026-02-09T10:30:00.000Z", false);
    expect(Number.isNaN(d.getTime())).toBe(false);
  });
});

describe("serializeEventBoundary", () => {
  it("serializes all-day boundaries as date-only strings", () => {
    expect(serializeEventBoundary(new Date(2026, 0, 15, 0, 0, 0, 0), true)).toBe("2026-01-15");
  });

  it("serializes timed boundaries as ISO strings", () => {
    const date = new Date("2026-02-09T10:30:00.000Z");
    expect(serializeEventBoundary(date, false)).toBe(date.toISOString());
  });
});

describe("addDays", () => {
  it("adds positive days", () => {
    const d = new Date(2026, 0, 10);
    const result = addDays(d, 5);
    expect(result.getDate()).toBe(15);
    expect(result.getMonth()).toBe(0);
  });

  it("crosses month boundary", () => {
    const d = new Date(2026, 0, 30);
    const result = addDays(d, 5);
    expect(result.getMonth()).toBe(1);
    expect(result.getDate()).toBe(4);
  });

  it("subtracts when n is negative", () => {
    const d = new Date(2026, 1, 9);
    const result = addDays(d, -9);
    expect(result.getMonth()).toBe(0);
    expect(result.getDate()).toBe(31);
  });

  it("does not mutate original date", () => {
    const d = new Date(2026, 0, 1);
    addDays(d, 10);
    expect(d.getDate()).toBe(1);
  });
});

describe("clampDate", () => {
  const min = new Date(2026, 0, 1);
  const max = new Date(2026, 0, 31);

  it("returns min when date is before min", () => {
    const d = new Date(2025, 11, 15);
    expect(clampDate(d, min, max)).toEqual(min);
  });

  it("returns max when date is after max", () => {
    const d = new Date(2026, 1, 5);
    expect(clampDate(d, min, max)).toEqual(max);
  });

  it("returns date when within range", () => {
    const d = new Date(2026, 0, 15);
    const result = clampDate(d, min, max);
    expect(result).toEqual(d);
  });

  it("returns min when date equals min", () => {
    const d = new Date(2026, 0, 1);
    expect(clampDate(d, min, max)).toEqual(d);
  });
});

describe("startOfYear", () => {
  it("returns Jan 1 00:00:00 of given year", () => {
    const d = startOfYear(2026);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(1);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    expect(d.getSeconds()).toBe(0);
  });
});

describe("startOfNextYear", () => {
  it("returns Jan 1 of year+1", () => {
    const d = startOfNextYear(2026);
    expect(d.getFullYear()).toBe(2027);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(1);
  });
});

describe("year view range", () => {
  it("starts with the year and the next year's preview months", () => {
    expect(INITIAL_YEAR_VIEW_COLUMNS).toBe(12 + NEXT_YEAR_PREVIEW_MONTHS);
    expect(startOfColumn(2026, INITIAL_YEAR_VIEW_COLUMNS)).toEqual(
      new Date(2027, NEXT_YEAR_PREVIEW_MONTHS, 1),
    );
  });

  it("maps columns past December onto the following years", () => {
    expect(columnMonth(2026, 0)).toEqual({ year: 2026, month: 0 });
    expect(columnMonth(2026, 11)).toEqual({ year: 2026, month: 11 });
    expect(columnMonth(2026, 12)).toEqual({ year: 2027, month: 0 });
    expect(columnMonth(2026, 29)).toEqual({ year: 2028, month: 5 });
    expect(startOfColumn(2026, 29)).toEqual(new Date(2028, 5, 1));
  });

  it("stops adding columns after the last calendar year", () => {
    expect(maxYearViewColumns(2099)).toBe(24);
    expect(maxYearViewColumns(2100)).toBe(12);
    expect(maxYearViewColumns(2026)).toBe(75 * 12);
  });

  it("knows whether an event touches a calendar year", () => {
    const event = (start: string, end: string) => ({ start, end, allDay: true });
    expect(overlapsYear(event("2026-12-31", "2027-01-02"), 2026)).toBe(true);
    expect(overlapsYear(event("2026-12-31", "2027-01-02"), 2027)).toBe(true);
    expect(overlapsYear(event("2027-01-05", "2027-01-06"), 2026)).toBe(false);
    expect(overlapsYear(event("2025-12-30", "2026-01-01"), 2026)).toBe(false);
  });
});
