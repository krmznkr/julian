import {
  CalendarDays,
  ChartNoAxesGantt,
  ChevronLeft,
  ChevronRight,
  Laptop,
  LayoutGrid,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  Sun,
  X,
} from "lucide";
import { modKeyLabel } from "@/year-view/year-grid-keyboard";
import { nextThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Message, visibleYearEventCount, type Model } from "./model";
import { act, monthName, type Builder, type Content } from "./html";
import { dayDetails, dialogView } from "./dialogs";
import { gridView } from "./grid-view";
import { icon } from "./icons";
import { EventSearch, MainContent } from "./refs";
import { calendars } from "./sidebar-view";
import { timelineView } from "./timeline-view";
import { buttonClass, inputClass } from "./ui";

const todayLabel = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const TOUR_CAPTIONS = [
  "Open today and browse its events.",
  "Press N to add dinner to the sample calendar.",
  "Open commands to jump to a month or change the view.",
];

const syncBadge = (model: Model) =>
  model.loading
    ? { kind: "syncing", label: "Loading" }
    : model.failures.length > 0
      ? {
          kind: "issues",
          label:
            model.failures.length === 1
              ? `Could not load ${model.failures[0]?.source ?? "one calendar"}`
              : `Could not load ${model.failures.length} calendars`,
        }
      : { kind: "synced", label: "Local" };

const syncBadgeView = (model: Model, h: Builder) => {
  const badge = syncBadge(model);
  return h.span
    .class(
      "inline-flex min-w-0 items-center gap-2 rounded-full border border-border/70 bg-background px-3 py-1.5 text-xs font-medium whitespace-nowrap text-foreground max-w-[9rem] md:max-w-[5.5rem] lg:max-w-[9rem] 2xl:max-w-[14rem]",
    )
    .attr("role", "status")
    .attr("aria-live", "polite")
    .attr("aria-atomic", "true")
    .children(
      h.span
        .class(
          cn(
            "size-1.5 shrink-0 rounded-full",
            badge.kind === "issues"
              ? "bg-destructive/70"
              : badge.kind === "syncing"
                ? "bg-amber-500/80"
                : "bg-emerald-500/80",
          ),
        )
        .attr("aria-hidden", "true"),
      h.span.class("min-w-0 truncate").attr("title", badge.label).children(badge.label),
    );
};

const logo = (h: Builder) =>
  h.a
    .attr("href", "/home")
    .attr("aria-label", "Julian home")
    .class("inline-flex h-10 items-center gap-1.5 rounded-lg px-0.5 text-foreground")
    .children(
      h.span.class("flex h-10 w-10 shrink-0 items-center justify-center rounded-md").children(
        h.svg
          .attrs({
            "aria-hidden": "true",
            class: "h-7 w-7",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2.4",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          })
          .children(
            h.path.attr(
              "d",
              "M2.8 12c2.35-3.9 5.77-6 9.2-6s6.85 2.1 9.2 6c-2.35 3.9-5.77 6-9.2 6s-6.85-2.1-9.2-6Z",
            ),
            h.circle.attrs({ cx: "12", cy: "12", r: "3.15", fill: "currentColor" }),
          ),
      ),
      h.span
        .class(
          "font-sans text-[18px] leading-none font-semibold tracking-[-0.012em] text-foreground/90 md:max-lg:hidden",
        )
        .children("Julian"),
    );

const yearNavigator = (model: Model, h: Builder) =>
  h.div.class("flex items-center gap-0.5").children(
    h.button
      .attr("type", "button")
      .class(buttonClass("ghost", "icon-sm"))
      .attr("aria-label", "Previous year")
      .on("click", act("previous-year"))
      .children(icon(h, ChevronLeft)),
    h.form
      .on("submit", Message.SubmittedYear())
      .class("flex h-8 items-center rounded-lg px-1")
      .children(
        h.input
          .attrs({
            type: "number",
            name: "year",
            "aria-label": "Year",
            inputmode: "numeric",
            min: "1970",
            max: "2100",
          })
          .value(model.yearInput)
          .on("input", ({ value }) => Message.ChangedField({ field: "yearInput", value }))
          .on("blur", Message.SubmittedYear())
          .class(
            inputClass(
              "h-8 w-14 rounded-md border-0 bg-transparent px-0 text-center text-base font-semibold tracking-tight tabular-nums shadow-none hover:bg-muted/60 dark:bg-transparent [appearance:textfield] focus-visible:ring-2 lg:w-16 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
            ),
          ),
      ),
    h.button
      .attr("type", "button")
      .class(buttonClass("ghost", "icon-sm"))
      .attr("aria-label", "Next year")
      .on("click", act("next-year"))
      .children(icon(h, ChevronRight)),
  );

const VIEW_MODES = [
  { mode: "grid", label: "Year grid", glyph: LayoutGrid },
  { mode: "timeline", label: "Timeline", glyph: ChartNoAxesGantt },
] as const;

const viewModeToggle = (model: Model, h: Builder) => {
  const other = VIEW_MODES.find((item) => item.mode !== model.mode) ?? VIEW_MODES[1];
  return [
    h.button
      .attr("type", "button")
      .class(buttonClass("ghost", "icon-sm", "md:hidden"))
      .attr("aria-label", `Switch to ${other.label.toLowerCase()}`)
      .attr("aria-keyshortcuts", "V")
      .on("click", Message.ChangedMode({ mode: other.mode }))
      .children(icon(h, other.glyph)),
    h.div
      .attr("role", "group")
      .attr("aria-label", "Layout")
      .class("hidden items-center rounded-lg border border-border/60 bg-muted/30 p-0.5 md:flex")
      .children(
        VIEW_MODES.map(({ mode, label, glyph }) =>
          h.button
            .attr("type", "button")
            .attr("aria-pressed", `${model.mode === mode}`)
            .attr("aria-label", label)
            .attr("aria-keyshortcuts", "V")
            .attr("title", `${label} (V)`)
            .on("click", Message.ChangedMode({ mode }))
            .class(
              cn(
                "inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                model.mode === mode && "bg-background text-foreground shadow-sm",
              ),
            )
            .children(icon(h, glyph), h.span.class("hidden xl:inline").children(label)),
        ),
      ),
  ];
};

const topBarActions = (model: Model, h: Builder) => [
  h.div.class("hidden h-6 w-px bg-border/70 md:block"),
  h.button
    .attr("type", "button")
    .class(buttonClass("outline", "sm", "hidden gap-2.5 md:inline-flex"))
    .attr("aria-label", `Go to today, ${todayLabel.format(new Date(`${model.today}T00:00:00`))}`)
    .attr("title", "Go to today")
    .on("click", act("today"))
    .children(icon(h, CalendarDays), h.span.class("hidden lg:inline").children("Today")),
  h.div.class("hidden md:block").children(syncBadgeView(model, h)),
  model.mode === "grid" &&
    h.select
      .class("h-9 rounded-lg border border-border/60 bg-background px-2 text-xs md:hidden")
      .attr("aria-label", "Jump to month")
      .value("")
      .on("change", ({ value }) => Message.SelectedMonth({ month: Number(value) }))
      .children(
        h.option.attr("value", "").disabled(true).children("Month"),
        Array.from({ length: 12 }, (_, month) =>
          h.option.attr("value", String(month)).children(monthName(month)),
        ),
      ),
  h.button
    .attr("type", "button")
    .class(buttonClass("ghost", "sm", "px-2 md:hidden"))
    .attr("aria-label", "Open calendars")
    .on("click", act("calendars"))
    .children(
      icon(h, CalendarDays, "size-4 min-[440px]:hidden"),
      h.span.class("hidden min-[440px]:inline").children("Calendars"),
    ),
];

const search = (model: Model, h: Builder) => {
  const count = visibleYearEventCount(model);
  return h.div
    .class("relative flex items-center")
    .attr("role", "search")
    .children(
      icon(h, Search, "pointer-events-none absolute left-2 size-3.5 text-muted-foreground"),
      h.input
        .id("event-search")
        .ref(EventSearch)
        .attr("type", "search")
        .attr("aria-label", "Search events")
        .attr("aria-keyshortcuts", "/")
        .attr("placeholder", model.width < 1280 ? "Search" : "Search  /")
        .value(model.query)
        .on("input", ({ value }) => Message.ChangedField({ field: "query", value }))
        .class(
          cn(
            model.query ? "pr-7" : "pr-2",
            "h-8 w-28 rounded-lg border border-border/60 bg-muted/30 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:w-40 md:w-24 lg:w-32 xl:w-40 [&::-webkit-search-cancel-button]:hidden",
          ),
        ),
      model.query &&
        h.button
          .attr("type", "button")
          .attr("aria-label", "Clear search")
          .on("click", act("clear-search"))
          .class(
            "absolute right-1 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
          )
          .children(icon(h, X, "size-3.5")),
      h.span
        .attr("aria-live", "polite")
        .class("sr-only")
        .children(
          model.query.trim() ? `${count} matching ${count === 1 ? "event" : "events"}` : "",
        ),
    );
};

const themeToggle = (model: Model, h: Builder) =>
  h.button
    .attr("type", "button")
    .attr("aria-label", `Switch to ${nextThemeMode(model.theme)} theme`)
    .on("click", act("theme"))
    .class(
      buttonClass(
        "ghost",
        "icon-sm",
        "border border-transparent text-foreground/90 hover:border-border/70",
      ),
    )
    .children(icon(h, model.theme === "system" ? Laptop : model.theme === "dark" ? Sun : Moon));

const topBarTrailing = (model: Model, h: Builder) =>
  h.div.class("flex items-center justify-end gap-2 text-foreground/60").children(
    h.div.class("md:hidden").children(syncBadgeView(model, h)),
    h.button
      .attr("type", "button")
      .attr("aria-haspopup", "dialog")
      .attr("aria-expanded", `${model.dialog === "commands"}`)
      .attr("title", `Commands (${modKeyLabel(model.platform)}K)`)
      .on("click", act("commands"))
      .class(
        "hidden h-8 items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:inline-flex 2xl:min-w-[9.5rem]",
      )
      .children(
        h.span.class("sr-only 2xl:not-sr-only 2xl:truncate").children("Commands"),
        h.kbd
          .class(
            "ml-auto rounded border border-border/60 bg-background/80 px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground",
          )
          .children(`${modKeyLabel(model.platform)}K`),
      ),
    h.button
      .attr("type", "button")
      .attr("aria-pressed", `${model.dialog === "help"}`)
      .attr("aria-label", "Show keyboard shortcuts")
      .on("click", act("help"))
      .class(
        "hidden size-8 items-center justify-center rounded-lg border border-border/60 bg-muted/30 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:inline-flex",
      )
      .children("?"),
    h.button
      .attr("type", "button")
      .attr("aria-label", "Appearance settings")
      .on("click", act("settings"))
      .class(
        buttonClass(
          "ghost",
          "icon-sm",
          "hidden border border-transparent text-foreground/90 hover:border-border/70 md:inline-flex",
        ),
      )
      .children(icon(h, Settings2)),
    themeToggle(model, h),
  );

const topbar = (model: Model, h: Builder) =>
  h.header
    .class(
      "sticky top-0 z-30 border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60",
    )
    .style({ paddingTop: "var(--titlebar-height)" })
    .children(
      h.div
        .class(
          "flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 md:grid md:h-16 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-2 md:px-3 md:py-0 lg:gap-3 lg:px-4 xl:grid-cols-[minmax(200px,260px)_minmax(0,1fr)_auto] xl:gap-4 xl:px-7",
        )
        .children(
          h.div.class("flex h-10 items-center gap-2").children(
            h.button
              .attr("type", "button")
              .class(
                buttonClass(
                  "ghost",
                  "icon-sm",
                  "hidden size-8 text-muted-foreground/70 hover:text-foreground md:inline-flex",
                ),
              )
              .attr("aria-label", model.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar")
              .attr("aria-pressed", `${model.sidebarCollapsed}`)
              .on("click", act("sidebar"))
              .children(icon(h, model.sidebarCollapsed ? PanelLeftOpen : PanelLeftClose)),
            logo(h),
          ),
          h.div
            .class(
              "order-last flex w-full min-w-0 items-center justify-center gap-2 md:order-none md:w-auto",
            )
            .children(yearNavigator(model, h), viewModeToggle(model, h), topBarActions(model, h)),
          h.div
            .class("ml-auto flex items-center justify-end gap-2 md:ml-0")
            .children(search(model, h), topBarTrailing(model, h)),
        ),
    );

const demoBanner = (model: Model, h: Builder) =>
  h.div
    .class(
      "flex flex-wrap items-center gap-2 bg-muted/40 px-2 py-1 text-xs md:justify-center md:gap-x-3 md:gap-y-1 md:px-6 md:py-1.5 md:text-center md:text-sm",
    )
    .children(
      h.p
        .class(
          "min-w-40 flex-1 text-xs leading-[14px] text-foreground/80 md:contents md:text-sm md:leading-5 md:text-muted-foreground",
        )
        .children(
          h.span
            .class(
              "font-semibold text-foreground md:rounded-full md:bg-background md:px-2.5 md:py-0.5 md:text-xs md:text-[var(--accent-brand-text)] md:ring-1 md:ring-[var(--accent-brand)]/40",
            )
            .children("Demo · Sample data"),
          h.span.class("md:hidden").children(". Changes stay here. "),
          h.span.class("hidden md:inline").children("Try it here. Changes stay in this demo."),
          h.a
            .attr("href", "/home")
            .class("text-foreground underline underline-offset-2 md:text-xs")
            .children("About Julian"),
        ),
      h.button
        .attr("type", "button")
        .disabled(model.connecting)
        .on("click", act("connect"))
        .class(
          "inline-flex h-8 shrink-0 items-center rounded-full bg-foreground px-2 text-xs font-medium text-background transition-opacity hover:opacity-85 disabled:cursor-wait disabled:opacity-60 md:h-7 md:px-3.5",
        )
        .children(model.connecting ? "Connecting…" : "Connect my Google Calendar"),
    );

const demoHud = (model: Model, h: Builder) =>
  h.div
    .attr("data-demo-controls", "")
    .class(
      "flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 pt-0.5 pb-1 text-xs md:px-4 md:py-1.5",
    )
    .children(
      h.p
        .attr("aria-live", "polite")
        .class(cn("min-w-0 text-muted-foreground", !model.tourRunning && "max-md:sr-only"))
        .children(
          model.tourRunning
            ? [
                h.span
                  .class("mr-2 font-medium text-foreground")
                  .children(`Tour ${Math.min(3, Math.max(1, model.tour))}/3`),
                TOUR_CAPTIONS[Math.min(2, Math.max(0, model.tour - 1))] ?? "",
              ]
            : "Your turn. Click a day to explore, or add a sample event.",
        ),
      h.div.class("flex min-w-0 flex-wrap items-center gap-1.5 md:shrink-0 md:gap-2").children(
        h.button
          .attr("type", "button")
          .on("click", act("tour"))
          .class(
            "inline-flex h-8 items-center rounded-md border border-border bg-background px-2.5 font-medium hover:bg-accent md:h-auto md:py-1.5",
          )
          .children(model.tourRunning ? "Try it now" : "Watch 15s tour"),
        h.button
          .attr("type", "button")
          .on("click", act("create"))
          .class(
            "inline-flex h-8 items-center rounded-md bg-foreground px-2.5 font-medium text-background md:h-auto md:py-1.5",
          )
          .children("Add sample event"),
        h.button
          .attr("type", "button")
          .on("click", act("reset-demo"))
          .class(
            "inline-flex h-8 items-center rounded-md px-2 underline underline-offset-2 md:h-auto md:py-1.5",
          )
          .children("Reset demo"),
      ),
    );

const errorToast = (model: Model, h: Builder) =>
  model.error &&
  h.div
    .attr("role", "alert")
    .class(
      "absolute top-4 left-1/2 z-40 flex max-w-[90%] -translate-x-1/2 items-center gap-3 rounded-lg border border-destructive/40 bg-background px-4 py-2 text-sm shadow-lg",
    )
    .children(
      h.span(model.error),
      h.button
        .attr("type", "button")
        .on("click", act("refresh"))
        .class("text-xs underline underline-offset-2")
        .children("Retry"),
      h.button
        .attr("type", "button")
        .on("click", act("dismiss-error"))
        .class("text-xs underline underline-offset-2")
        .children("Dismiss"),
    );

const refreshNotice = (model: Model, h: Builder) =>
  model.loading &&
  model.hydrated &&
  h.div
    .class("pointer-events-none absolute top-4 right-4 z-20")
    .children(
      h.div
        .class(
          "inline-flex items-center gap-2 rounded-full border border-border/70 bg-background/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur",
        )
        .children(
          h.span.class("size-2 animate-pulse rounded-full bg-primary/70"),
          "Loading events...",
        ),
    );

const calendarScreen = (model: Model, h: Builder) =>
  h.div.class("flex h-[100svh] flex-col overflow-hidden bg-background text-foreground").children(
    h.div.class("print:hidden").attr("data-app-chrome", "").children(topbar(model, h)),
    model.page === "demo" &&
      h.div
        .class("print:hidden")
        .attr("data-app-chrome", "")
        .children(demoBanner(model, h), demoHud(model, h)),
    h.div.class("flex min-h-0 flex-1 overflow-hidden").children(
      h.aside
        .class(
          cn(
            "relative hidden shrink-0 flex-col bg-card transition-all duration-200 print:hidden md:flex",
            model.sidebarCollapsed
              ? "w-0 border-r border-transparent"
              : "w-72 border-r border-border/60",
          ),
        )
        .attr("aria-label", "Calendars")
        .attr("aria-hidden", model.sidebarCollapsed ? "true" : undefined)
        .attr("inert", model.sidebarCollapsed ? "" : undefined)
        .children(
          h.div
            .class(
              cn(
                "scrollbar-minimal h-full transition-opacity duration-200",
                model.sidebarCollapsed
                  ? "pointer-events-none overflow-hidden px-0 py-0 opacity-0"
                  : "overflow-y-auto px-4 py-4",
              ),
            )
            .children(!model.sidebarCollapsed && model.width >= 768 && calendars(model, h)),
        ),
      h.main
        .id("main-content")
        .ref(MainContent)
        .attr("tabindex", "-1")
        .attr("inert", model.dialog === "none" ? undefined : "")
        .class(
          "flex min-h-0 min-w-0 flex-1 flex-col outline-none print:min-h-auto print:overflow-visible",
        )
        .children(
          h.div
            .class("flex h-full min-h-0 w-full flex-1 flex-col")
            .children(
              h.div
                .class("relative h-full")
                .children(
                  errorToast(model, h),
                  refreshNotice(model, h),
                  model.loading && !model.hydrated
                    ? h.div
                        .class(
                          "flex h-full items-center justify-center text-sm text-muted-foreground",
                        )
                        .children("Loading calendar...")
                    : model.mode === "grid" || model.printing
                      ? gridView(model, h)
                      : timelineView(model, h),
                  h.p
                    .class("sr-only")
                    .attr("role", "status")
                    .attr("aria-live", "polite")
                    .children(model.status),
                ),
            ),
        ),
    ),
  );

const mainScreen = (h: Builder, className: string) =>
  h.main.id("main-content").ref(MainContent).attr("tabindex", "-1").class(className);

const card = (
  h: Builder,
  eyebrow: string,
  title: string,
  ...body: ReadonlyArray<Content | false | null | "">
) =>
  mainScreen(
    h,
    "flex min-h-dvh items-center justify-center bg-background px-6 py-10 text-foreground outline-none",
  ).children(
    h.section
      .class("w-full max-w-xl rounded-3xl border border-border/70 bg-card p-8 shadow-sm")
      .children(
        h.p
          .class("text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase")
          .children(eyebrow),
        h.h1.class("mt-3 text-3xl font-semibold tracking-tight").children(title),
        body,
      ),
  );

const routeScreen = (model: Model, h: Builder) => {
  if (model.page === "signed-out")
    return card(
      h,
      String(model.year),
      `Connect a calendar to see ${model.year}`,
      h.p
        .class("mt-4 text-sm leading-relaxed text-muted-foreground")
        .children(
          "Julian reads your Google Calendar in this browser. Connect it, or look around the demo on sample data first.",
        ),
      h.div.class("mt-8 flex flex-col gap-3 sm:flex-row").children(
        h.button
          .attr("type", "button")
          .class(buttonClass())
          .disabled(model.connecting)
          .on("click", act("connect"))
          .children(model.connecting ? "Connecting…" : "Connect Google Calendar"),
        h.a
          .attr("href", `/demo/${model.year}`)
          .class(buttonClass("outline"))
          .children("Open the demo"),
      ),
      model.error &&
        h.p.attr("role", "alert").class("mt-4 text-sm text-destructive").children(model.error),
    );
  if (model.page === "not-found")
    return card(
      h,
      "Page not found",
      "This page has already drifted out of view",
      h.p
        .class("mt-4 text-sm leading-relaxed text-muted-foreground")
        .children(
          "The link may be outdated, or the page may have moved. You can head home or jump straight back into your calendar.",
        ),
      h.div.class("mt-8 flex flex-col gap-3 sm:flex-row").children(
        h.a
          .attr("href", `/${model.today.slice(0, 4)}`)
          .class(buttonClass())
          .children("Open current year"),
        h.a.attr("href", "/home").class(buttonClass("outline")).children("Go home"),
      ),
    );
  if (model.page === "callback")
    return mainScreen(
      h,
      "flex min-h-screen items-center justify-center bg-background outline-none",
    ).children(
      h.div
        .class("text-center")
        .children(
          model.error
            ? [
                h.h1.class("mb-4 text-destructive").children("Authentication failed"),
                h.p.attr("role", "alert").class("mb-4 text-muted-foreground").children(model.error),
                h.a
                  .attr("href", "/home")
                  .class("text-blue-500 hover:underline")
                  .children("Go home"),
              ]
            : [
                h.div.class(
                  "mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-foreground",
                ),
                h.h1.class("text-foreground").children("Authorizing with Google..."),
              ],
        ),
    );
  return mainScreen(
    h,
    "flex min-h-dvh items-center justify-center bg-background px-6 text-sm text-muted-foreground outline-none",
  ).children(h.h1("Loading calendar..."));
};

export const title = (model: Model) =>
  `Julian${model.page === "calendar" || model.page === "demo" ? ` · ${model.year}` : ""}`;

export const view = (h: Builder, model: Model) =>
  h.div
    .class("julian-root")
    .children(
      h.a
        .attr("href", "#main-content")
        .class(
          "sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-foreground focus:px-4 focus:py-2 focus:text-background focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-none",
        )
        .children("Skip to calendar"),
      model.page === "calendar" || model.page === "demo"
        ? [
            calendarScreen(model, h),
            dayDetails(model, h),
            dialogView(model, h),
            model.digits &&
              h.div
                .attr("aria-hidden", "true")
                .class(
                  "pointer-events-none fixed top-1/2 left-1/2 z-40 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border/70 bg-background/95 px-6 py-4 text-4xl font-semibold tabular-nums shadow-lg backdrop-blur",
                )
                .children(model.digits),
          ]
        : routeScreen(model, h),
    );
