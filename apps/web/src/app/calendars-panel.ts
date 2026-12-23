import { CircleAlert, RefreshCw, X } from "lucide";
import { cn } from "@/lib/utils";
import { Message, isLoading, type Model } from "./model";
import { act, type Builder } from "./html";
import { icon } from "./icons";
import { DialogClose } from "./refs";
import { buttonClass, calendarCheckboxClass, readableTextOn } from "./ui";

const pulse = (h: Builder, label: string, extra = "") =>
  h.div
    .class(cn("flex items-center gap-2", extra))
    .children(
      h.div.class("size-1.5 animate-pulse rounded-full bg-muted-foreground/40"),
      h.p.class("text-xs text-muted-foreground/70").children(label),
    );

const skeleton = (h: Builder) =>
  h.div
    .class("space-y-1")
    .attr("aria-hidden", "true")
    .children(
      [1, 2, 3, 4].map(() =>
        h.div
          .class("flex min-h-10 items-center gap-2.5 rounded-md px-2 py-1.5")
          .children(
            h.div.class(
              "size-3.5 shrink-0 animate-pulse rounded border border-border/40 bg-muted/50",
            ),
            h.div
              .class("flex min-w-0 flex-1 items-center gap-1.5")
              .children(
                h.div.class("h-2 w-2 shrink-0 animate-pulse rounded-full bg-muted/50"),
                h.div.class("h-3 max-w-[120px] flex-1 animate-pulse rounded bg-muted/50"),
              ),
          ),
      ),
    );

const calendarRows = (model: Model, h: Builder) =>
  h.div.class("space-y-0.5").children(
    model.calendars.map((calendar, index) =>
      h.div
        .key(calendar.id)
        .class(
          "group flex min-h-9 items-center gap-1 rounded-md px-2 py-1 transition-colors focus-within:bg-muted/55 hover:bg-muted/55",
        )
        .children(
          h.label
            .attr("title", calendar.summary)
            .class("flex min-w-0 flex-1 cursor-pointer items-center gap-2.5")
            .children(
              h.input
                .attr("type", "checkbox")
                .class(calendarCheckboxClass)
                .style({
                  "--calendar-color": calendar.backgroundColor ?? "#8b8b8b",
                  "--calendar-mark":
                    readableTextOn(calendar.backgroundColor ?? "#8b8b8b") === "#ffffff"
                      ? "var(--checkbox-mark-light)"
                      : "var(--checkbox-mark-dark)",
                })
                .checked(model.selectedCalendarIds.includes(calendar.id))
                .on("change", Message.ClickedCalendar({ id: calendar.id })),
              h.span.class("truncate text-[13px] text-foreground").children(calendar.summary),
            ),
          index < 9 &&
            h.kbd
              .class("font-mono text-[10px] text-muted-foreground max-md:hidden")
              .attr("aria-hidden", "true")
              .children(String(index + 1)),
        ),
    ),
  );

const failures = (model: Model, h: Builder) =>
  model.failures.length > 0 &&
  h.div
    .attr("role", "status")
    .class("space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3")
    .children(
      h.div.class("flex items-start gap-2").children(
        icon(h, CircleAlert, "mt-0.5 size-4 flex-shrink-0 text-destructive"),
        h.div.class("flex-1 space-y-1 text-xs text-destructive").children(
          h.p("Some calendars could not be loaded:"),
          model.failures.map((failure) => h.p(`${failure.source}: ${failure.message}`)),
        ),
      ),
      h.button
        .attr("type", "button")
        .class(
          buttonClass(
            "outline",
            "sm",
            "h-8 w-full border-destructive/30 text-xs text-destructive hover:bg-destructive/10",
          ),
        )
        .on("click", act("refresh"))
        .children("Retry"),
    );

/** The calendars dialog: which calendars show, and any that failed to load. */
export const calendarsPanel = (model: Model, h: Builder) =>
  h.div.class("space-y-3").children(
    h.div.class("flex items-center gap-1 px-1").children(
      h.h2.class("flex-1 text-sm font-semibold text-foreground").children("Calendars"),
      h.button
        .id("dialog-close")
        .ref(DialogClose)
        .attr("type", "button")
        .class(buttonClass("ghost", "icon-sm", "order-last text-muted-foreground"))
        .attr("aria-label", "Close")
        .on("click", act("close-dialog"))
        .children(icon(h, X)),
      h.button
        .attr("type", "button")
        .class(buttonClass("ghost", "icon-sm", "text-muted-foreground"))
        .attr("aria-label", "Reload calendars")
        .on("click", act("refresh"))
        .children(icon(h, RefreshCw, cn("size-3.5", isLoading(model) && "loading-spin"))),
    ),
    failures(model, h),
    model.calendars.length > 0
      ? calendarRows(model, h)
      : isLoading(model)
        ? [skeleton(h), pulse(h, "Loading calendars...", "px-1")]
        : h.p
            .class("rounded-md bg-muted/30 p-3 text-xs text-muted-foreground")
            .children("No calendars to show. Reload, or reconnect Google Calendar in Settings."),
  );
