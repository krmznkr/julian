import { describe, expect, it } from "vitest";
import { buildDemoYear } from "@/demo/demo-data";
import { init, update, type AppCommand, type Result } from "./app";
import { LoadYear } from "./commands";
import { Message, eventKey, initialModel, type Model } from "./model";
import { MainContent } from "./refs";

const demo = buildDemoYear(2026, new Date(2026, 2, 10));
const seed: Model = {
  ...initialModel("/demo/2026?month=3&day=10"),
  ...demo,
  page: "demo",
  year: 2026,
  today: "2026-03-10",
  date: "2026-03-10",
  yearInput: "2026",
  loading: false,
  hydrated: true,
  loadId: 1,
  selectedCalendarIds: demo.calendars.map((calendar) => calendar.id),
};
const action = (model: Model, name: Parameters<typeof Message.ClickedAction>[0]["action"]) =>
  update(model, Message.ClickedAction({ action: name }));
const key = (
  model: Model,
  value: string,
  extras: Partial<Parameters<typeof Message.PressedKey>[0]> = {},
) =>
  update(
    model,
    Message.PressedKey({
      key: value,
      code: value,
      shift: false,
      alt: false,
      mod: false,
      area: "grid",
      ...extras,
    }),
  );
const args = (command: AppCommand | undefined) =>
  command && "args" in command ? (command.args as Readonly<Record<string, unknown>>) : undefined;
const names = (result: Result) =>
  result.commands?.map((command) => ("name" in command ? command.name : "interrupt"));
const firstArgs = (result: Result) => args(result.commands?.[0]);
const bootInfo = {
  href: "/demo",
  today: "2026-03-10",
  connected: false,
  width: 1200,
  theme: "system" as const,
  sidebarCollapsed: false,
  fontSize: "medium",
  density: "comfortable",
  platform: "Linux",
  reducedMotion: true,
};

describe("application lifecycle", () => {
  it("focuses the skip-link target and ignores unchanged scroll windows", () => {
    expect(
      firstArgs(update(seed, Message.ClickedLink({ href: "/demo#main-content", internal: true }))),
    ).toMatchObject({ ref: MainContent });
    expect(
      update(seed, Message.ScrolledGrid({ first: seed.firstMonth, last: seed.lastMonth })).model,
    ).toBe(seed);
  });
  it("keeps marketing navigation separate from calendar history and reports auth failures", () => {
    const home = update(seed, Message.ClickedLink({ href: "/home", internal: true }));
    expect(names(home)).toEqual(["julian/LeavePage"]);
    const demoLink = update(seed, Message.ClickedLink({ href: "/demo/2027", internal: true }));
    expect(names(demoLink)).toEqual(["julian/Navigate"]);
    expect(firstArgs(demoLink)).toEqual({ href: "/demo/2027", replace: false });
    const google = update(
      seed,
      Message.ClickedLink({ href: "https://calendar.google.com/", internal: false }),
    );
    expect(names(google)).toEqual(["julian/LeavePage"]);
    const failed = update(
      { ...seed, connecting: true },
      Message.FailedAuth({ error: "Denied" }),
    ).model;
    expect(failed).toMatchObject({ connecting: false, error: "Denied" });
    expect(action(failed, "dismiss-error").model.error).toBeNull();
    expect(action(seed, "connect").model.connecting).toBe(true);
    expect(names(action(seed, "logout"))).toEqual(["julian/Auth"]);
    expect(update(seed, Message.LoggedOut()).model.page).toBe("signed-out");
    expect(names(update({ ...seed, page: "callback" }, Message.SucceededAuth()))).toEqual([
      "julian/LeavePage",
    ]);
    expect(update(seed, Message.SucceededAuth()).model).toBe(seed);
    expect(update(seed, Message.ChangedSystemTheme({ dark: true })).commands).toHaveLength(1);
    expect(
      update({ ...seed, theme: "light" }, Message.ChangedSystemTheme({ dark: true })).commands,
    ).toBeUndefined();
  });

  it("shows signed-out and invalid routes without loading calendar data", () => {
    const signedOut = update(
      { ...seed, page: "signed-out" },
      Message.ChangedUrl({ href: "/2026/07" }),
    );
    expect(signedOut.model).toMatchObject({ page: "signed-out", date: "2026-07-01" });
    expect(firstArgs(signedOut)).toMatchObject({ href: "/2026?month=7&day=1&details=false" });
    expect(update(seed, Message.ChangedUrl({ href: "/invalid" })).model.page).toBe("not-found");
  });

  it("runs the tour through real transitions and stops on user input", () => {
    const started = action(seed, "tour").model;
    const first = update(started, Message.AdvancedTour({ step: 1 })).model;
    expect(first).toMatchObject({ tour: 1, details: true });
    const second = update(first, Message.AdvancedTour({ step: 2 })).model;
    expect(second).toMatchObject({ tour: 2, dialog: "create", titleInput: "Dinner with friends" });
    expect(names(update(second, Message.AdvancedTour({ step: 20 })))?.[0]).toBe(
      "julian/MutateEvent",
    );
    const third = update(second, Message.AdvancedTour({ step: 3 })).model;
    expect(third.dialog).toBe("commands");
    expect(update(third, Message.AdvancedTour({ step: 4 })).model).toMatchObject({
      tourRunning: false,
      dialog: "none",
    });
    expect(action(first, "tour").model.tourRunning).toBe(false);
    expect(key(first, "ArrowDown").model.tourRunning).toBe(false);
    expect(update(seed, Message.AdvancedTour({ step: 1 })).model).toBe(seed);
    expect(firstArgs(action(seed, "reset-demo"))).toMatchObject({ reset: true });
  });
  it("boots routing without keeping an OAuth code in the model", () => {
    expect(names(init())).toEqual(["julian/Boot"]);
    expect(
      update(seed, Message.ChangedUrl({ href: "/auth/callback?code=private-value" })).model.href,
    ).toBe("/auth/callback");
    const boot = update(initialModel(), Message.Booted(bootInfo));
    expect(boot.model).toMatchObject({
      page: "demo",
      date: "2026-03-10",
      loading: true,
      loadId: 1,
    });
    expect(names(boot)).toContain("julian/LoadYear");
    const callback = update(
      initialModel(),
      Message.Booted({
        ...bootInfo,
        href: "/auth/callback",
        theme: "light",
        density: "compact",
        platform: "MacIntel",
        reducedMotion: false,
      }),
    );
    expect(callback.model.href).toBe("/auth/callback");
    expect(names(callback)).toContain("julian/Auth");
  });
  it("ignores stale loads and exposes partial-source failures", () => {
    const loading = action(seed, "refresh").model;
    const loaded = Message.SucceededLoad({
      id: loading.loadId,
      year: 2026,
      ...demo,
      selectedCalendarIds: seed.selectedCalendarIds,
      failures: [{ source: "Tasks", message: "Offline" }],
    });
    expect(update(seed, loaded).model).toBe(seed);
    const success = update(loading, loaded).model;
    expect(success.failures).toHaveLength(1);
    expect(success.status).toContain("Some calendars");
    expect(
      update(loading, Message.FailedLoad({ id: loading.loadId, year: 2025, error: "Late" })).model,
    ).toBe(loading);
    expect(
      update(loading, Message.FailedLoad({ id: loading.loadId, year: 2026, error: "Offline" }))
        .model.error,
    ).toBe("Offline");
  });
  it("supersedes a load in flight with a newer one", () => {
    // Switch mode: the runtime interrupts the earlier run when a newer one starts.
    expect(LoadYear.mode).toBe("switch");
    const firstLoad = action(seed, "refresh");
    expect(names(firstLoad)).toEqual(["julian/LoadYear"]);
    const second = action(firstLoad.model, "refresh");
    expect(names(second)).toEqual(["julian/LoadYear"]);
    expect(firstArgs(second)).toMatchObject({ id: second.model.loadId });
    expect(second.model.loadId).toBe(firstLoad.model.loadId + 1);
  });
  it("loads more months as scrolling reaches the last loaded column", () => {
    // Not yet near the end: nothing to load.
    expect(names(update(seed, Message.ScrolledGrid({ first: 4, last: 9 })))).toBeUndefined();
    const reached = update(seed, Message.ScrolledGrid({ first: 10, last: 14 }));
    expect(reached.model.extending).toBe("loading");
    expect(names(reached)).toEqual(["julian/ExtendYear"]);
    expect(firstArgs(reached)).toEqual({ year: 2026, id: 1, demo: true, from: 15, to: 21 });
    // One span at a time.
    expect(
      names(update(reached.model, Message.ScrolledGrid({ first: 11, last: 16 }))),
    ).toBeUndefined();

    const known = seed.events[0]!;
    const later = { ...known, id: "later", start: "2027-06-02", end: "2027-06-03" };
    const extended = update(
      { ...reached.model, lastMonth: 16 },
      Message.SucceededExtend({
        id: 1,
        year: 2026,
        from: 15,
        to: 21,
        events: [known, later],
        failures: [{ source: "tasks", message: "Offline" }],
      }),
    );
    expect(extended.model.columns).toBe(21);
    expect(extended.model.events.filter((event) => event.id === known.id)).toHaveLength(1);
    expect(extended.model.events).toContainEqual(later);
    expect(extended.model.failures).toEqual([{ source: "tasks", message: "Offline" }]);
    // Still idle and short of the new end: no chained load.
    expect(extended.model.extending).toBe("idle");
    expect(names(extended)).toBeUndefined();
  });
  it("drops stale spans and stops retrying a failed one until the next load", () => {
    const reached = update(seed, Message.ScrolledGrid({ first: 10, last: 14 })).model;
    const span = { id: 1, year: 2026, from: 15, to: 21, events: [], failures: [] };
    expect(update(reached, Message.SucceededExtend({ ...span, id: 0 })).model).toBe(reached);
    expect(update(reached, Message.SucceededExtend({ ...span, year: 2027 })).model).toBe(reached);
    expect(update(reached, Message.SucceededExtend({ ...span, from: 12 })).model).toBe(reached);
    const failed = update(
      reached,
      Message.FailedExtend({ id: 1, year: 2026, from: 15, error: "Offline" }),
    ).model;
    expect(failed.extending).toBe("failed");
    expect(failed.error).toContain("Offline");
    expect(names(update(failed, Message.ScrolledGrid({ first: 11, last: 15 })))).toBeUndefined();
    // A refresh reloads every column scrolled through and may extend again.
    const refreshed = action({ ...failed, columns: 21 }, "refresh");
    expect(refreshed.model.extending).toBe("idle");
    expect(firstArgs(refreshed)).toMatchObject({ year: 2026, columns: 21 });
  });
  it("extends the timeline near its end and starts a new year from its own months", () => {
    const timeline = { ...seed, mode: "timeline" as const };
    const near = Message.ScrolledTimeline({ nearEnd: true });
    expect(names(update(timeline, near))).toEqual(["julian/ExtendYear"]);
    expect(names(update(timeline, Message.ScrolledTimeline({ nearEnd: false })))).toBeUndefined();
    expect(names(update({ ...timeline, printing: true }, near))).toBeUndefined();
    // Parked at the edge through a refresh (or Retry), the finished load extends it.
    const refreshing = update({ ...timeline, loading: true }, near);
    expect(names(refreshing)).toBeUndefined();
    const reloading = action(refreshing.model, "refresh").model;
    const reloaded = update(
      reloading,
      Message.SucceededLoad({
        id: reloading.loadId,
        year: 2026,
        ...demo,
        selectedCalendarIds: seed.selectedCalendarIds,
        failures: [],
      }),
    );
    expect(names(reloaded)).toEqual(["julian/ExtendYear"]);
    const moved = update({ ...seed, columns: 33 }, Message.ClickedDate({ date: "2028-02-01" }));
    expect(moved.model.year).toBe(2028);
    expect(moved.model.columns).toBe(15);
    expect(
      args(
        moved.commands?.find((command) => "name" in command && command.name === "julian/LoadYear"),
      ),
    ).toMatchObject({ columns: 15 });
  });
  it("stops adding months after the last calendar year", () => {
    const last = { ...seed, year: 2100, date: "2100-12-01", columns: 12 };
    expect(names(update(last, Message.ScrolledGrid({ first: 9, last: 14 })))).toBeUndefined();
  });
  it("follows copied URLs and browser back/forward", () => {
    const changed = update(
      seed,
      Message.ChangedUrl({ href: "/demo/2027/02?day=28&details=true&view=timeline" }),
    ).model;
    expect(changed).toMatchObject({
      year: 2027,
      date: "2027-02-28",
      mode: "timeline",
      details: true,
      loading: true,
    });
    expect(
      update(changed, Message.ChangedUrl({ href: "/demo/2026?month=3&day=10" })).model.date,
    ).toBe("2026-03-10");
  });
  it("persists calendar selection without discarding data", () => {
    const hidden = update(seed, Message.ClickedCalendar({ id: "demo-work" }));
    expect(hidden.model.selectedCalendarIds).not.toContain("demo-work");
    expect(hidden.model.events).toBe(seed.events);
    expect(names(hidden)).toEqual(["julian/PersistSelection"]);
    expect(
      update(hidden.model, Message.ClickedCalendar({ id: "demo-work" })).model.selectedCalendarIds,
    ).toContain("demo-work");
  });
});

describe("keyboard and dialog behavior", () => {
  // Below 1024px each month is a column, and the arrows follow.
  const columns: Model = { ...seed, width: 900 };
  it.each([
    ["ArrowDown", "2026-03-11"],
    ["ArrowUp", "2026-03-09"],
    ["ArrowLeft", "2026-02-10"],
    ["ArrowRight", "2026-04-10"],
    ["Home", "2026-03-01"],
    ["End", "2026-03-31"],
    ["PageDown", "2026-03-17"],
    ["PageUp", "2026-03-03"],
  ])("moves focus with %s where months are columns", (value, date) =>
    expect(key(columns, value).model.date).toBe(date),
  );
  it.each([
    ["ArrowRight", {}, "2026-03-11"],
    ["ArrowLeft", {}, "2026-03-09"],
    ["ArrowDown", {}, "2026-04-10"],
    ["ArrowUp", {}, "2026-02-10"],
    ["ArrowRight", { shift: true }, "2026-03-17"],
    ["ArrowUp", { shift: true }, "2025-12-10"],
    ["ArrowDown", { alt: true }, "2026-04-10"],
    ["ArrowRight", { alt: true }, "2027-03-10"],
  ] as const)("moves with %s %o where months are rows", (value, modifiers, date) =>
    expect(key(seed, value, modifiers).model.date).toBe(date),
  );
  it("mounts the whole year as rows, and keeps rows already scrolled to", () => {
    expect(key(seed, "ArrowDown").model).toMatchObject({ firstMonth: 0, lastMonth: 11 });
    expect(key({ ...seed, lastMonth: 16 }, "ArrowDown").model.lastMonth).toBe(16);
    expect(key({ ...seed, lastMonth: 16 }, "ArrowRight", { alt: true }).model.lastMonth).toBe(11);
  });
  it("brings the active day back when the window swaps rows and columns", () => {
    const narrow = update(seed, Message.ChangedViewport({ width: 900 }));
    expect(narrow.model).toMatchObject({ width: 900, firstMonth: 0, lastMonth: 5 });
    expect(names(narrow)).toEqual(["RevealDate"]);
    expect(names(update(seed, Message.ChangedViewport({ width: 1300 })))).toBeUndefined();
    expect(names(update(seed, Message.ChangedPrint({ printing: true })))).toBeUndefined();
    expect(
      names(update({ ...seed, printing: true }, Message.ChangedPrint({ printing: false }))),
    ).toEqual(["RevealDate"]);
  });
  it("steps from December into the next year's January, which the grid previews", () => {
    const december = { ...columns, date: "2026-12-31", firstMonth: 8, lastMonth: 14 };
    const next = key(december, "ArrowRight");
    expect(next.model.date).toBe("2027-01-31");
    expect(next.model.year).toBe(2027);
    expect(next.model.loading).toBe(true);
    expect(key({ ...columns, date: "2026-01-31" }, "ArrowLeft").model.date).toBe("2025-12-31");
    expect(key({ ...columns, date: "2026-11-30" }, "ArrowRight", { shift: true }).model.date).toBe(
      "2027-02-28",
    );
  });
  it("opens an event from the preview months in its own year", () => {
    const preview = {
      ...seed.events[0]!,
      id: "preview",
      start: "2027-02-03",
      end: "2027-02-04",
    };
    const result = update(
      { ...seed, events: [...seed.events, preview] },
      Message.ClickedEvent({ key: eventKey(preview) }),
    );
    expect(result.model.date).toBe("2027-02-03");
    expect(result.model.selectedKey).toBe(eventKey(preview));
  });
  it("supports modifier navigation and day/month typeahead", () => {
    expect(key(columns, "ArrowDown", { shift: true }).model.date).toBe("2026-03-17");
    expect(key(seed, "ArrowRight", { alt: true }).model.year).toBe(2027);
    const first = key(seed, "2").model;
    expect(key(first, "5").model.date).toBe("2026-03-25");
    expect(key(seed, "&", { shift: true, code: "Digit7" }).model.date).toBe("2026-07-10");
    const waiting = key(seed, "1").model;
    expect(update(waiting, Message.ElapsedDigits({ id: waiting.digitId - 1 })).model).toBe(waiting);
    expect(update(waiting, Message.ElapsedDigits({ id: waiting.digitId })).model.date).toBe(
      "2026-03-01",
    );
  });
  it("opens details and keeps typing out of global shortcuts", () => {
    const opened = key(seed, "Enter").model;
    expect(opened.details).toBe(true);
    expect(opened.selectedKey).not.toBeNull();
    expect(key(opened, "Escape").model.details).toBe(false);
    expect(key(seed, "n", { area: "input" }).model.dialog).toBe("none");
    expect(key(seed, "n").model.dialog).toBe("create");
    expect(key(seed, "?", { shift: true }).model.dialog).toBe("help");
    expect(key(seed, "k", { mod: true }).model.dialog).toBe("commands");
    expect(key({ ...seed, query: "trip" }, "Escape", { area: "search" }).model.query).toBe("");
  });
  it("releases the modal drawer before focusing search or Commands", () => {
    const drawer = action({ ...seed, width: 390 }, "calendars").model;
    expect(drawer.dialog).toBe("calendars");
    expect(key(drawer, "/").model.dialog).toBe("none");
    expect(key(drawer, "k", { mod: true }).model.dialog).toBe("commands");
    expect(update(drawer, Message.ChangedViewport({ width: 1000 })).model.dialog).toBe("none");
  });
  it("opens editing only for writable events", () => {
    const readonly = seed.events.find((event) => event.calendarId === "__google_tasks__")!;
    const selected = { ...seed, selectedKey: eventKey(readonly) };
    expect(action(selected, "edit").model.dialog).toBe("none");
    expect(action(selected, "move").model.dialog).toBe("none");
    expect(action(selected, "delete").model.dialog).toBe("none");
  });
});

describe("writes and optimistic moves", () => {
  const event = seed.events.find((item) => item.title === "Deep work sprint")!;
  const selected: Model = { ...seed, selectedKey: eventKey(event), details: true };
  it("creates, edits and deletes through commands, retaining failures for retry", () => {
    const create = action(seed, "create").model;
    expect(action(create, "submit").model.dialogError).toContain("title");
    const typing = update(
      create,
      Message.ChangedField({ field: "titleInput", value: "Dinner" }),
    ).model;
    const submitting = action(typing, "submit");
    expect(submitting.model.busy).toBe(true);
    expect(names(submitting)).toEqual(["julian/MutateEvent"]);
    expect(action(submitting.model, "close-dialog").model).toEqual(submitting.model);
    const failed = update(
      submitting.model,
      Message.FailedMutation({ year: 2026, error: "Offline" }),
    ).model;
    expect(failed).toMatchObject({ busy: false, dialogError: "Offline", titleInput: "Dinner" });
    const created = update(
      failed,
      Message.SucceededMutation({
        year: 2026,
        operation: "create",
        event: { ...event, id: "new", title: "Dinner" },
        key: null,
        title: "Dinner",
      }),
    ).model;
    expect(created.events.some((item) => item.id === "new")).toBe(true);
    const edited = update(
      created,
      Message.SucceededMutation({
        year: 2026,
        operation: "edit",
        event,
        key: null,
        title: "Renamed",
      }),
    ).model;
    expect(edited.events.find((item) => eventKey(item) === eventKey(event))?.title).toBe("Renamed");
    const deleted = update(
      edited,
      Message.SucceededMutation({ year: 2026, operation: "delete", event, key: null, title: "" }),
    ).model;
    expect(deleted.events.some((item) => eventKey(item) === eventKey(event))).toBe(false);
  });
  it("updates immediately, protects pending writes during reload, and rolls back only its event", () => {
    const opened = action(selected, "move").model;
    const moving = action({ ...opened, moveDate: "2026-11-10" }, "submit").model;
    expect(moving.events.find((item) => eventKey(item) === eventKey(event))?.start).toBe(
      "2026-11-10",
    );
    expect(moving.pending).toHaveLength(1);
    expect(
      action({ ...moving, dialog: "move", moveDate: "2026-11-15" }, "submit").model.pending,
    ).toHaveLength(1);
    const reload = update(
      moving,
      Message.SucceededLoad({
        id: moving.loadId,
        year: 2026,
        ...demo,
        selectedCalendarIds: moving.selectedCalendarIds,
        failures: [],
      }),
    ).model;
    expect(reload.events.find((item) => eventKey(item) === eventKey(event))?.start).toBe(
      "2026-11-10",
    );
    const failed = update(reload, Message.FailedMove({ id: 0, error: "Offline" })).model;
    expect(failed.events.find((item) => eventKey(item) === eventKey(event))?.start).toBe(
      event.start,
    );
    expect(failed.error).toContain("Original dates restored");
    expect(failed.pending).toEqual([]);
  });
  it("does not apply an old year's write result to a new year", () => {
    const moving = action(
      { ...action(selected, "move").model, moveDate: "2026-11-10" },
      "submit",
    ).model;
    const next = action(moving, "next-year").model;
    expect(update(next, Message.FailedMove({ id: 0, error: "Late" })).model.events).toEqual(
      next.events,
    );
    expect(
      update(
        next,
        Message.SucceededMutation({
          year: 2026,
          operation: "create",
          event,
          key: null,
          title: "Old",
        }),
      ).model,
    ).toBe(next);
  });
});
