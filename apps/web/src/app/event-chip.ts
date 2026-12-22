import {
  coversWholeDays,
  eventCalendarSpanDays,
  formatDateRange,
  formatTimeRange,
} from "@julian/domain";
import { FileText } from "lucide";
import { cn } from "@/lib/utils";
import type { ChipPlacement } from "@/year-view/month-grid-layout";
import { icon } from "./icons";
import { Message, canModify, type Event, type Model } from "./model";
import type { Builder } from "./html";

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

const highlightedText = (text: string, model: Model, h: Builder) =>
  highlightParts(text, model.query).map((part) =>
    part.match
      ? h.mark
          .class("rounded-sm bg-yellow-300/80 px-px text-inherit dark:bg-yellow-500/60")
          .children(part.text)
      : part.text,
  );

const compactTitle = (title: string) => title.replace(/^\[[^\]]+\]\s*/, "").trim() || title.trim();

/** The drag type a chip carries its event key under, which the month columns accept. */
export const EVENT_DRAG_TYPE = "application/x-julian-event";

/** The line under a multi-day title: its times, or its length when it fills whole days. */
const chipMeta = (event: Event) => {
  const days = eventCalendarSpanDays(event);
  return !coversWholeDays(event) ? formatTimeRange(event) : days > 1 ? `${days} days` : null;
};

export const eventChip = (model: Model, placement: ChipPlacement, event: Event, h: Builder) => {
  const { segment, depth, index, count, freeRows } = placement;
  const indent = Math.min(depth, MAX_INDENTS) * INDENT;
  const meta = freeRows > 1 ? chipMeta(event) : null;
  const overlapped = count - index;
  const color =
    segment.calendarColor ??
    model.calendars.find((calendar) => calendar.id === event.calendarId)?.backgroundColor ??
    "#6b7280";
  const title = `${segment.isFirstSegment === false ? "↑ " : ""}${segment.title}${segment.isLastSegment === false ? " ↓" : ""}`;
  const chip = h.button
    .key(segment.id)
    .attr("type", "button")
    .attr("tabindex", "-1")
    .attr("title", `${event.title} · ${formatDateRange(event)} · ${formatTimeRange(event)}`)
    .attr("data-event-chip", "true")
    .attr("data-event-key", segment.id)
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
      "--event-accent-color": color,
      gridRow: `${segment.startDay} / ${segment.endDay + 1}`,
      gridColumn: "1 / 2",
      marginLeft: `calc(${indent}px + (100% - ${indent}px) * ${index / count})`,
    })
    .on("click", Message.ClickedEvent({ key: segment.id }))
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
  // Writable all-day events can be dragged onto another day of the grid.
  return event.allDay && canModify(model, event)
    ? chip.draggable({ [EVENT_DRAG_TYPE]: segment.id }, { effectAllowed: "move" })
    : chip;
};
