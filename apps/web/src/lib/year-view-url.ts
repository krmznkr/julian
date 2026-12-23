import { clampCell, type KeyboardCell } from "@/year-view/year-grid-keyboard";
import { FIRST_CALENDAR_YEAR, LAST_CALENDAR_YEAR } from "@julian/domain";

type YearViewSearch = {
  month?: number | undefined;
  day?: number | undefined;
  details?: boolean | undefined;
};

export function parseYearViewSearch(raw: Record<string, unknown>): YearViewSearch {
  const month = parseSearchInt(raw.month);
  const day = parseSearchInt(raw.day);
  const details = raw.details;

  return {
    month: month != null && month >= 1 && month <= 12 ? month : undefined,
    day: day != null && day >= 1 && day <= 31 ? day : undefined,
    details: details === true || details === 1 || details === "1" || details === "true",
  };
}

function parseSearchInt(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

export function cellFromYearViewSearch(year: number, search: YearViewSearch): KeyboardCell | null {
  if (search.month == null && search.day == null) return null;
  const month = search.month != null ? search.month - 1 : 0;
  const day = search.day ?? 1;
  return clampCell({ month, day }, year);
}

export function buildYearViewSearch(focus: {
  cell: KeyboardCell;
  detailsOpen: boolean;
}): YearViewSearch {
  return {
    month: focus.cell.month + 1,
    day: focus.cell.day,
    ...(focus.detailsOpen ? { details: true } : {}),
  };
}

/** A `/{yyyy}` segment within the supported range, or null. */
export function parseYearParam(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const year = Number(raw);
  return year >= FIRST_CALENDAR_YEAR && year <= LAST_CALENDAR_YEAR ? year : null;
}

/** A `/{yyyy}/{mm}` month segment (`3` or `03`) as 1–12, or null. */
export function parseMonthParam(raw: string): number | null {
  if (!/^\d{1,2}$/.test(raw)) return null;
  const month = Number(raw);
  return month >= 1 && month <= 12 ? month : null;
}

export function todayFocus(today: Date = new Date()) {
  return {
    year: today.getFullYear(),
    search: { month: today.getMonth() + 1, day: today.getDate() } satisfies YearViewSearch,
  };
}
