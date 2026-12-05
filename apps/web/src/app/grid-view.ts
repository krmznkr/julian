import {
  buildMonthSegments,
  columnMonth,
  isWeekend,
  toDateInputValue,
  type MonthSegments,
} from "@julian/domain";
import { cellDomId } from "@/year-view/year-grid-keyboard";
import { visibleYearEventLaneMap } from "@/year-view/month-grid-layout";
import { cn } from "@/lib/utils";
import { Message, eventKey, visibleEvents, type Model } from "./model";
import { dateLabel, monthName, type Builder, type Content } from "./html";
import { EVENT_DRAG_TYPE, eventChip, type RenderMode } from "./event-chip";
import { YearApplication } from "./refs";

const DAYS_IN_GRID = 31;
const MONTH_HEADER_HEIGHT = "32px";
const LEGEND_HEIGHT = "20px";

// A month column: the year's twelve, then the following years' months as they load.
// `column` is the position in the grid, so 12 is the following January.
type GridMonth = MonthSegments & { readonly year: number; readonly column: number };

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

const templateColumns = (lanes: number) => `repeat(${Math.max(1, lanes)}, minmax(0, 1fr))`;
// Matches the day rows' height in the grid stylesheet.
const DAY_ROW_HEIGHT = 30;

const todayLongLabel = (date: string) =>
  new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(
    new Date(`${date}T00:00:00`),
  );

const marker = (h: Builder, className: string) =>
  h.span.class(className).attr("aria-hidden", "true");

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
    .style({ gridRow: `${day} / ${day + 1}`, gridColumn: "1 / -1" })
    .class(
      cn(
        "relative min-w-0 border-b border-border/80",
        !exists && "border-b-0",
        weekend && "bg-muted/80 dark:bg-muted/60",
        exists && isToday && "bg-[var(--accent-brand)]/5",
        isFocused &&
          "z-30 rounded-[3px] ring-2 ring-inset ring-[var(--accent-brand)] bg-[var(--accent-brand)]/12",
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
                "year-grid-text-micro pointer-events-none absolute right-0.5 top-0.5 z-20 select-none rounded-[2px] px-0.5 tabular-nums text-foreground/60",
                isToday && "font-semibold text-[var(--accent-brand-text)]",
                isFocused && "text-foreground/80",
              ),
            )
            .attr("aria-hidden", "true")
            .children(String(day)),
          isToday &&
            !isFocused &&
            marker(
              h,
              "pointer-events-none absolute left-0 top-0 h-full w-0.5 bg-[var(--accent-brand)]/70",
            ),
          isFocused &&
            marker(
              h,
              "pointer-events-none absolute left-0 top-0 h-full w-1 rounded-l-[3px] bg-[var(--accent-brand)]",
            ),
        )
    : cell;
};

const isPreview = (model: Model, month: GridMonth) => month.year !== model.year;

const monthColumn = (model: Model, month: GridMonth, h: Builder) => {
  const { lanes, laneCount } = visibleYearEventLaneMap(month.segments);
  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
  const todayDay =
    model.today.startsWith(`${month.year}-`) && Number(model.today.slice(5, 7)) - 1 === month.month
      ? Number(model.today.slice(8, 10))
      : null;
  const renderMode: RenderMode = laneCount >= 7 ? "micro" : laneCount >= 5 ? "compact" : "full";
  const bars = month.segments.flatMap((segment) => {
    const event = model.events.find((item) => eventKey(item) === segment.id);
    return event && (event.allDay || segment.isMultiDay) ? [{ segment, event }] : [];
  });
  return (
    h.div
      .key(`month-${month.column}`)
      .attr("data-month-column", String(month.column))
      .class(
        cn(
          "year-grid-height flex w-[var(--month-col-width)] shrink-0 flex-col border-r border-border/80 bg-background [content-visibility:auto]",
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
              .class("year-grid-rows absolute inset-0 z-0 grid gap-x-0 gap-y-0 overflow-hidden")
              .style({ gridTemplateColumns: templateColumns(laneCount) })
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
                "year-grid-rows pointer-events-none absolute inset-0 z-20 grid gap-x-0 gap-y-0 overflow-hidden",
              )
              .style({ gridTemplateColumns: templateColumns(laneCount) })
              .children(
                bars.map(({ segment, event }) =>
                  eventChip(
                    model,
                    segment,
                    event,
                    {
                      lane: lanes.get(segment.id) ?? 1,
                      laneCount,
                      fullWidth: laneCount <= 1,
                      displayMode: renderMode,
                    },
                    h,
                  ),
                ),
              ),
          ),
        ),
      )
  );
};

const gutterCell = (h: Builder) =>
  h.div
    .class(
      "sticky left-0 z-20 w-[var(--day-gutter-width)] shrink-0 border-r border-border/80 bg-background/90 backdrop-blur",
    )
    .attr("aria-hidden", "true");

const gutterRow = (model: Model, day: number, h: Builder) => {
  const isTodayRow =
    model.today.startsWith(`${model.year}-`) && Number(model.today.slice(8, 10)) === day;
  return h.div
    .class(
      cn(
        "year-grid-text-day relative flex items-center justify-center border-b border-border/80 text-foreground/70",
        isTodayRow && "font-semibold text-[var(--accent-brand-text)]",
      ),
    )
    .attr("aria-label", isTodayRow ? todayLongLabel(model.today) : undefined)
    .children(
      isTodayRow &&
        marker(
          h,
          "pointer-events-none absolute left-1 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[var(--accent-brand)]",
        ),
      h.span.class("relative z-10").children(String(day)),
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
  const todayMonth = Number(model.today.slice(5, 7)) - 1;
  const isCurrentMonth = (month: GridMonth) =>
    model.today.startsWith(`${month.year}-`) && month.month === todayMonth;
  const spacer = (count: number, key: string) =>
    count > 0 &&
    h.div
      .key(key)
      .class("shrink-0")
      .style({ width: `calc(${count} * var(--month-col-width) + ${(count - 1) * 4}px)` })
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
      .children(gutterCell(h), ...columns(key, cell));
  const previewEdge = (month: GridMonth) =>
    isPreview(model, month) && month.month === 0 && "border-l-2 border-l-foreground/40";

  return h.section
    .attr("role", "region")
    .attr("aria-label", `Calendar for ${model.year}`)
    .class("h-full w-full")
    .children(
      h.div.class("flex h-full min-h-0").children(
        h.div
          .id("year-application")
          .ref(YearApplication)
          .attr("role", "application")
          .attr("tabindex", "0")
          .attr("aria-label", `Calendar for ${model.year}`)
          .attr(
            "aria-keyshortcuts",
            "ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space BracketLeft BracketRight Home End PageUp PageDown Escape QuestionMark N E R 0 1 2 3 4 5 6 7 8 9 Meta+Backspace",
          )
          .attr(
            "aria-activedescendant",
            cellDomId(model.year, activeMonth, Number(model.date.slice(8, 10))),
          )
          .attr("data-year-grid-root", "")
          .attr("data-year", String(model.year))
          .class(
            "year-grid scroll-guard-x relative flex h-full w-full min-w-0 flex-col overflow-auto font-sans scrollbar-minimal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          )
          .children(
            h.p
              .class("sr-only")
              .attr("aria-live", "polite")
              .attr("aria-atomic", "true")
              .children(dateLabel(model.date)),
            h.div
              .class("flex min-h-full min-w-max flex-1 flex-col px-[var(--grid-pad-x)] pb-4")
              .children(
                h.div
                  .attr("data-year-grid-header", "")
                  .class(
                    "sticky top-0 z-20 min-w-max border-b border-border/80 bg-background/95 shadow-sm backdrop-blur",
                  )
                  .children(
                    headerRow("heading", MONTH_HEADER_HEIGHT, "", (month) =>
                      h.div
                        .key(`header-${month.column}`)
                        .attr("data-month-header", String(month.column))
                        .class(
                          cn(
                            "flex w-[var(--month-col-width)] shrink-0 items-center gap-1.5 border-r border-border/80 px-2 text-xs text-foreground/70 sm:px-2.5",
                            isCurrentMonth(month) && "bg-accent/70 text-foreground",
                            previewEdge(month),
                          ),
                        )
                        .children(
                          h.span
                            .class("truncate text-sm font-semibold tracking-tight text-foreground")
                            .children(monthName(month.month)),
                          isPreview(model, month) &&
                            h.span
                              .class("tabular-nums text-xs text-muted-foreground")
                              .children(String(month.year)),
                        ),
                    ),
                    headerRow("ruler", LEGEND_HEIGHT, "border-t border-border/50", (month) =>
                      h.div
                        .key(`ruler-${month.column}`)
                        .class(
                          cn(
                            "grid w-[var(--month-col-width)] shrink-0 border-r border-border/80 bg-muted/25 text-[9px] text-muted-foreground",
                            isCurrentMonth(month) && "bg-accent/40",
                            previewEdge(month),
                          ),
                        )
                        .style({
                          gridTemplateColumns: templateColumns(
                            visibleYearEventLaneMap(month.segments).laneCount,
                          ),
                        })
                        .children(
                          h.span
                            .class("truncate px-1")
                            .style({ gridColumn: "1 / -1" })
                            .children("Events"),
                        ),
                    ),
                  ),
                h.div
                  .class("year-grid-top-pad flex min-h-0 min-w-max flex-1 overflow-visible")
                  .children(
                    h.div.class("year-grid-height relative flex min-w-max gap-1").children(
                      h.div
                        .class(
                          "year-grid-height sticky left-0 z-20 flex w-[var(--day-gutter-width)] flex-shrink-0 flex-col border-r border-border/80 bg-card shadow-[2px_0_8px_rgba(0,0,0,0.08)]",
                        )
                        .children(
                          h.div
                            .class("year-grid-rows grid border-r border-border/80")
                            .attr("role", "presentation")
                            .children(
                              Array.from({ length: DAYS_IN_GRID }, (_, index) =>
                                gutterRow(model, index + 1, h),
                              ),
                            ),
                        ),
                      ...columns("body", (month) => monthColumn(model, month, h)),
                    ),
                  ),
              ),
          ),
      ),
    );
};
