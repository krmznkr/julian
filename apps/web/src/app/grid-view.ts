import {
  CALENDAR_COLUMNS,
  columnMonth,
  columnOf,
  durationInDays,
  isWeekend,
  parseDateInput,
  toDateInputValue,
} from "@julian/domain";
import { cellDomId, daysInMonth } from "@/year-view/year-grid-keyboard";
import { chipPlacements } from "@/year-view/month-grid-layout";
import { cn } from "@/lib/utils";
import { Message, dateColumn, selectedDays, usesRows, type Model } from "./model";
import { daysLabel, monthName, type Builder } from "./html";
import { EVENT_DRAG_TYPE, eventChip } from "./event-chip";
import { YearApplication } from "./refs";
import { monthRow, rowDayWidth, weekdayHeader } from "./row-view";
import { KeepMonthInPlace } from "./scroll-anchor";
import { monthAt, type GridMonth } from "./timeline";

const DAYS_IN_GRID = 31;
const MONTH_HEADER_HEIGHT = "36px";

// Months mounted beyond each edge of the screen, so scrolling uncovers finished ones.
const OVERSCAN_ROWS = 5;
const OVERSCAN_COLUMNS = 4;

// Matches the day rows' height in the grid stylesheet.
const DAY_ROW_HEIGHT = 30;

const WEEKDAY_INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
const weekday = new Intl.DateTimeFormat("en", { weekday: "long" });
const weekdayName = (date: string) => weekday.format(new Date(`${date}T00:00:00`));

const dayCell = (
  year: number,
  month: number,
  day: number,
  state: {
    readonly exists: boolean;
    readonly isFocused: boolean;
    readonly isOpen: boolean;
    readonly isToday: boolean;
  },
  h: Builder,
) => {
  const { exists, isFocused, isOpen, isToday } = state;
  const date = toDateInputValue(new Date(year, month, day));
  const weekend = exists && isWeekend(year, month, day);
  const cell = h.div
    .key(`day-${day}`)
    .attr("data-day-cell-frame", String(day))
    .attr("aria-current", isOpen ? "true" : undefined)
    .attr("data-focused-day", isFocused ? "" : undefined)
    .style({ gridRow: `${day} / ${day + 1}` })
    .class(
      cn(
        "relative min-w-0 border-b border-border/50",
        !exists && "border-b-0",
        weekend && "bg-muted/60 dark:bg-muted/35",
        exists && isToday && "bg-[var(--accent-brand)]/5",
        isFocused && "bg-[var(--accent-brand)]/12",
      ),
    );
  return exists
    ? cell
        .id(cellDomId(year, month, day))
        .on("click", ({ shift }) =>
          shift ? Message.SelectedThrough({ date }) : Message.ClickedDate({ date }),
        )
        .children(
          h.span
            .class(
              cn(
                "year-grid-text-micro year-grid-weekday pointer-events-none absolute top-1/2 left-1 w-3 -translate-y-1/2 text-center text-muted-foreground select-none",
                (isFocused || isToday) && "text-foreground",
              ),
            )
            .attr("aria-hidden", "true")
            .children(WEEKDAY_INITIALS[new Date(year, month, day).getDay()] ?? ""),
          h.span
            .class(
              cn(
                "year-grid-text-day year-grid-day-number pointer-events-none absolute top-1/2 left-4 w-[1.125rem] -translate-y-1/2 rounded-[4px] py-[3px] text-center text-muted-foreground select-none",
                isFocused && "text-foreground",
                isToday && "bg-[var(--accent-brand-text)] font-semibold text-background",
              ),
            )
            .attr("aria-hidden", "true")
            .children(String(day)),
        )
    : cell;
};

/** One month as a column of days, rendered through `h.lazy` like `monthRow`. */
const monthColumn = (
  h: Builder,
  column: number,
  month: GridMonth,
  focusedDay: number | null,
  firstSelected: number | null,
  lastSelected: number | null,
  isOpen: boolean,
  todayDay: number | null,
  calendars: Model["calendars"],
  query: string,
  position: number,
) => {
  const monthDays = daysInMonth(month.year, month.month);
  const bars = chipPlacements(month.segments).flatMap((placement) => {
    const event = month.events.get(placement.segment.id);
    return event ? [{ placement, event }] : [];
  });
  return (
    h.div
      .key(`month-${column}`)
      .attr("data-month-column", `${month.year}-${month.month}`)
      .style({ "--column": String(position) })
      .class(
        cn(
          "year-grid-height year-column flex w-[var(--month-col-width)] shrink-0 flex-col overflow-hidden rounded-lg bg-background outline outline-1 -outline-offset-1 outline-border/60 [content-visibility:auto] print:rounded-none",
          month.month === 0 && "border-l-2 border-l-foreground/40 print:border-l-0",
        ),
      )
      // A chip dropped on the column moves its event to the day under the pointer.
      .dropTarget({ accepts: [EVENT_DRAG_TYPE], dropEffect: "move" })
      .on("drop", ({ data, y }) => {
        const key = data[EVENT_DRAG_TYPE];
        const day = Math.floor(y / DAY_ROW_HEIGHT) + 1;
        return key && day >= 1 && day <= monthDays
          ? Message.DroppedEvent({
              key,
              date: toDateInputValue(new Date(month.year, month.month, day)),
            })
          : undefined;
      })
      .children(
        h.div.class("relative h-full").children(
          h.div.class("absolute inset-0").children(
            h.div.class("year-grid-rows absolute inset-0 z-0 grid gap-0 overflow-hidden").children(
              Array.from({ length: DAYS_IN_GRID }, (_, index) =>
                dayCell(
                  month.year,
                  month.month,
                  index + 1,
                  {
                    exists: index + 1 <= monthDays,
                    isFocused: focusedDay === index + 1,
                    isOpen: isOpen && focusedDay === index + 1,
                    isToday: todayDay === index + 1,
                  },
                  h,
                ),
              ),
            ),
            h.div
              .class(
                "year-grid-rows pointer-events-none absolute inset-y-0 right-0 left-[var(--day-rail-width)] z-20 grid grid-cols-1 gap-0 overflow-hidden",
              )
              .children(
                bars.map(({ placement, event }) =>
                  eventChip({ calendars, query }, placement, event, h),
                ),
              ),
            firstSelected !== null &&
              lastSelected !== null &&
              h.div
                .attr("data-selected-days", `${firstSelected}-${lastSelected}`)
                .class(
                  "pointer-events-none absolute inset-x-0 z-30 rounded-[3px] bg-[var(--accent-brand)]/15 ring-1 ring-[var(--accent-brand)] ring-inset print:hidden",
                )
                .style({
                  top: `${((firstSelected - 1) / DAYS_IN_GRID) * 100}%`,
                  height: `${((lastSelected - firstSelected + 1) / DAYS_IN_GRID) * 100}%`,
                })
                .attr("aria-hidden", "true"),
            // Above the chips, which fill the row and would hide an outline on the cell.
            focusedDay !== null &&
              h.div
                .class(
                  "year-active-day pointer-events-none absolute inset-x-0 z-30 rounded-[3px] ring-2 ring-[var(--accent-brand)] ring-inset print:hidden",
                )
                .style({
                  top: `${((focusedDay - 1) / DAYS_IN_GRID) * 100}%`,
                  height: `${100 / DAYS_IN_GRID}%`,
                })
                .attr("aria-hidden", "true"),
          ),
        ),
      )
  );
};

const monthHeading = (
  h: Builder,
  column: number,
  month: GridMonth,
  isCurrent: boolean,
  position: number,
) =>
  h.div
    .key(`header-${column}`)
    .attr("data-month-header", `${month.year}-${month.month}`)
    .style({ "--column": String(position) })
    .class(
      cn(
        "year-column flex w-[var(--month-col-width)] items-baseline gap-1.5 px-2 pt-2.5 text-xs text-foreground/70 sm:px-2.5",
        month.month === 0 && "border-l-2 border-l-foreground/40 print:border-l-0",
      ),
    )
    .children(
      h.span
        .class(
          cn(
            "truncate text-sm font-semibold tracking-tight text-foreground",
            isCurrent && "text-[var(--accent-brand-text)]",
          ),
        )
        .children(monthName(month.month)),
      h.span
        .class("text-xs tabular-nums text-muted-foreground print:hidden")
        .children(String(month.year)),
    );

const dayIn = (date: string, column: number) =>
  dateColumn(date) === column ? Number(date.slice(8, 10)) : null;

/** The first and last selected day in a column, or nulls when it has none. */
const selectedIn = (model: Model, column: number): readonly [number | null, number | null] => {
  const { first, last } = selectedDays(model);
  const from = dateColumn(first);
  const to = dateColumn(last);
  if (model.rangeStart === null || column < from || column > to) return [null, null];
  const { year, month } = columnMonth(column);
  return [
    column === from ? Number(first.slice(8, 10)) : 1,
    column === to ? Number(last.slice(8, 10)) : daysInMonth(year, month),
  ];
};

/** What a screen reader hears as the active day or the selection changes. */
const announcement = (model: Model) => {
  const { first, last } = selectedDays(model);
  const count = durationInDays(parseDateInput(first), parseDateInput(last)) + 1;
  return model.rangeStart === null
    ? `${weekdayName(model.date)}, ${daysLabel(first, last)}`
    : `${daysLabel(first, last)}, ${count} days selected`;
};

export const gridView = (model: Model, h: Builder) => {
  const rows = usesRows(model);
  // Every month from 1970 to 2100 has its place from the start, so the scroll
  // position never moves as months mount and unmount. Print holds one year.
  const base = model.printing ? columnOf(model.year, 0) : 0;
  const count = model.printing ? 12 : CALENDAR_COLUMNS;
  const overscan = rows ? OVERSCAN_ROWS : OVERSCAN_COLUMNS;
  const active = dateColumn(model.date);
  const first = model.printing ? base : Math.max(0, model.firstMonth - overscan);
  const last = model.printing ? base + 11 : Math.min(count - 1, model.lastMonth + overscan);
  const onScreen = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  // The active day's month stays mounted wherever it is, since the grid's active
  // descendant must exist.
  const columns = [
    ...(!model.printing && active < first ? [active] : []),
    ...onScreen,
    ...(!model.printing && active > last ? [active] : []),
  ];
  const isOpen = (column: number) => model.details && column === active;
  const size = { "--columns": String(count) };

  const rowGrid = () => {
    const dayWidth = rowDayWidth(model);
    return h.div
      .key("rows")
      .class("year-row-canvas px-4")
      .children(
        weekdayHeader(h),
        h.div
          .class("year-row-months relative")
          .style(size)
          .attr("data-months", String(count))
          .onMount(KeepMonthInPlace())
          .children(
            columns.map((column) =>
              h.lazy(
                monthRow,
                column,
                monthAt(model, column),
                dayIn(model.date, column),
                ...selectedIn(model, column),
                isOpen(column),
                dayIn(model.today, column),
                dayWidth,
                model.calendars,
                model.query,
              ),
            ),
          ),
      );
  };
  const columnGrid = () =>
    h.div
      .key(model.printing ? "print" : "columns")
      .class("flex min-h-full w-max flex-1 flex-col px-[var(--grid-pad-x)] pb-4")
      .children(
        h.div
          .attr("data-year-grid-header", "")
          .class("year-column-months sticky top-0 z-20 bg-background")
          .style({ ...size, height: MONTH_HEADER_HEIGHT })
          .children(
            columns.map((column) =>
              h.lazy(
                monthHeading,
                column,
                monthAt(model, column),
                dayIn(model.today, column) !== null,
                column - base,
              ),
            ),
          ),
        h.div.class("year-grid-top-pad flex min-h-0 flex-1 overflow-visible").children(
          h.div
            .class("year-grid-height year-column-months relative")
            .style(size)
            .attr("data-months", String(count))
            .onMount(KeepMonthInPlace())
            .children(
              columns.map((column) =>
                h.lazy(
                  monthColumn,
                  column,
                  monthAt(model, column),
                  dayIn(model.date, column),
                  ...selectedIn(model, column),
                  isOpen(column),
                  dayIn(model.today, column),
                  model.calendars,
                  model.query,
                  column - base,
                ),
              ),
            ),
        ),
      );

  return h.section
    .attr("role", "region")
    .attr("aria-label", `Calendar for ${model.year}`)
    .class("h-full w-full")
    .children(
      h.div.class(cn("flex h-full min-h-0", rows && "year-rows")).children(
        h.div
          .id("year-application")
          .ref(YearApplication)
          .attr("role", "application")
          .attr("tabindex", "0")
          .attr("aria-label", `Calendar for ${model.year}`)
          .attr(
            "aria-keyshortcuts",
            "ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight Alt+ArrowUp Alt+ArrowDown Shift+Alt+ArrowUp Shift+Alt+ArrowDown Shift+Alt+ArrowLeft Shift+Alt+ArrowRight Enter Space Home End Shift+Home Shift+End PageUp PageDown Shift+PageUp Shift+PageDown Escape / ? N E M T G C S R K 0 1 2 3 4 5 6 7 8 9 Meta+Backspace",
          )
          .attr(
            "aria-activedescendant",
            cellDomId(
              Number(model.date.slice(0, 4)),
              Number(model.date.slice(5, 7)) - 1,
              Number(model.date.slice(8, 10)),
            ),
          )
          .attr("data-year-grid-root", "")
          .attr("data-layout", rows ? "rows" : "columns")
          .attr("data-year", String(model.year))
          .class(
            "year-grid scroll-guard-x relative flex h-full w-full min-w-0 flex-col overflow-auto font-sans scrollbar-minimal outline-none",
          )
          .children(
            h.p
              .class("sr-only")
              .attr("aria-live", "polite")
              .attr("aria-atomic", "true")
              .children(announcement(model)),
            rows ? rowGrid() : columnGrid(),
          ),
      ),
    );
};
