import { CircleAlert, Info, RefreshCw } from "lucide";
import { BUILD_INFO, buildLabel } from "@/lib/build-info";
import { cn } from "@/lib/utils";
import { Message, visibleYearEventCount, type Model } from "./model";
import { act, type Builder } from "./html";
import { icon } from "./icons";
import { readableTextOn } from "./timeline-view";
import { DrawerConnect } from "./refs";
import { buttonClass, calendarCheckboxClass } from "./ui";

const googleAccount = (model: Model, h: Builder, drawer: boolean) => {
  const button = drawer
    ? h.button.id("drawer-connect").ref(DrawerConnect)
    : h.button.id("sidebar-connect");
  return model.page === "calendar"
    ? h.div.class("mb-4 rounded-lg border border-border/60 bg-muted/30 p-3").children(
        h.div
          .class("mb-2 flex items-center justify-between gap-2")
          .children(
            h.span.class("text-xs font-medium text-muted-foreground").children("Google Calendar"),
            h.div.class("size-2 rounded-full bg-green-500"),
          ),
        button
          .attr("type", "button")
          .class(buttonClass("outline", "sm", "h-7 w-full text-xs"))
          .on("click", act("logout"))
          .children("Disconnect", h.span.class("sr-only").children(" Google Calendar")),
      )
    : h.div.class("mb-4").children(
        button
          .attr("type", "button")
          .class(buttonClass("outline", "sm", "h-8 w-full text-xs"))
          .disabled(model.connecting)
          .on("click", act("connect"))
          .children(model.connecting ? "Connecting..." : "Connect Google Calendar"),
      );
};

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
    model.calendars.map((calendar) =>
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
        ),
    ),
  );

const failures = (model: Model, h: Builder) =>
  model.failures.length > 0 &&
  h.div
    .attr("role", "status")
    .class("mb-4 space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3")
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

export const calendars = (model: Model, h: Builder, drawer = false) => {
  const count = visibleYearEventCount(model);
  return h.div
    .class("flex h-full flex-col")
    .attr("data-sidebar-root", "")
    .children(
      failures(model, h),
      h.div.class("flex-1 overflow-y-auto").children(
        h.div.class("space-y-4").children(
          googleAccount(model, h, drawer),
          h.div.class("flex items-center justify-between px-1").children(
            h.h2
              .class("text-xs font-semibold uppercase tracking-wider text-muted-foreground")
              .children("Calendars"),
            h.div.class("flex items-center gap-2").children(
              model.calendars.length > 0 &&
                h.span
                  .class("text-xs text-muted-foreground")
                  .children(`${model.selectedCalendarIds.length}/${model.calendars.length}`),
              h.button
                .attr("type", "button")
                .class(buttonClass("ghost", "icon-sm", "size-7 text-muted-foreground/80"))
                .attr("aria-label", "Reload calendars")
                .disabled(model.loading)
                .on("click", act("refresh"))
                .children(icon(h, RefreshCw, cn("size-3.5", model.loading && "animate-spin"))),
            ),
          ),
          model.loading && model.calendars.length === 0
            ? h.div
                .class("space-y-3")
                .children(skeleton(h), pulse(h, "Loading calendars...", "px-1"))
            : [
                calendarRows(model, h),
                h.div
                  .class("space-y-2 px-1")
                  .children(
                    model.calendars.length === 0 &&
                      !model.loading &&
                      h.div
                        .class(
                          "space-y-2 rounded-md bg-muted/30 p-3 text-xs text-muted-foreground/80",
                        )
                        .children(h.p("Connect Google Calendar to see your calendars and events.")),
                    count === 0 &&
                      model.selectedCalendarIds.length > 0 &&
                      !model.loading &&
                      h.div
                        .class("flex items-start gap-2 rounded-md bg-muted/30 p-2")
                        .children(
                          icon(h, Info, "mt-0.5 size-3.5 flex-shrink-0 text-muted-foreground/60"),
                          h.p
                            .class("flex-1 text-xs text-muted-foreground/70")
                            .children("No events found"),
                        ),
                    model.loading && model.hydrated && pulse(h, "Loading events..."),
                  ),
              ],
        ),
      ),
      h.div
        .class("mt-4 space-y-1 border-t border-border/40 pt-3")
        .children(
          count > 0 &&
            h.div
              .class("flex items-center justify-between px-1 text-xs text-muted-foreground")
              .children(
                h.span(`${count} ${count === 1 ? "event" : "events"}`),
                h.span(String(model.year)),
              ),
          h.p
            .class("truncate px-1 text-[10px] text-muted-foreground")
            .attr(
              "title",
              `Julian ${BUILD_INFO.version} · ${BUILD_INFO.channel} · ${BUILD_INFO.commit}`,
            )
            .children(buildLabel(BUILD_INFO)),
        ),
    );
};
