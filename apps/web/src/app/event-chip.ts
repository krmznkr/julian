import {
  coversWholeDays,
  eventCalendarSpanDays,
  formatDateRange,
  formatTimeRange,
  type EventSegment,
} from "@julian/domain";
import { FileText } from "lucide";
import { cn } from "@/lib/utils";
import type { ChipPlacement } from "@/year-view/month-grid-layout";
import type { RowPlacement } from "@/year-view/month-row-layout";
import { icon } from "./icons";
import { Message, canModify, type Event, type Model } from "./model";
import type { Builder } from "./html";

/** What a chip needs beyond its event. */
type ChipContext = Pick<Model, "calendars" | "query">;

// Pixels each event running underneath indents a chip by, up to a limit that
// leaves room for a title in the narrowest column.
const INDENT = 8;
const MAX_INDENTS = 6;

const highlightParts = (title: string, query: string) => {
  const needle = query.trim().toLocaleLowerCase();
  const step = (from: number): readonly { readonly text: string; readonly match: boolean }[] => {
    const at = needle ? title.toLocaleLowerCase().indexOf(needle, from) : -1;
    if (at < 0) return from < title.length ? [{ text: title.slice(from), match: false }] : [];
    const end = at + needle.length;
    return [
      ...(at > from ? [{ text: title.slice(from, at), match: false }] : []),
      { text: title.slice(at, end), match: true },
      ...step(end),
    ];
  };
  return step(0);
};

const highlightedText = (text: string, model: ChipContext, h: Builder) =>
  highlightParts(text, model.query).map((part) =>
    part.match
      ? h.mark
          .class("rounded-sm bg-yellow-300/80 px-px text-inherit dark:bg-yellow-500/60")
          .children(part.text)
      : part.text,
  );

export const compactTitle = (title: string) =>
  title.replace(/^\[[^\]]+\]\s*/, "").trim() || title.trim();

/** The drag type a chip carries its event key under, which the month columns accept. */
export const EVENT_DRAG_TYPE = "application/x-julian-event";

/** The line under a multi-day title: its times, or its length when it fills whole days. */
const chipMeta = (event: Event) => {
  const days = eventCalendarSpanDays(event);
  return !coversWholeDays(event) ? formatTimeRange(event) : days > 1 ? `${days} days` : null;
};

const chipColor = (model: ChipContext, segment: EventSegment) =>
  segment.calendarColor ??
  model.calendars.find((calendar) => calendar.id === segment.calendarId)?.backgroundColor ??
  "#6b7280";

/** The button every chip is: its key, tooltip and click, whatever the layout. */
const chipButton = (segment: EventSegment, event: Event, h: Builder) =>
  h.button
    .key(segment.id)
    .attr("type", "button")
    .attr("tabindex", "-1")
    .attr("title", `${event.title} · ${formatDateRange(event)} · ${formatTimeRange(event)}`)
    .attr("data-event-chip", "true")
    .attr("data-event-key", segment.id)
    .on("click", Message.ClickedEvent({ key: segment.id }));

// Writable all-day events can be dragged onto another day of the grid.
const isDraggable = (model: ChipContext, event: Event) => event.allDay && canModify(model, event);

export const eventChip = (
  model: ChipContext,
  placement: ChipPlacement,
  event: Event,
  h: Builder,
) => {
  const { segment, depth, index, count, freeRows } = placement;
  const indent = Math.min(depth, MAX_INDENTS) * INDENT;
  const meta = freeRows > 1 ? chipMeta(event) : null;
  const overlapped = count - index;
  const title = `${segment.isFirstSegment === false ? "↑ " : ""}${segment.title}${segment.isLastSegment === false ? " ↓" : ""}`;
  const chip = chipButton(segment, event, h)
    .class(
      cn(
        "calendar-event",
        "border-l-[3px] border-[var(--event-accent-color)] bg-[color-mix(in_srgb,var(--event-accent-color)_16%,var(--background))] text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--event-accent-color)_18%,transparent)] transition-[background-color] hover:bg-[color-mix(in_srgb,var(--event-accent-color)_26%,var(--background))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-[color-mix(in_srgb,var(--event-accent-color)_24%,var(--background))] dark:hover:bg-[color-mix(in_srgb,var(--event-accent-color)_34%,var(--background))]",
        "event-bar group pointer-events-auto relative my-px flex min-h-0 min-w-0 cursor-pointer touch-none flex-col overflow-hidden rounded-[5px] px-1.5 py-1 text-left text-xs font-medium focus-visible:ring-ring/60",
        // A gap in the page color separates a chip from the one it lies on.
        (depth > 0 || index > 0) && "outline-1 outline-background",
        segment.isFirstSegment === false && "rounded-t-none",
        segment.isLastSegment === false && "rounded-b-none",
      ),
    )
    .style({
      "--event-accent-color": chipColor(model, segment),
      gridRow: `${segment.startDay} / ${segment.endDay + 1}`,
      gridColumn: "1 / 2",
      marginLeft: `calc(${indent}px + (100% - ${indent}px) * ${index / count})`,
    })
    .children(
      h.span
        .class(
          cn(
            "event-bar-title min-w-0 text-xs leading-[20px]",
            freeRows > 2 ? "line-clamp-2" : "truncate",
          ),
        )
        // Same-day events cover the right of this one, so its title stops there.
        .style({ maxWidth: overlapped > 1 && `${100 / overlapped}%` })
        .children(highlightedText(compactTitle(title), model, h)),
      meta &&
        h.span
          .class("event-bar-meta truncate text-[10px] font-normal text-foreground/75")
          .style({ maxWidth: overlapped > 1 && `${100 / overlapped}%` })
          .children(meta),
      event.description &&
        h.span
          .class("absolute right-2 bottom-1.5 opacity-0 transition-opacity group-hover:opacity-60")
          .attr("aria-label", "Has description")
          .attr("title", "Has description")
          .children(icon(h, FileText, "h-3 w-3 text-muted-foreground")),
    );
  return isDraggable(model, event)
    ? chip.draggable({ [EVENT_DRAG_TYPE]: segment.id }, { effectAllowed: "move" })
    : chip;
};

/**
 * An event in a month row: a tinted bar over its own days, with the title
 * running on over the free days after it.
 */
export const rowEventChip = (
  model: ChipContext,
  placement: RowPlacement,
  offset: number,
  event: Event,
  h: Builder,
) => {
  const { segment, line, reach, titleReach } = placement;
  const continued = segment.isFirstSegment === false;
  const continues = segment.isLastSegment === false;
  const days = segment.endDay - segment.startDay + 1;
  const span = reach - segment.startDay + 1;
  const chip = chipButton(segment, event, h)
    .class(
      "calendar-event group pointer-events-auto relative mx-px flex min-w-0 cursor-pointer touch-none items-center overflow-hidden rounded-[3px] text-left focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
    )
    .style({
      "--event-accent-color": chipColor(model, segment),
      gridRow: `${line + 2} / ${line + 3}`,
      gridColumn: `${offset + segment.startDay} / ${offset + reach + 1}`,
    })
    .children(
      h.span
        .attr("aria-hidden", "true")
        .class(
          cn(
            "absolute inset-y-[0.5px] left-0 rounded-[3px] border-l-[3px] border-[var(--event-accent-color)] bg-[color-mix(in_srgb,var(--event-accent-color)_20%,var(--background))] group-hover:bg-[color-mix(in_srgb,var(--event-accent-color)_32%,var(--background))] dark:bg-[color-mix(in_srgb,var(--event-accent-color)_42%,var(--background))] dark:group-hover:bg-[color-mix(in_srgb,var(--event-accent-color)_54%,var(--background))]",
            continued && "rounded-l-none border-l-0",
            continues && "rounded-r-none",
          ),
        )
        .style({ width: `${(days / span) * 100}%` }),
      h.span
        .class(
          "year-row-title relative min-w-0 truncate pr-1 pl-[7px] font-medium text-foreground group-hover:underline",
        )
        .style({ maxWidth: `${((titleReach - segment.startDay + 1) / span) * 100}%` })
        .children(
          highlightedText(
            `${continued ? "← " : ""}${compactTitle(segment.title)}${continues ? " →" : ""}`,
            model,
            h,
          ),
        ),
    );
  return isDraggable(model, event)
    ? chip.draggable({ [EVENT_DRAG_TYPE]: segment.id }, { effectAllowed: "move" })
    : chip;
};
