import { isWeekend, toDateInputValue, type MonthSegments } from "@julian/domain";
import { cellDomId } from "@/year-view/year-grid-keyboard";
import {
  ROW_COLUMNS,
  ROW_LINES,
  dayAtRowPosition,
  rowLayout,
  rowOffset,
} from "@/year-view/month-row-layout";
import { cn } from "@/lib/utils";
import { Message, eventKey, type Model } from "./model";
import { monthName, type Builder } from "./html";
import { EVENT_DRAG_TYPE, compactTitle, rowEventChip } from "./event-chip";

// A month as a row: days run left to right, and weekends line up down the year.

/** A month in the grid. `column` counts from January, so 12 is the next one. */
export type GridMonth = MonthSegments & { readonly year: number; readonly column: number };

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_COLUMNS = `repeat(${ROW_COLUMNS}, minmax(0, 1fr))`;
const dayOf = (date: string, month: GridMonth) =>
  date.startsWith(`${month.year}-`) && Number(date.slice(5, 7)) - 1 === month.month
    ? Number(date.slice(8, 10))
    : null;

// About how many days a title needs, so it reserves no more space than it uses.
// Only an estimate: text that is wider still ends in an ellipsis.
const SIDEBAR_WIDTH = 288;
const ROW_CHROME_WIDTH = 100;
const CHARACTER_WIDTH = 6.4;
const titleDays = (model: Model) => {
  const width = model.width - ROW_CHROME_WIDTH - (model.sidebarCollapsed ? 0 : SIDEBAR_WIDTH);
  const day = Math.max(26, width / ROW_COLUMNS);
  return (title: string) => Math.ceil((compactTitle(title).length * CHARACTER_WIDTH + 14) / day);
};

export const weekdayHeader = (h: Builder) =>
  h.div
    .attr("data-year-grid-header", "")
    .attr("aria-hidden", "true")
    .class("year-row-header sticky top-0 z-30 flex bg-background/95 backdrop-blur")
    .children(
      h.div.class("year-row-label sticky left-0 z-10 bg-background"),
      h.div
        .class("grid min-w-0 flex-1")
        .style({ gridTemplateColumns: DAY_COLUMNS })
        .children(
          Array.from({ length: ROW_COLUMNS }, (_, index) =>
            h.span
              .class("year-grid-text-micro self-center pl-1.5 text-muted-foreground select-none")
              .children(WEEKDAYS[index % 7] ?? ""),
          ),
        ),
    );

const rowCell = (
  model: Model,
  month: GridMonth,
  day: number,
  offset: number,
  hidden: number,
  h: Builder,
) => {
  const date = toDateInputValue(new Date(month.year, month.month, day));
  const isFocused = model.date === date;
  const isToday = model.today === date;
  return h.div
    .key(`day-${day}`)
    .id(cellDomId(month.year, month.month, day))
    .attr("data-day-cell-frame", String(day))
    .attr("aria-current", isFocused && model.details ? "true" : undefined)
    .attr("data-focused-day", isFocused ? "" : undefined)
    .style({ gridColumn: `${offset + day} / ${offset + day + 1}` })
    .class(
      cn(
        "year-row-cell relative min-w-0 border-l border-border/50",
        isWeekend(month.year, month.month, day) && "bg-muted/60 dark:bg-muted/35",
        isToday && "bg-[var(--accent-brand)]/5",
        isFocused && "bg-[var(--accent-brand)]/12",
      ),
    )
    .on("click", Message.ClickedDate({ date }))
    .children(
      h.span
        .class(
          cn(
            "year-row-date year-grid-day-number pointer-events-none absolute top-0.5 left-px rounded-[4px] px-px py-[3px] text-muted-foreground select-none",
            isFocused && "text-foreground",
            isToday && "bg-[var(--accent-brand-text)] font-semibold text-background",
          ),
        )
        .attr("aria-hidden", "true")
        .children(String(day)),
      hidden > 0 &&
        h.span
          .class(
            "year-row-more pointer-events-none absolute top-[5px] right-0 text-foreground select-none",
          )
          .attr("data-hidden-events", String(hidden))
          .attr("aria-hidden", "true")
          .children("+", h.span.class("year-row-more-count").children(String(hidden))),
    );
};

export const monthRow = (model: Model, month: GridMonth, h: Builder) => {
  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
  const offset = rowOffset(month.year, month.month);
  const focusedDay = dayOf(model.date, month);
  const isPreview = month.year !== model.year;
  const { placements, hidden } = rowLayout(month.segments, ROW_COLUMNS - offset, titleDays(model));
  return h.div
    .key(`month-${month.column}`)
    .class(
      cn(
        "year-row flex border-b border-border/60",
        isPreview && month.month === 0 && "border-t-2 border-t-foreground/40",
      ),
    )
    .children(
      h.div
        .attr("data-month-header", String(month.column))
        .class(
          cn(
            "year-row-label sticky left-0 z-20 flex flex-col bg-background pt-0.5 text-sm font-semibold tracking-tight",
            dayOf(model.today, month) !== null && "text-[var(--accent-brand-text)]",
          ),
        )
        .children(
          monthName(month.month).slice(0, 3),
          isPreview &&
            h.span
              .class("text-[11px] font-medium text-muted-foreground tabular-nums")
              .children(String(month.year)),
        ),
      h.div
        .attr("data-month-column", String(month.column))
        .class("relative h-full min-w-0 flex-1")
        // A chip dropped on the row moves its event to the day under the pointer.
        .dropTarget({ accepts: [EVENT_DRAG_TYPE], dropEffect: "move" })
        .on("drop", ({ data, x, width }) => {
          const key = data[EVENT_DRAG_TYPE];
          const day = dayAtRowPosition(x, width, offset, daysInMonth);
          return key && day !== null
            ? Message.DroppedEvent({
                key,
                date: toDateInputValue(new Date(month.year, month.month, day)),
              })
            : undefined;
        })
        .children(
          h.div
            .class("absolute inset-0 grid")
            .style({ gridTemplateColumns: DAY_COLUMNS })
            .children(
              Array.from({ length: daysInMonth }, (_, index) =>
                rowCell(model, month, index + 1, offset, hidden.get(index + 1) ?? 0, h),
              ),
            ),
          h.div
            .class("pointer-events-none absolute inset-0 grid")
            .style({
              gridTemplateColumns: DAY_COLUMNS,
              gridTemplateRows: `var(--row-date-height) repeat(${ROW_LINES}, var(--row-line-height))`,
            })
            .children(
              placements.flatMap((placement) => {
                const event = model.events.find((item) => eventKey(item) === placement.segment.id);
                return event ? [rowEventChip(model, placement, offset, event, h)] : [];
              }),
              // Above the chips, which would hide an outline on the cell.
              focusedDay !== null &&
                h.div
                  .key("focused-day")
                  .class(
                    "pointer-events-none z-10 rounded-[3px] ring-2 ring-[var(--accent-brand)] ring-inset",
                  )
                  .style({
                    gridColumn: `${offset + focusedDay} / ${offset + focusedDay + 1}`,
                    gridRow: "1 / -1",
                  })
                  .attr("aria-hidden", "true"),
            ),
        ),
    );
};
