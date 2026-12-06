import { ChevronLeft, ChevronRight } from "lucide";
import {
  buildTimelineRows,
  columnMonth,
  dateFromDayIndex,
  dayIndexInYear,
  startOfColumn,
  eventCalendarSpanDays,
  formatDateRange,
  parseDateInput,
  shiftTimelineWindow,
  TASKS_CALENDAR_ID,
  TIMELINE_ZOOMS,
  type TimelineBar,
  type TimelineZoom,
} from "@julian/domain";
import {
  formatTimelineRange,
  timelineDayWidth,
  timelineLabelMode,
  timelineLabelPx,
  timelineLabelWidth,
  timelineReserveDays,
} from "@/year-view/timeline-layout";
import { cn } from "@/lib/utils";
import { Message, timelineColumns, timelineEnd, visibleEvents, type Model } from "./model";
import { act, highlighted, monthName, type Builder } from "./html";
import { icon } from "./icons";
import { TimelineBar as TimelineBarRef, TimelineScroller } from "./refs";

const LANE_HEIGHT = 28;
const ROW_PADDING = 8;
const BAR_HEIGHT = LANE_HEIGHT - 6;
// The desktop sidebar (w-72) and its right border.
const SIDEBAR_WIDTH = 289;
const WEEKDAY_FORMAT = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const DAY_FORMAT_SHORT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const ZOOM_LABELS: Readonly<Record<TimelineZoom, string>> = {
  week: "Week",
  month: "Month",
  quarter: "Quarter",
  year: "Year",
};

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] touch-manipulation";
const GHOST_ICON_SM = `${BUTTON_BASE} hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50 size-11 md:size-8`;
const OUTLINE_SM = `${BUTTON_BASE} border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 h-9 gap-1.5 has-[>svg]:px-2.5 min-h-[44px] md:h-8 md:min-h-0`;

/** `n` days as a CSS length, so print can rescale the whole timeline through `--day-w`. */
const dayCalc = (days: number, extraPx = 0) =>
  extraPx === 0 ? `calc(var(--day-w) * ${days})` : `calc(var(--day-w) * ${days} + ${extraPx}px)`;

/** Black or white, whichever reads better on a `#rrggbb` fill. */
export const readableTextOn = (hex: string) => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return "#ffffff";
  const value = Number.parseInt(match[1] ?? "000000", 16);
  const channel = (shift: number) => {
    const c = ((value >> shift) & 0xff) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? "#ffffff" : "#111111";
};

const toolbar = (model: Model, rangeLabel: string, h: Builder) =>
  h.div
    .class(
      "flex flex-wrap items-center gap-2 border-b border-border/40 px-3 py-2 md:px-6 print:hidden",
    )
    .children(
      h.div.class("flex items-center gap-1").children(
        h.button
          .attr("type", "button")
          .class(GHOST_ICON_SM)
          .attr("aria-label", `Previous ${model.zoom}`)
          .attr("aria-keyshortcuts", "BracketLeft")
          .on("click", act("previous-window"))
          .children(icon(h, ChevronLeft, "size-4")),
        h.button
          .attr("type", "button")
          .class(GHOST_ICON_SM)
          .attr("aria-label", `Next ${model.zoom}`)
          .attr("aria-keyshortcuts", "BracketRight")
          .on("click", act("next-window"))
          .children(icon(h, ChevronRight, "size-4")),
        h.button
          .attr("type", "button")
          .class(cn(OUTLINE_SM, "ml-1 px-3 md:hidden"))
          .on("click", act("today"))
          .children("Today"),
      ),
      h.h2
        .class("min-w-0 flex-1 truncate text-sm font-semibold tabular-nums md:text-base")
        .attr("aria-live", "polite")
        .attr("data-testid", "timeline-range")
        .children(rangeLabel),
      h.div
        .attr("role", "group")
        .attr("aria-label", "Zoom")
        .class("flex items-center rounded-lg border border-border/60 bg-muted/30 p-0.5")
        .children(
          TIMELINE_ZOOMS.map((zoom) =>
            h.button
              .attr("type", "button")
              .attr("aria-pressed", `${model.zoom === zoom}`)
              .on("click", Message.ChangedZoom({ zoom }))
              .class(
                cn(
                  "h-8 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:px-3",
                  model.zoom === zoom && "bg-background text-foreground shadow-sm",
                ),
              )
              .children(ZOOM_LABELS[zoom]),
          ),
        ),
    );

const columnStarts = (year: number, columns: number) =>
  Array.from({ length: columns }, (_, column) => ({
    ...columnMonth(year, column),
    index: dayIndexInYear(startOfColumn(year, column), year),
  }));

/** Month names, then day numbers or week ticks when there is room for them. */
const header = (
  year: number,
  columns: number,
  dayWidth: number,
  todayIndex: number | null,
  compact: boolean,
  h: Builder,
) => {
  const days = Array.from(
    { length: dayIndexInYear(startOfColumn(year, columns), year) },
    (_, index) => dateFromDayIndex(year, index),
  );
  const showDays = dayWidth >= 18;
  const showWeeks = !showDays && dayWidth * 7 >= 22;
  const months = columnStarts(year, columns).map(({ year: monthYear, month, index }) => {
    const name = monthName(month);
    const length = new Date(monthYear, month + 1, 0).getDate();
    return h.div
      .class("absolute top-0 h-full border-l border-foreground/25")
      .style({ left: dayCalc(index), width: dayCalc(length) })
      .children(
        h.span
          .class(
            "timeline-sticky-label sticky inline-block truncate px-1.5 pt-1 text-xs font-semibold text-foreground",
          )
          .children(
            `${dayWidth * length >= 96 ? name : name.slice(0, 3)}${dayWidth * length >= 120 || monthYear !== year ? ` ${monthYear}` : ""}`,
          ),
      );
  });
  const dayLabels = showDays
    ? days.map((date, index) =>
        h.span
          .class(
            cn(
              "timeline-day-label absolute bottom-0 flex h-8 flex-col items-center justify-center text-[11px] leading-none tabular-nums text-muted-foreground",
              (date.getDay() === 0 || date.getDay() === 6) && "text-muted-foreground/70",
              index === todayIndex && "invisible",
            ),
          )
          .style({ left: dayCalc(index), width: dayCalc(1) })
          .children(
            h.span
              .class("text-[9px] font-medium uppercase tracking-wide")
              .children(
                dayWidth >= 40
                  ? WEEKDAY_FORMAT.format(date)
                  : WEEKDAY_FORMAT.format(date).slice(0, 2),
              ),
            h.span.class("mt-0.5").children(String(date.getDate())),
          ),
      )
    : [];
  const weekLabels = showWeeks
    ? days.flatMap((date, index) =>
        date.getDay() === 1
          ? [
              h.span
                .class(
                  "timeline-day-label absolute bottom-0 h-6 border-l border-border/40 pl-1 pt-1 text-[11px] tabular-nums text-muted-foreground",
                )
                .style({ left: dayCalc(index) })
                .children(String(date.getDate())),
            ]
          : [],
      )
    : [];
  return h.div
    .class("timeline-header sticky top-0 z-20 flex border-b border-border/60 bg-background")
    .attr("aria-hidden", "true")
    .children(
      !compact &&
        h.div
          .class(
            "timeline-label-col sticky left-0 z-10 flex shrink-0 items-end border-r border-border/60 bg-background px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground",
          )
          .children("Calendars"),
      h.div
        .class(cn("timeline-track relative shrink-0", showDays ? "h-14" : "h-12"))
        // RevealTimeline reads the day width from the first track.
        .style({ "--day-width": `${dayWidth}px` })
        .children(
          months,
          dayLabels,
          weekLabels,
          todayIndex !== null &&
            h.span
              .class(
                "timeline-today-chip absolute bottom-0.5 z-10 -translate-x-1/2 rounded-full bg-[var(--accent-brand-text)] px-1.5 py-px text-[11px] font-semibold tabular-nums leading-4 text-background",
              )
              .style({ left: dayCalc(todayIndex + 0.5) })
              .children(DAY_FORMAT_SHORT.format(dateFromDayIndex(year, todayIndex))),
        ),
    );
};

const gridLines = (
  year: number,
  columns: number,
  dayWidth: number,
  todayIndex: number | null,
  h: Builder,
) => {
  const saturdayIndex = (6 - new Date(year, 0, 1).getDay() + 7) % 7;
  const showDayLines = dayWidth >= 8;
  return h.div
    .attr("aria-hidden", "true")
    .class("timeline-grid pointer-events-none absolute inset-y-0")
    .style({
      left: "var(--label-w)",
      width: dayCalc(dayIndexInYear(startOfColumn(year, columns), year)),
      backgroundImage:
        showDayLines &&
        [
          "linear-gradient(to right, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px)",
          "linear-gradient(to right, color-mix(in oklab, var(--muted) 70%, transparent) calc(var(--day-w) * 2), transparent 0)",
        ].join(", "),
      backgroundSize: showDayLines && `var(--day-w) 100%, ${dayCalc(7)} 100%`,
      backgroundPosition: showDayLines && `0 0, ${dayCalc(saturdayIndex)} 0`,
    })
    .children(
      columnStarts(year, columns).map(({ index }) =>
        h.span.class("absolute inset-y-0 w-px bg-foreground/25").style({ left: dayCalc(index) }),
      ),
      todayIndex !== null &&
        h.span
          .class("absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--accent-brand)]")
          .style({ left: dayCalc(todayIndex + 0.5) })
          .attr("data-testid", "timeline-today"),
    );
};

const barView = (
  model: Model,
  bar: TimelineBar,
  calendarName: string,
  calendarColor: string | undefined,
  dayWidth: number,
  tabbable: boolean,
  h: Builder,
) => {
  const { event } = bar;
  const span = bar.endIndex - bar.startIndex + 1;
  const top = ROW_PADDING / 2 + bar.lane * LANE_HEIGHT;
  const color =
    event.calendarColor ??
    calendarColor ??
    (event.calendarId === TASKS_CALENDAR_ID ? "#8b5cf6" : "#6b7280");
  const labelMode = timelineLabelMode(span * dayWidth, event.title);
  const offscreen = bar.endIndex < model.timelineStart;
  return [
    h.button
      .ref(TimelineBarRef.at(bar.key))
      .attr("type", "button")
      .attr("tabindex", tabbable ? "0" : "-1")
      .attr("data-timeline-key", bar.key)
      .attr("data-event-chip", "true")
      .attr("aria-label", `${event.title}, ${formatDateRange(event)}, ${calendarName}`)
      .attr("title", `${event.title} · ${formatDateRange(event)}`)
      .on("focus", Message.SelectedEvent({ key: bar.key }))
      .on("click", Message.ClickedEvent({ key: bar.key }))
      .class(
        cn(
          "timeline-bar absolute flex items-center overflow-clip rounded px-1.5 text-left text-xs font-medium shadow-[0_0_0_1px_var(--background)] transition-[filter] hover:brightness-110 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
          bar.continuesBefore && "rounded-l-none",
          bar.continuesAfter && "rounded-r-none",
        ),
      )
      .style({
        "--event-accent-color": color,
        top: `${top}px`,
        height: `${BAR_HEIGHT}px`,
        left: dayCalc(bar.startIndex, 2),
        width: `max(${dayCalc(span, -4)}, 6px)`,
        background: color,
        color: readableTextOn(color),
      })
      .children(
        labelMode === "inside" &&
          h.span
            .class("timeline-bar-title sticky truncate")
            .children(bar.continuesBefore && "← ", highlighted(event.title, model, h)),
      ),
    labelMode === "outside" &&
      !offscreen &&
      h.span
        .attr("aria-hidden", "true")
        .class(
          "timeline-outside-label pointer-events-none absolute flex items-center truncate pl-1.5 text-xs text-foreground/80",
        )
        .style({
          top: `${top}px`,
          height: `${BAR_HEIGHT}px`,
          left: `max(${dayCalc(bar.endIndex + 1)}, ${dayCalc(bar.startIndex, 7)})`,
          maxWidth: `${timelineLabelPx(event.title)}px`,
        })
        .children(event.title),
  ];
};

const rowView = (
  model: Model,
  row: ReturnType<typeof buildTimelineRows>[number],
  compact: boolean,
  dayWidth: number,
  tabStopKey: string | undefined,
  h: Builder,
) => {
  const calendar = model.calendars.find((item) => item.id === row.calendarId);
  const name = calendar?.summary ?? row.calendarId;
  const labelId = `timeline-row-${row.calendarId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  return h.div
    .attr("role", "group")
    .attr("aria-labelledby", labelId)
    .class(cn("flex border-b border-border/50", compact && "flex-col"))
    .children(
      h.div
        .class(
          cn(
            "sticky left-0 z-10 flex items-start gap-2 bg-background",
            compact
              ? "w-fit px-3 pt-1.5"
              : "timeline-label-col shrink-0 border-r border-border/60 px-3 py-2",
          ),
        )
        .children(
          h.span
            .attr("aria-hidden", "true")
            .class("mt-1 size-2.5 shrink-0 rounded-full")
            .style({ background: calendar?.backgroundColor ?? "#6b7280" }),
          h.span
            .class(cn("min-w-0", compact && "flex items-baseline gap-2"))
            .children(
              h.span.id(labelId).class("block truncate text-xs font-medium").children(name),
              h.span
                .class("block text-[11px] text-muted-foreground")
                .children(row.bars.length === 1 ? "1 event" : `${row.bars.length} events`),
            ),
        ),
      h.div
        .class("timeline-track relative shrink-0")
        .style({ height: `${row.lanes * LANE_HEIGHT + ROW_PADDING}px` })
        .children(
          row.bars.flatMap((bar) =>
            barView(
              model,
              bar,
              name,
              calendar?.backgroundColor ?? undefined,
              dayWidth,
              bar.key === tabStopKey,
              h,
            ),
          ),
        ),
    );
};

export const timelineView = (model: Model, h: Builder) => {
  const viewportWidth = Math.max(
    320,
    model.width - (model.width >= 768 && !model.sidebarCollapsed ? SIDEBAR_WIDTH : 0),
  );
  const columns = timelineColumns(model);
  const end = timelineEnd(model);
  const totalDays = dayIndexInYear(end, model.year);
  const labelWidth = timelineLabelWidth(viewportWidth);
  // Phones have no room for a name column; each row names its calendar above its bars.
  const compact = labelWidth === 0;
  const dayWidth = timelineDayWidth(viewportWidth, model.zoom, model.year);
  const today = parseDateInput(model.today);
  const todayDay = dayIndexInYear(today, model.year);
  const todayIndex = todayDay >= 0 && todayDay < totalDays ? todayDay : null;
  const rows = buildTimelineRows(
    visibleEvents(model),
    model.calendars
      .map((calendar) => calendar.id)
      .filter((id) => model.selectedCalendarIds.includes(id)),
    model.year,
    (event) => timelineReserveDays(event.title, eventCalendarSpanDays(event), dayWidth),
    end,
  );
  const start = model.timelineStart;
  const last = Math.min(
    totalDays - 1,
    dayIndexInYear(
      shiftTimelineWindow(model.zoom, dateFromDayIndex(model.year, start), 1),
      model.year,
    ) - 1,
  );
  const rangeLabel = formatTimelineRange(model.year, start, last);
  const bars = rows.flatMap((row) => row.bars);
  const tabStopKey =
    model.timelineKey !== null && bars.some((bar) => bar.key === model.timelineKey)
      ? model.timelineKey
      : (bars.find((bar) => bar.endIndex >= start) ?? bars[0])?.key;

  return h.section
    .attr("aria-label", `Timeline for ${model.year}`)
    .class("flex h-full min-h-0 flex-col")
    .children(
      toolbar(model, rangeLabel, h),
      h.div
        .attr("data-timeline-root", "")
        .id("timeline-scroller")
        .ref(TimelineScroller)
        .attr("role", "group")
        .class(
          "timeline-scroll scroll-guard-x relative min-h-0 flex-1 overflow-auto scrollbar-minimal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50",
        )
        .attr("tabindex", "0")
        .attr("aria-label", `Timeline, ${rangeLabel}`)
        .attr(
          "aria-keyshortcuts",
          "ArrowUp ArrowDown ArrowLeft ArrowRight Home End BracketLeft BracketRight Plus Minus N E M QuestionMark",
        )
        .children(
          h.div
            .class("timeline-canvas relative w-max min-w-full")
            .style({
              "--day-w": `${dayWidth}px`,
              "--label-w": `${labelWidth}px`,
              "--timeline-days": String(totalDays),
            })
            .children(
              header(model.year, columns, dayWidth, todayIndex, compact, h),
              h.div
                .class("relative")
                .children(
                  gridLines(model.year, columns, dayWidth, todayIndex, h),
                  rows.length === 0
                    ? h.p
                        .class("sticky left-0 px-6 py-10 text-sm text-muted-foreground")
                        .children(
                          "No calendars selected. Choose calendars in the sidebar to see them here.",
                        )
                    : rows.map((row) => rowView(model, row, compact, dayWidth, tabStopKey, h)),
                ),
            ),
        ),
    );
};
