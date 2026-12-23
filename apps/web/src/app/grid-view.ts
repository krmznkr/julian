import { buildMonthSegments, columnMonth, isWeekend, toDateInputValue } from "@julian/domain";
import { cellDomId } from "@/year-view/year-grid-keyboard";
import { chipPlacements } from "@/year-view/month-grid-layout";
import { cn } from "@/lib/utils";
import { Message, eventKey, usesRows, visibleEvents, type Model } from "./model";
import { dateLabel, monthName, type Builder, type Content } from "./html";
import { EVENT_DRAG_TYPE, eventChip } from "./event-chip";
import { YearApplication } from "./refs";
import { monthRow, weekdayHeader, type GridMonth } from "./row-view";

const DAYS_IN_GRID = 31;
const MONTH_HEADER_HEIGHT = "36px";

// Segments for the mounted columns only: each year they touch is laid out once,
// however many years have loaded.
const gridMonths = (model: Model, columns: readonly number[]): readonly GridMonth[] => {
  const events = visibleEvents(model);
  const years = [...new Set(columns.map((column) => columnMonth(model.year, column).year))];
  const segments = new Map(years.map((year) => [year, buildMonthSegments(events, year)]));
  return columns.flatMap((column) => {
    const { year, month } = columnMonth(model.year, column);
    const segmented = segments.get(year)?.[month];
    return segmented ? [{ ...segmented, year, column }] : [];
  });
};

// Matches the day rows' height in the grid stylesheet.
const DAY_ROW_HEIGHT = 30;

const WEEKDAY_INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
const weekday = new Intl.DateTimeFormat("en", { weekday: "long" });
const weekdayName = (date: string) => weekday.format(new Date(`${date}T00:00:00`));

const dayCell = (
  model: Model,
  year: number,
  month: number,
  day: number,
  state: { readonly exists: boolean; readonly isToday: boolean },
  h: Builder,
) => {
  const { exists, isToday } = state;
  const date = toDateInputValue(new Date(year, month, day));
  const isFocused = exists && model.date === date;
  const weekend = exists && isWeekend(year, month, day);
  const cell = h.div
    .key(`day-${day}`)
    .attr("data-day-cell-frame", String(day))
    .attr("aria-current", isFocused && model.details ? "true" : undefined)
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
        .on("click", Message.ClickedDate({ date }))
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

const isPreview = (model: Model, month: GridMonth) => month.year !== model.year;

const monthColumn = (model: Model, month: GridMonth, h: Builder) => {
  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
  const todayDay =
    model.today.startsWith(`${month.year}-`) && Number(model.today.slice(5, 7)) - 1 === month.month
      ? Number(model.today.slice(8, 10))
      : null;
  const focusedDay =
    model.date.startsWith(`${month.year}-`) && Number(model.date.slice(5, 7)) - 1 === month.month
      ? Number(model.date.slice(8, 10))
      : null;
  const bars = chipPlacements(month.segments).flatMap((placement) => {
    const event = model.events.find((item) => eventKey(item) === placement.segment.id);
    return event ? [{ placement, event }] : [];
  });
  return (
    h.div
      .key(`month-${month.column}`)
      .attr("data-month-column", String(month.column))
      .class(
        cn(
          "year-grid-height flex w-[var(--month-col-width)] shrink-0 flex-col overflow-hidden rounded-lg bg-background outline outline-1 -outline-offset-1 outline-border/60 [content-visibility:auto] print:rounded-none",
          isPreview(model, month) && month.month === 0 && "border-l-2 border-l-foreground/40",
        ),
      )
      // A chip dropped on the column moves its event to the day under the pointer.
      .dropTarget({ accepts: [EVENT_DRAG_TYPE], dropEffect: "move" })
      .on("drop", ({ data, y }) => {
        const key = data[EVENT_DRAG_TYPE];
        const day = Math.floor(y / DAY_ROW_HEIGHT) + 1;
        return key && day >= 1 && day <= daysInMonth
          ? Message.DroppedEvent({
              key,
              date: toDateInputValue(new Date(month.year, month.month, day)),
            })
          : undefined;
      })
      .children(
        h.div.class("relative h-full").children(
          h.div.class("absolute inset-0").children(
            h.div
              .class("year-grid-rows absolute inset-0 z-0 grid gap-0 overflow-hidden")
              .children(
                Array.from({ length: DAYS_IN_GRID }, (_, index) =>
                  dayCell(
                    model,
                    month.year,
                    month.month,
                    index + 1,
                    { exists: index + 1 <= daysInMonth, isToday: todayDay === index + 1 },
                    h,
                  ),
                ),
              ),
            h.div
              .class(
                "year-grid-rows pointer-events-none absolute inset-y-0 right-0 left-[var(--day-rail-width)] z-20 grid grid-cols-1 gap-0 overflow-hidden",
              )
              .children(bars.map(({ placement, event }) => eventChip(model, placement, event, h))),
            // Above the chips, which fill the row and would hide an outline on the cell.
            focusedDay !== null &&
              h.div
                .class(
                  "pointer-events-none absolute inset-x-0 z-30 rounded-[3px] ring-2 ring-[var(--accent-brand)] ring-inset print:hidden",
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

export const gridView = (model: Model, h: Builder) => {
  // Printing keeps to one year on one page.
  const lastColumn = (model.printing ? 12 : model.columns) - 1;
  const activeMonth = Number(model.date.slice(5, 7)) - 1;
  const first = model.printing ? 0 : Math.min(model.firstMonth, lastColumn);
  const last = model.printing ? lastColumn : Math.min(lastColumn, model.lastMonth);
  // The scrolled-to months, and the focused month wherever it is, since the
  // grid's active descendant must exist. Scrolling far right keeps no trail.
  const visible = gridMonths(
    model,
    Array.from({ length: lastColumn + 1 }, (_, column) => column).filter(
      (column) => (column >= first && column <= last) || column === activeMonth,
    ),
  );
  const rows = usesRows(model);
  const todayMonth = Number(model.today.slice(5, 7)) - 1;
  const isCurrentMonth = (month: GridMonth) =>
    model.today.startsWith(`${month.year}-`) && month.month === todayMonth;
  const spacer = (count: number, key: string) =>
    count > 0 &&
    h.div
      .key(key)
      .class("shrink-0")
      .style(
        rows
          ? { height: `calc(${count} * var(--month-row-height))` }
          : { width: `calc(${count} * var(--month-col-width) + ${(count - 1) * 4}px)` },
      )
      .attr("aria-hidden", "true");
  // Mounted months, with spacers holding the width of the unmounted ones around them.
  const columns = (key: string, cell: (month: GridMonth) => Content) => [
    ...visible.flatMap((month, index) => [
      spacer(month.column - (visible[index - 1]?.column ?? -1) - 1, `${key}-gap-${month.column}`),
      cell(month),
    ]),
    spacer(lastColumn - (visible.at(-1)?.column ?? -1), `${key}-after`),
  ];
  const headerRow = (
    key: string,
    height: string,
    className: string,
    cell: (month: GridMonth) => Content,
  ) =>
    h.div
      .class(cn("flex min-w-max gap-1", className))
      .style({ height })
      .children(columns(key, cell));
  const previewEdge = (month: GridMonth) =>
    isPreview(model, month) && month.month === 0 && "border-l-2 border-l-foreground/40";

  const rowGrid = () =>
    h.div
      .key("rows")
      .class("year-row-canvas px-4")
      .children(weekdayHeader(h), ...columns("row", (month) => monthRow(model, month, h)));
  const columnGrid = () =>
    h.div
      .key("columns")
      .class("flex min-h-full min-w-max flex-1 flex-col px-[var(--grid-pad-x)] pb-4")
      .children(
        h.div
          .attr("data-year-grid-header", "")
          .class("sticky top-0 z-20 min-w-max bg-background/95 backdrop-blur")
          .children(
            headerRow("heading", MONTH_HEADER_HEIGHT, "", (month) =>
              h.div
                .key(`header-${month.column}`)
                .attr("data-month-header", String(month.column))
                .class(
                  cn(
                    "flex w-[var(--month-col-width)] shrink-0 items-baseline gap-1.5 px-2 pt-2.5 text-xs text-foreground/70 sm:px-2.5",
                    previewEdge(month),
                  ),
                )
                .children(
                  h.span
                    .class(
                      cn(
                        "truncate text-sm font-semibold tracking-tight text-foreground",
                        isCurrentMonth(month) && "text-[var(--accent-brand-text)]",
                      ),
                    )
                    .children(monthName(month.month)),
                  isPreview(model, month) &&
                    h.span
                      .class("tabular-nums text-xs text-muted-foreground")
                      .children(String(month.year)),
                ),
            ),
          ),
        h.div
          .class("year-grid-top-pad flex min-h-0 min-w-max flex-1 overflow-visible")
          .children(
            h.div
              .class("year-grid-height relative flex min-w-max gap-1")
              .children(...columns("body", (month) => monthColumn(model, month, h))),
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
            "ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space BracketLeft BracketRight Home End PageUp PageDown Shift+PageUp Shift+PageDown Escape QuestionMark N E R K 0 1 2 3 4 5 6 7 8 9 Meta+Backspace",
          )
          .attr(
            "aria-activedescendant",
            cellDomId(model.year, activeMonth, Number(model.date.slice(8, 10))),
          )
          .attr("data-year-grid-root", "")
          .attr("data-layout", rows ? "rows" : "columns")
          .attr("data-year", String(model.year))
          .class(
            "year-grid scroll-guard-x relative flex h-full w-full min-w-0 flex-col overflow-auto font-sans scrollbar-minimal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          )
          .children(
            h.p
              .class("sr-only")
              .attr("aria-live", "polite")
              .attr("aria-atomic", "true")
              .children(`${weekdayName(model.date)}, ${dateLabel(model.date)}`),
            rows ? rowGrid() : columnGrid(),
          ),
      ),
    );
};
