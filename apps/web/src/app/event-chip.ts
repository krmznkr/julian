import {
  eventCalendarSpanDays,
  formatDateRange,
  formatTimeRange,
  type EventSegment,
} from "@julian/domain";
import { FileText } from "lucide";
import { cn } from "@/lib/utils";
import { icon } from "./icons";
import { Message, canModify, type Event, type Model } from "./model";
import type { Builder } from "./html";

export type RenderMode = "full" | "compact" | "micro";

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

export const eventChip = (
  model: Model,
  segment: EventSegment,
  event: Event,
  options: {
    readonly lane: number;
    readonly laneCount: number;
    readonly fullWidth: boolean;
    readonly displayMode: RenderMode;
  },
  h: Builder,
) => {
  const { lane, laneCount, fullWidth, displayMode } = options;
  const isSingleDay = segment.startDay === segment.endDay;
  const dense = laneCount > 3;
  const laneProgress = dense ? (lane - 1) / Math.max(1, laneCount - 1) : 0;
  const totalEventDays = event.allDay ? eventCalendarSpanDays(event) : 0;
  const metaLine = [
    ...(isSingleDay ? [] : [`${segment.startDay}–${segment.endDay}`]),
    ...(totalEventDays > 1 ? [`${totalEventDays} days`] : []),
  ].join(" · ");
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
        "event-bar group pointer-events-auto relative my-px flex min-h-0 cursor-pointer touch-none flex-col overflow-hidden rounded-[5px] px-1.5 py-0.5 text-left text-xs font-medium focus-visible:ring-ring/60",
        fullWidth ? "mx-0" : "mx-0.5",
        dense && "event-bar-dense",
        segment.isFirstSegment === false && "rounded-t-none",
        segment.isLastSegment === false && "rounded-b-none",
      ),
    )
    .style({
      "--event-accent-color": color,
      gridRow: `${segment.startDay} / ${segment.endDay + 1}`,
      gridColumn: dense ? "1 / -1" : fullWidth ? "1 / -1" : `${lane} / ${lane + 1}`,
      width: dense && "32%",
      left: dense && `${laneProgress * 68}%`,
    })
    .on("click", Message.ClickedEvent({ key: segment.id }))
    .children(
      h.span
        .class(
          cn(
            "event-bar-title overflow-hidden text-xs",
            displayMode === "micro" && "year-grid-text-caption leading-tight",
            displayMode === "compact" && "leading-tight",
            displayMode === "full" && "leading-snug",
          ),
        )
        .children(highlightedText(compactTitle(title), model, h)),
      !event.allDay &&
        displayMode === "full" &&
        !isSingleDay &&
        h.span
          .class("event-bar-time truncate text-[9px] text-foreground")
          .children(formatTimeRange(event)),
      event.description &&
        displayMode === "full" &&
        h.span
          .class("absolute right-2 bottom-1.5 opacity-0 transition-opacity group-hover:opacity-60")
          .attr("aria-label", "Has description")
          .attr("title", "Has description")
          .children(icon(h, FileText, "h-3 w-3 text-muted-foreground")),
      displayMode === "full" &&
        metaLine.length > 0 &&
        h.span
          .class("event-bar-meta mt-auto shrink-0 text-[10px] font-normal text-foreground/75")
          .children(metaLine),
    );
  // Writable all-day events can be dragged onto another day of the grid.
  return event.allDay && canModify(model, event)
    ? chip.draggable({ [EVENT_DRAG_TYPE]: segment.id }, { effectAllowed: "move" })
    : chip;
};
