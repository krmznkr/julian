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
  it.each([
    ["ArrowDown", "2026-03-11"],
    ["ArrowUp", "2026-03-09"],
    ["ArrowLeft", "2026-02-10"],
    ["ArrowRight", "2026-04-10"],
    ["Home", "2026-03-01"],
    ["End", "2026-03-31"],
    ["PageDown", "2026-03-17"],
    ["PageUp", "2026-03-03"],
  ])("moves focus with %s", (value, date) => expect(key(seed, value).model.date).toBe(date));
  it("steps from December into the next year's January, which the grid previews", () => {
    const december = { ...seed, date: "2026-12-31", firstMonth: 8, lastMonth: 14 };
    const next = key(december, "ArrowRight");
    expect(next.model.date).toBe("2027-01-31");
    expect(next.model.year).toBe(2027);
    expect(next.model.loading).toBe(true);
    expect(key({ ...seed, date: "2026-01-31" }, "ArrowLeft").model.date).toBe("2025-12-31");
    expect(key({ ...seed, date: "2026-11-30" }, "ArrowRight", { shift: true }).model.date).toBe(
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
    expect(key(seed, "ArrowDown", { shift: true }).model.date).toBe("2026-03-17");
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
