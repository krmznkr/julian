import { isWeekend, toDateInputValue } from "@julian/domain";
import { cellDomId } from "@/year-view/year-grid-keyboard";
import {
  ROW_COLUMNS,
  ROW_LINES,
  dayAtRowPosition,
  rowLayout,
  rowOffset,
} from "@/year-view/month-row-layout";
import { cn } from "@/lib/utils";
import { Message, type Model } from "./model";
import type { GridMonth } from "./timeline";
import { monthName, type Builder } from "./html";
import { EVENT_DRAG_TYPE, compactTitle, rowEventChip } from "./event-chip";

// A month as a row: days run left to right, and weekends line up down the year.

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_COLUMNS = `repeat(${ROW_COLUMNS}, minmax(0, 1fr))`;
// About how many days a title needs, so it reserves no more space than it uses.
// Only an estimate: text that is wider still ends in an ellipsis.
const ROW_CHROME_WIDTH = 100;
const CHARACTER_WIDTH = 5.8;
/** The estimated width of a day, which every row's title estimates share. */
export const rowDayWidth = (model: Pick<Model, "width">) =>
  Math.max(26, (model.width - ROW_CHROME_WIDTH) / ROW_COLUMNS);

export const weekdayHeader = (h: Builder) =>
  h.div
    .attr("data-year-grid-header", "")
    .attr("aria-hidden", "true")
    .class("year-row-header sticky top-0 z-30 flex bg-background")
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
  month: GridMonth,
  day: number,
  offset: number,
  hidden: number,
  state: { readonly isFocused: boolean; readonly isOpen: boolean; readonly isToday: boolean },
  h: Builder,
) => {
  const { isFocused, isOpen, isToday } = state;
  const date = toDateInputValue(new Date(month.year, month.month, day));
  return h.div
    .key(`day-${day}`)
    .id(cellDomId(month.year, month.month, day))
    .attr("data-day-cell-frame", String(day))
    .attr("aria-current", isOpen ? "true" : undefined)
    .attr("data-focused-day", isFocused ? "" : undefined)
    .style({ gridColumn: `${offset + day} / ${offset + day + 1}` })
    .class(
      cn(
        // Hundreds of days are mounted while scrolling, and positioning each one and
        // its date costs more per frame than the rest of the grid together.
        "min-w-0 border-l border-border/50",
        hidden > 0 && "relative",
        isWeekend(month.year, month.month, day) && "bg-muted/60 dark:bg-muted/35",
        isToday && "bg-[var(--accent-brand)]/5",
        isFocused && "bg-[var(--accent-brand)]/12",
      ),
    )
    .on("click", ({ shift }) =>
      shift ? Message.SelectedThrough({ date }) : Message.ClickedDate({ date }),
    )
    .children(
      h.span
        .class(
          cn(
            "year-row-date year-grid-day-number pointer-events-none mt-0.5 ml-px block w-fit rounded-[4px] px-px py-[3px] text-muted-foreground select-none",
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

/**
 * One month. Rendered through `h.lazy`, so it takes values that keep their
 * identity while the row looks the same, never the whole Model.
 */
export const monthRow = (
  h: Builder,
  column: number,
  month: GridMonth,
  focusedDay: number | null,
  firstSelected: number | null,
  lastSelected: number | null,
  isOpen: boolean,
  todayDay: number | null,
  dayWidth: number,
  calendars: Model["calendars"],
  query: string,
) => {
  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
  const offset = rowOffset(month.year, month.month);
  const { placements, hidden } = rowLayout(month.segments, ROW_COLUMNS - offset, (title) =>
    Math.ceil((compactTitle(title).length * CHARACTER_WIDTH + 14) / dayWidth),
  );
  return h.div
    .key(`month-${column}`)
    .class(
      cn(
        "year-row flex border-b border-border/60",
        month.month === 0 && "border-t-2 border-t-foreground/40",
      ),
    )
    .style({ "--column": String(column) })
    .children(
      h.div
        .attr("data-month-header", `${month.year}-${month.month}`)
        .class(
          cn(
            "year-row-label sticky left-0 z-20 flex flex-col bg-background pt-0.5 text-sm font-semibold tracking-tight",
            todayDay !== null && "text-[var(--accent-brand-text)]",
          ),
        )
        .children(
          monthName(month.month).slice(0, 3),
          month.month === 0 &&
            h.span
              .class("text-[11px] font-medium text-muted-foreground tabular-nums")
              .children(String(month.year)),
        ),
      h.div
        .attr("data-month-column", `${month.year}-${month.month}`)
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
                rowCell(
                  month,
                  index + 1,
                  offset,
                  hidden.get(index + 1) ?? 0,
                  {
                    isFocused: focusedDay === index + 1,
                    isOpen: isOpen && focusedDay === index + 1,
                    isToday: todayDay === index + 1,
                  },
                  h,
                ),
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
                const event = month.events.get(placement.segment.id);
                return event
                  ? [rowEventChip({ calendars, query }, placement, offset, event, h)]
                  : [];
              }),
              firstSelected !== null &&
                lastSelected !== null &&
                h.div
                  .key("selected-days")
                  .attr("data-selected-days", `${firstSelected}-${lastSelected}`)
                  .class(
                    "pointer-events-none z-10 rounded-[3px] bg-[var(--accent-brand)]/15 ring-1 ring-[var(--accent-brand)] ring-inset",
                  )
                  .style({
                    gridColumn: `${offset + firstSelected} / ${offset + lastSelected + 1}`,
                    gridRow: "1 / -1",
                  })
                  .attr("aria-hidden", "true"),
              // Above the chips, which would hide an outline on the cell.
              focusedDay !== null &&
                h.div
                  .key("focused-day")
                  .class(
                    "year-active-day pointer-events-none z-10 rounded-[3px] ring-2 ring-[var(--accent-brand)] ring-inset",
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
