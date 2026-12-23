import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
import { cellDomId } from "@/year-view/year-grid-keyboard";
import { BUILD_INFO, buildLabel } from "@/lib/build-info";
import {
  DISPLAY_TIME_ZONE,
  formatDateRange,
  formatTimeRange,
  getDefaultWritableCalendar,
} from "@julian/domain";
import {
  CalendarArrowUp,
  ExternalLink,
  Pencil,
  Plus,
  Search as SearchIcon,
  Trash2,
  X,
} from "lucide";
import { cn } from "@/lib/utils";
import { icon } from "./icons";
import { buttonClass, inputClass } from "./ui";
import { nextThemeMode } from "@/lib/theme";
import { yearGridShortcuts } from "@/year-view/year-grid-keyboard";
import {
  Message,
  canModify,
  eventKey,
  eventsForDate,
  selectedDays,
  selectedEvent,
  type Event,
  type Model,
} from "./model";
import { act, dateLabel, daysLabel, type Builder, type Content } from "./html";
import { calendarsPanel } from "./calendars-panel";
import { commandMatches } from "./command-palette";
import { CommandSearch, ConfirmDelete, DialogClose, EventTitle, MoveDate } from "./refs";

/** An action on the open day or event, with the key that does the same. */
const detailAction = (
  h: Builder,
  glyph: Parameters<typeof icon>[1],
  label: string,
  action: Parameters<typeof act>[0],
  { hint = "", extra = "" } = {},
) =>
  h.button
    .attr("type", "button")
    .class(
      cn(
        "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none max-sm:h-10 max-sm:text-sm",
        extra,
      ),
    )
    .on("click", act(action))
    .children(
      icon(h, glyph, "size-3.5 text-muted-foreground"),
      h.span.class("flex-1").children(label),
      hint &&
        h.kbd
          .class("font-mono text-[10px] text-muted-foreground max-sm:hidden")
          .attr("aria-hidden", "true")
          .children(hint),
    );

const colorSquare = (event: Event, h: Builder, extra = "") => {
  const color = event.calendarColor ?? "#8b8b8b";
  return h.span
    .class(cn("size-2.5 shrink-0 rounded-[3px] border-2", extra))
    .style({ borderColor: color, backgroundColor: event.allDay ? color : "transparent" })
    .attr("aria-hidden", "true");
};

const eventDetail = (model: Model, event: Event | undefined, h: Builder) => {
  if (!event)
    return h.aside
      .attr("aria-label", "Event details")
      .class(
        "flex min-h-40 w-72 items-center justify-center border-border/80 px-3 py-2 max-sm:w-full sm:border-l",
      )
      .children(
        h.div
          .class("flex flex-col items-center gap-2")
          .children(
            h.p.class("text-sm text-muted-foreground").children("No events on this day"),
            detailAction(h, Plus, "New event", "create", { hint: "N" }),
          ),
      );
  const calendar = model.calendars.find((entry) => entry.id === event.calendarId);
  const writable = canModify(model, event);
  return h.aside
    .attr("aria-label", "Event details")
    .class("min-h-40 w-72 border-border/80 px-1.5 py-2 max-sm:w-full max-sm:border-t sm:border-l")
    .children(
      h.div
        .class("flex items-start gap-2 px-2 pr-8")
        .children(
          colorSquare(event, h, "mt-1"),
          h.div
            .class("min-w-0")
            .children(
              h.p
                .class("line-clamp-3 text-sm leading-snug font-medium text-foreground")
                .children(event.title),
              h.p
                .id("event-dates")
                .class("mt-1 truncate text-xs text-muted-foreground")
                .children(formatDateRange(event)),
              h.p.class("text-xs text-muted-foreground").children(formatTimeRange(event)),
            ),
        ),
      h.div
        .class("mt-0.5 space-y-0.5 pr-2 pl-[26px] text-xs text-muted-foreground")
        .children(
          h.p.class("truncate").children(calendar?.summary ?? event.calendarSummary ?? "Calendar"),
          !event.allDay && h.p(`Times in ${DISPLAY_TIME_ZONE}`),
          !writable && h.p("This event is read-only."),
        ),
      event.description &&
        h.p
          .class(
            "event-description mt-2 line-clamp-4 px-2 text-xs leading-relaxed text-foreground/80",
          )
          .children(event.description),
      h.div.class("mt-2 border-t border-border/60 pt-1.5").children(
        writable &&
          event.allDay &&
          detailAction(h, CalendarArrowUp, "Move to another day", "move", { hint: "M" }),
        writable && detailAction(h, Pencil, "Edit event", "edit", { hint: "E" }),
        event.htmlLink &&
          detailAction(h, ExternalLink, "Open in Google Calendar", "open-event", {
            hint: "Enter",
          }),
        writable &&
          detailAction(h, Trash2, "Delete event", "delete", { extra: "text-destructive" }),
      ),
      h.div
        .class("mt-1.5 border-t border-border/60 pt-1.5")
        .children(detailAction(h, Plus, "New event", "create", { hint: "N" })),
    );
};

export const placeDayPanel = (cell: Element, element: HTMLElement) =>
  computePosition(cell, element, {
    strategy: "fixed",
    placement: "right-start",
    middleware: [
      offset(6),
      flip({ padding: 8, crossAxis: false }),
      shift({ padding: 8, crossAxis: true }),
    ],
  }).then(({ x, y }) => {
    element.style.setProperty("left", `${x}px`);
    element.style.setProperty("top", `${y}px`);
    element.style.setProperty("visibility", "visible");
  });

// The highlighted command can sit below the fold of the list. Focus stays in the
// search field, so the browser does not scroll to it by itself.
const KeepInView = Mount.make("KeepInView", {}, (marker: HTMLElement) =>
  Effect.sync(() => {
    marker.parentElement?.scrollIntoView({ block: "nearest" });
    return Component.noop;
  }),
);

// Beside the selected day like the React app's panel: to its right, or its
// left when the right has no room, sliding over the grid when neither fits.
export const AnchorDayPanel = Mount.make(
  "AnchorDayPanel",
  { args: { cellId: Schema.String } },
  (element: HTMLElement, { cellId }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const cell = element.ownerDocument.getElementById(cellId);
        return cell ? autoUpdate(cell, element, () => void placeDayPanel(cell, element)) : () => {};
      }),
      (cleanup) => Effect.sync(cleanup),
    ).pipe(Effect.as(Component.noop)),
);

const TABBABLE =
  "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

// A native modal dialog lets Tab run past its last control into the browser's
// own UI. This wraps Tab and Shift+Tab around the dialog's content instead.
export const KeepFocusInside = Mount.make("KeepFocusInside", {}, (content: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const wrap = (event: KeyboardEvent) => {
        if (event.key !== "Tab") return;
        const tabbable = Array.from(content.querySelectorAll<HTMLElement>(TABBABLE)).filter(
          (element) => element.tabIndex >= 0 && element.getClientRects().length > 0,
        );
        const first = tabbable[0];
        const last = tabbable.at(-1);
        const active = content.ownerDocument.activeElement;
        const target = event.shiftKey
          ? active === first
            ? last
            : null
          : active === last
            ? first
            : null;
        if (!target) return;
        event.preventDefault();
        target.focus();
      };
      content.addEventListener("keydown", wrap);
      return () => content.removeEventListener("keydown", wrap);
    }),
    (remove) => Effect.sync(remove),
  ).pipe(Effect.as(Component.noop)),
);

const dayPanelEvent = (event: Event, active: boolean, h: Builder) => {
  const key = eventKey(event);
  return h.li
    .key(key)
    .attr("role", "presentation")
    .children(
      h.button
        .attr("type", "button")
        .id(`day-panel-event-${key}`)
        .attr("tabindex", "-1")
        .attr("role", "option")
        .attr("aria-selected", `${active}`)
        .on("click", Message.SelectedEvent({ key }))
        .class(
          cn(
            "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
            active ? "bg-muted" : "hover:bg-muted/60",
          ),
        )
        .children(
          colorSquare(event, h),
          h.span.class("min-w-0 flex-1 truncate text-[12px] text-foreground").children(event.title),
          h.span
            .class(
              cn("shrink-0 text-[10px]", active ? "text-foreground/80" : "text-muted-foreground"),
            )
            .children(formatTimeRange(event)),
        ),
    );
};

export const dayDetails = (model: Model, h: Builder) => {
  if (
    !model.details ||
    model.dialog !== "none" ||
    (model.page !== "calendar" && model.page !== "demo")
  )
    return h.span;
  const events = eventsForDate(model);
  const selected = selectedEvent(model) ?? events[0];
  const activeKey = selected ? eventKey(selected) : undefined;
  const label = dateLabel(model.date);
  // Phones have no room beside the day, so the panel sits at the bottom.
  const anchored = model.width >= 640;
  const panel = h.div
    .key(`day-panel-${model.date}`)
    .id("day-details")
    .attr("role", "dialog")
    .attr("aria-modal", "true")
    .attr("aria-label", `${label} events`)
    .class(
      cn(
        "z-50 flex max-h-[min(60vh,480px)] max-w-[calc(100vw-16px)] overflow-auto rounded-[12px] border border-border bg-popover text-popover-foreground shadow-lg outline-none max-sm:flex-col print:hidden",
        anchored
          ? ""
          : model.width < 640
            ? "fixed inset-x-2 bottom-2"
            : "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
      ),
    )
    .children(
      h.div.class("w-64 overflow-y-auto p-2 max-sm:w-full").children(
        h.p.class("px-1.5 pt-0.5 pb-1.5 text-xs font-semibold text-foreground").children(label),
        events.length === 0
          ? h.p.class("px-1.5 text-[12px] text-muted-foreground").children("No events")
          : h.ul
              .class("space-y-0.5")
              .attr("role", "listbox")
              .attr("tabindex", "-1")
              .attr("aria-label", `Events for ${label}`)
              .attr("aria-activedescendant", activeKey ? `day-panel-event-${activeKey}` : undefined)
              .children(
                events.map((event) => dayPanelEvent(event, eventKey(event) === activeKey, h)),
              ),
      ),
      eventDetail(model, selected, h),
      h.button
        .attr("type", "button")
        .attr("aria-label", "Close day details")
        .on(
          "click",
          Message.PressedKey({
            key: "Escape",
            code: "Escape",
            shift: false,
            alt: false,
            mod: false,
            area: "grid",
          }),
        )
        .class(
          "absolute top-1.5 right-1.5 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
        )
        .children(icon(h, X, "size-3.5")),
    );
  return anchored
    ? panel.style({ position: "fixed", left: "0", top: "0", visibility: "hidden" }).onMount(
        AnchorDayPanel({
          cellId: cellDomId(
            Number(model.date.slice(0, 4)),
            Number(model.date.slice(5, 7)) - 1,
            Number(model.date.slice(8, 10)),
          ),
        }),
      )
    : panel;
};

const dialogTitle = (h: Builder, text: string, extra = "") =>
  h.h2.class(cn("text-lg leading-none font-semibold", extra)).children(text);

const dialogDescription = (h: Builder, text: string) =>
  h.p.class("text-sm text-muted-foreground").children(text);

const dialogHeader = (h: Builder, title: string, description?: string) =>
  h.div
    .class("flex flex-col gap-2 text-center sm:text-left")
    .children(dialogTitle(h, title), description && dialogDescription(h, description));

const dialogFooter = (h: Builder, ...children: ReadonlyArray<Content>) =>
  h.div.class("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end").children(children);

const cancelButton = (model: Model, h: Builder) =>
  h.button
    .attr("type", "button")
    .disabled(model.busy)
    .class(buttonClass("outline"))
    .on("click", act("close-dialog"))
    .children("Cancel");

const errorLine = (model: Model, h: Builder) =>
  model.dialogError &&
  h.p.attr("role", "alert").class("text-sm text-destructive").children(model.dialogError);

const eventForm = (model: Model, h: Builder) => {
  const event = selectedEvent(model);
  const create = model.dialog === "create";
  const target = create ? null : event;
  const calendarName = create
    ? (getDefaultWritableCalendar(model.calendars)?.summary ?? null)
    : (target?.calendarSummary ?? null);
  const { first } = selectedDays(model);
  const dateText = create
    ? daysLabel(first, model.moveDate > first ? model.moveDate : first)
    : target
      ? formatDateRange(target)
      : "";
  const error = errorLine(model, h);
  return h.form.on("submit", act("submit")).children(
    dialogHeader(
      h,
      create ? "New event" : "Edit event",
      `${dateText}${calendarName ? ` · ${calendarName}` : ""}`,
    ),
    h.div.class("mt-4").children(
      h.input
        .id("event-title")
        .ref(EventTitle)
        .attr("type", "text")
        .attr("aria-label", "Event title")
        .attr("placeholder", "Event title")
        .value(model.titleInput)
        .attr("required", "")
        .disabled(model.busy)
        .class(inputClass())
        .on("input", ({ value }) => Message.ChangedField({ field: "titleInput", value })),
      create &&
        h.label
          .attr("for", "event-last-day")
          .class("mt-4 grid gap-1.5 text-sm font-medium")
          .children(
            "Last day",
            h.input
              .id("event-last-day")
              .attrs({ type: "date", required: "", min: first, max: "2100-12-31" })
              .value(model.moveDate)
              .disabled(model.busy)
              .class(inputClass())
              .on("input", ({ value }) => Message.ChangedField({ field: "moveDate", value })),
          ),
      create &&
        calendarName === null &&
        h.p
          .class("mt-2 text-sm text-muted-foreground")
          .children("Connect a writable Google calendar to create events."),
      error && h.div.class("mt-2").children(error),
    ),
    h.div.class("mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end").children(
      cancelButton(model, h),
      h.button
        .attr("type", "submit")
        .disabled(model.busy || model.titleInput.trim() === "")
        .class(buttonClass())
        .children(model.busy ? (create ? "Adding…" : "Saving…") : create ? "Add event" : "Save"),
    ),
  );
};

const moveForm = (model: Model, h: Builder) => {
  const event = selectedEvent(model);
  return h.form
    .on("submit", act("submit"))
    .class("grid gap-4")
    .children(
      dialogHeader(
        h,
        "Move event",
        `Pick the day “${event?.title ?? ""}” should start on. Its length stays the same.`,
      ),
      h.label
        .attr("for", "move-date")
        .class("grid gap-1.5 text-sm font-medium")
        .children(
          "Start date",
          h.input
            .id("move-date")
            .ref(MoveDate)
            .attr("type", "date")
            .attr("required", "")
            .value(model.moveDate)
            .class(inputClass())
            .on("input", ({ value }) => Message.ChangedField({ field: "moveDate", value })),
        ),
      errorLine(model, h),
      dialogFooter(
        h,
        cancelButton(model, h),
        h.button
          .attr("type", "submit")
          .disabled(!/^\d{4}-\d{2}-\d{2}$/.test(model.moveDate))
          .class(buttonClass())
          .children("Move"),
      ),
    );
};

const goToDateForm = (model: Model, h: Builder) =>
  h.form
    .on("submit", act("submit"))
    .class("grid gap-4")
    .children(
      dialogHeader(h, "Go to date"),
      h.input
        .id("go-to-date")
        .ref(MoveDate)
        .attrs({ type: "date", required: "", min: "1970-01-01", max: "2100-12-31" })
        .attr("aria-label", "Date")
        .value(model.moveDate)
        .class(inputClass())
        .on("input", ({ value }) => Message.ChangedField({ field: "moveDate", value })),
      errorLine(model, h),
      dialogFooter(
        h,
        cancelButton(model, h),
        h.button
          .attr("type", "submit")
          .disabled(!/^\d{4}-\d{2}-\d{2}$/.test(model.moveDate))
          .class(buttonClass())
          .children("Go"),
      ),
    );

const deleteBody = (model: Model, h: Builder) => {
  const event = selectedEvent(model);
  return [
    dialogHeader(
      h,
      "Delete event?",
      `“${event?.title ?? "This event"}” will be permanently removed from Google Calendar.`,
    ),
    errorLine(model, h),
    dialogFooter(
      h,
      cancelButton(model, h),
      h.button
        .id("confirm-delete")
        .ref(ConfirmDelete)
        .attr("type", "button")
        .disabled(model.busy)
        .class(buttonClass("destructive"))
        .on("click", act("submit"))
        .children(model.busy ? "Deleting…" : "Delete"),
    ),
  ];
};

const helpBody = (model: Model, h: Builder) => [
  dialogHeader(h, "Keyboard shortcuts"),
  h.dl
    .class("grid max-h-[min(78vh,40rem)] gap-x-8 gap-y-2.5 overflow-y-auto sm:grid-cols-2")
    .children(
      yearGridShortcuts(model.platform).map((shortcut) =>
        h.div
          .class("grid grid-cols-[8.5rem_1fr] items-baseline gap-3 text-sm")
          .children(
            h.dt.class("font-mono text-xs text-muted-foreground").children(shortcut.keys),
            h.dd.class("text-foreground").children(shortcut.action),
          ),
      ),
    ),
];

const commandsBody = (model: Model, h: Builder) => {
  const matches = commandMatches(model);
  return [
    h.h2.class("sr-only").children("Commands"),
    h.p.class("sr-only").children("Search for a command to run"),
    h.div
      .class(
        "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
      )
      .children(
        h.div.class("flex h-12 items-center gap-2 border-b px-3").children(
          icon(h, SearchIcon, "size-5 shrink-0 opacity-50"),
          h.input
            .id("command-search")
            .ref(CommandSearch)
            .attr("role", "combobox")
            .attr("aria-label", "Search commands")
            .attr("aria-expanded", "true")
            .attr("aria-controls", "command-list")
            .attr("aria-autocomplete", "list")
            .attr(
              "aria-activedescendant",
              matches[model.commandIndex] ? `command-option-${model.commandIndex}` : undefined,
            )
            .attr("placeholder", "Search commands…")
            .value(model.commandQuery)
            .class(
              "flex h-12 w-full rounded-md bg-transparent py-3 text-sm outline-hidden placeholder:text-muted-foreground",
            )
            .on("input", ({ value }) => Message.ChangedField({ field: "commandQuery", value }))
            .on(
              "keydown",
              ({ key }) =>
                key === "Enter"
                  ? Message.SubmittedCommand()
                  : key === "ArrowDown" || key === "ArrowUp"
                    ? Message.MovedCommand({ step: key === "ArrowDown" ? 1 : -1 })
                    : undefined,
              { preventDefault: true },
            ),
        ),
        h.div.class("max-h-[300px] scroll-py-1 overflow-x-hidden overflow-y-auto").children(
          matches.length === 0
            ? h.p.class("py-6 text-center text-sm").children("No matching commands.")
            : h.div.class("overflow-hidden p-1 px-2 text-foreground").children(
                h.p
                  .class("px-2 py-1.5 text-xs font-medium text-muted-foreground")
                  .children("Actions"),
                h.div
                  .id("command-list")
                  .attr("role", "listbox")
                  .attr("aria-label", "Commands")
                  .children(
                    matches.map((choice, index) =>
                      h.button
                        .attr("type", "button")
                        .id(`command-option-${index}`)
                        .attr("role", "option")
                        .attr("tabindex", "-1")
                        .attr("aria-selected", `${index === model.commandIndex}`)
                        .on("click", act(choice.action))
                        .class(
                          cn(
                            "relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-3 text-left text-sm outline-hidden select-none hover:bg-accent hover:text-accent-foreground",
                            index === model.commandIndex && "bg-accent text-accent-foreground",
                          ),
                        )
                        .children(
                          h.span(choice.name),
                          index === model.commandIndex &&
                            h.span.key(`active-${index}`).onMount(KeepInView()),
                          choice.hint &&
                            h.span
                              .class("ml-auto text-xs tracking-widest text-muted-foreground")
                              .children(choice.hint),
                        ),
                    ),
                  ),
              ),
        ),
      ),
  ];
};

const googleAccount = (model: Model, h: Builder) =>
  h.div.class("flex items-center justify-between gap-3 border-t border-border/60 pt-4").children(
    h.p.class("text-sm font-medium").children("Google Calendar"),
    h.button
      .attr("type", "button")
      .class(buttonClass("outline", "sm"))
      .disabled(model.connecting)
      .on("click", act(model.page === "calendar" ? "logout" : "connect"))
      .children(
        model.page === "calendar" ? "Disconnect" : model.connecting ? "Connecting…" : "Connect",
        h.span.class("sr-only").children(" Google Calendar"),
      ),
  );

const settingsSelect = (
  h: Builder,
  id: string,
  label: string,
  value: string,
  options: readonly string[],
  field: "fontSize" | "density",
) =>
  h.label
    .attr("for", id)
    .class("grid gap-1.5 text-sm font-medium")
    .children(
      label,
      h.select
        .id(id)
        .value(value)
        .class(inputClass("capitalize"))
        .on("change", ({ value: next }) => Message.ChangedSetting({ field, value: next }))
        .children(options.map((option) => h.option.attr("value", option).children(option))),
    );

const settingsBody = (model: Model, h: Builder) => [
  dialogHeader(h, "Settings", `Julian ${buildLabel(BUILD_INFO)}`),
  h.div
    .class("grid gap-4")
    .children(
      settingsSelect(
        h,
        "font-size",
        "Font size",
        model.fontSize,
        ["small", "medium", "large"],
        "fontSize",
      ),
      settingsSelect(h, "density", "Density", model.density, ["comfortable", "compact"], "density"),
      googleAccount(model, h),
    ),
  dialogFooter(
    h,
    h.button
      .attr("type", "button")
      .class(buttonClass("ghost"))
      .on("click", act("help"))
      .children("Keyboard shortcuts"),
    h.button
      .attr("type", "button")
      .class(buttonClass("outline"))
      .on("click", act("theme"))
      .children(`Switch to ${nextThemeMode(model.theme)} theme`),
  ),
];

const dialogLabel = (dialog: Model["dialog"]) =>
  dialog === "create"
    ? "New event"
    : dialog === "edit"
      ? "Edit event"
      : dialog === "move"
        ? "Move event"
        : dialog === "delete"
          ? "Delete event?"
          : dialog === "help"
            ? "Keyboard shortcuts"
            : dialog === "commands"
              ? "Commands"
              : dialog === "calendars"
                ? "Calendars"
                : dialog === "go-to-date"
                  ? "Go to date"
                  : "Settings";

const panelWidth = (dialog: Model["dialog"]) =>
  dialog === "help"
    ? "sm:max-w-3xl"
    : dialog === "move" || dialog === "go-to-date"
      ? "sm:max-w-sm"
      : dialog === "commands"
        ? "overflow-hidden p-0 sm:max-w-lg"
        : "sm:max-w-md";

const dialogBody = (model: Model, h: Builder) =>
  model.dialog === "create" || model.dialog === "edit"
    ? eventForm(model, h)
    : model.dialog === "move"
      ? moveForm(model, h)
      : model.dialog === "delete"
        ? deleteBody(model, h)
        : model.dialog === "help"
          ? helpBody(model, h)
          : model.dialog === "commands"
            ? commandsBody(model, h)
            : model.dialog === "go-to-date"
              ? goToDateForm(model, h)
              : settingsBody(model, h);

// One modal dialog shows every overlay. The Model opens and closes it; Escape
// and other close requests arrive as `cancel`.
export const dialogView = (model: Model, h: Builder) => {
  const panel = model.dialog === "calendars";
  return h.dialog
    .id("app-dialog")
    .attr("aria-label", dialogLabel(model.dialog))
    .attr("tabindex", "-1")
    .attr("data-calendars-panel", panel ? "" : undefined)
    .modal(model.dialog !== "none")
    .on("cancel", act("close-dialog"))
    .class(
      "m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-foreground backdrop:bg-transparent",
    )
    .children(
      model.dialog !== "none" && [
        h.button
          .attr("type", "button")
          .attr("tabindex", "-1")
          .attr("aria-label", panel ? "Close calendars" : "Close dialog backdrop")
          .class(
            cn(
              "fixed inset-0 z-50 animate-in bg-black/50 fade-in-0",
              panel && "bg-black/40 md:bg-transparent",
            ),
          )
          .on("click", act("close-dialog")),
        panel
          ? h.section
              .attr("data-slot", "dialog-content")
              .onMount(KeepFocusInside())
              .class(
                "fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto border-r border-border/60 bg-card p-3 shadow-xl scrollbar-minimal md:top-[calc(var(--titlebar-height)+3.75rem)] md:bottom-auto md:left-3 md:max-h-[calc(100dvh-5rem)] md:rounded-lg md:border xl:left-7",
              )
              .children(calendarsPanel(model, h))
          : h.section
              .attr("data-slot", "dialog-content")
              .onMount(KeepFocusInside())
              .class(
                cn(
                  "fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] animate-in gap-4 rounded-lg border bg-background p-6 shadow-lg duration-200 outline-none fade-in-0 zoom-in-95",
                  panelWidth(model.dialog),
                ),
              )
              .children(
                dialogBody(model, h),
                h.button
                  .id("dialog-close")
                  .ref(DialogClose)
                  .attr("type", "button")
                  .on("click", act("close-dialog"))
                  .class(
                    cn(
                      "absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden",
                      model.dialog === "commands" && "top-3.5",
                    ),
                  )
                  .children(icon(h, X, "size-4"), h.span.class("sr-only").children("Close")),
              ),
      ],
    );
};
