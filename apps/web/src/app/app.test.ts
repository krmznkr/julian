import { describe, expect, it } from "vitest";
import { columnOf } from "@julian/domain";
import { buildDemoYear } from "@/demo/demo-data";
import { init, update, type AppCommand, type Result } from "./app";
import { LoadYear } from "./commands";
import { Message, eventKey, initialModel, isLoading, selectedDays, type Model } from "./model";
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
  loadedYears: [2026, 2025, 2027],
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
const loads = (result: Result) =>
  (result.commands ?? [])
    .filter((command) => "name" in command && command.name === "julian/LoadYear")
    .map(args);
const scroll = (model: Model, first: number, last: number) =>
  update(model, Message.ScrolledGrid({ first, last }));
const loaded = (year: number, events: Model["events"] = [], id = 1) =>
  Message.SucceededLoad({
    id,
    year,
    events,
    calendars: demo.calendars,
    selectedCalendarIds: seed.selectedCalendarIds,
    failures: [],
  });
const names = (result: Result) =>
  result.commands?.map((command) => ("name" in command ? command.name : "interrupt"));
const firstArgs = (result: Result) => args(result.commands?.[0]);
const bootInfo = {
  href: "/demo",
  today: "2026-03-10",
  connected: false,
  width: 1200,
  theme: "system" as const,
  fontSize: "medium",
  density: "comfortable",
  platform: "Linux",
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
      loadingYear: 2026,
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
      }),
    );
    expect(callback.model.href).toBe("/auth/callback");
    expect(names(callback)).toContain("julian/Auth");
  });
  it("ignores stale loads and exposes partial-source failures", () => {
    const loading = action(seed, "refresh").model;
    const answer = Message.SucceededLoad({
      id: loading.loadId,
      year: 2026,
      ...demo,
      selectedCalendarIds: seed.selectedCalendarIds,
      failures: [{ source: "calendar:work", message: "Offline" }],
    });
    expect(update(seed, answer).model).toBe(seed);
    const success = update(loading, answer).model;
    expect(success.failures).toHaveLength(1);
    expect(success.status).toContain("Some calendars");
    expect(
      update(loading, Message.FailedLoad({ id: loading.loadId, year: 2025, error: "Late" })).model,
    ).toBe(loading);
    expect(
      update(loading, Message.FailedLoad({ id: loading.loadId, year: 2026, error: "Offline" }))
        .model.error,
    ).toBe("Could not load 2026: Offline");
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
  it("loads the years around the one on screen, nearest first and one at a time", () => {
    const booted = update(initialModel(), Message.Booted(bootInfo));
    expect(loads(booted)).toEqual([expect.objectContaining({ year: 2026, fresh: true, delay: 0 })]);
    const first = update(booted.model, loaded(2026, seed.events));
    expect(first.model).toMatchObject({ hydrated: true, loadedYears: [2026], loadingYear: 2027 });
    // The empty grid opened on its day already; filling it in must not scroll it.
    expect(names(booted)).toContain("RevealDate");
    expect(names(first)).toEqual(["julian/LoadYear"]);
    expect(loads(first)).toEqual([expect.objectContaining({ year: 2027, fresh: false })]);
    const second = update(first.model, loaded(2027));
    expect(loads(second)).toEqual([expect.objectContaining({ year: 2025 })]);
    // Loading ahead never scrolls the grid.
    expect(names(second)).toEqual(["julian/LoadYear"]);
    const third = update(second.model, loaded(2025));
    expect(third.model).toMatchObject({ loadedYears: [2026, 2027, 2025], loadingYear: null });
    expect(names(third)).toEqual([]);
  });
  it("follows scrolling into earlier and later years", () => {
    const back = scroll(seed, columnOf(2024, 6), columnOf(2025, 5));
    expect(back.model).toMatchObject({ year: 2024, yearInput: "2024", date: seed.date });
    expect(names(back)).toEqual(["julian/LoadYear", "SettleScroll"]);
    // It waits, so a year a fast scroll only passes is never asked for.
    expect(loads(back)[0]).toMatchObject({ year: 2024, delay: 150 });
    // A row further the same year is still wanted, so its load carries on.
    const further = scroll(back.model, columnOf(2024, 5), columnOf(2025, 4));
    expect(names(further)).toEqual(["SettleScroll"]);
    // Far past it, the new year takes over.
    const past = scroll(further.model, columnOf(2010, 0), columnOf(2010, 11));
    expect(loads(past)[0]).toMatchObject({ year: 2010 });
    // The superseded year's answer is still good when it arrives anyway.
    const late = update(past.model, loaded(2024, [], 1)).model;
    expect(late).toMatchObject({ loadedYears: [2026, 2025, 2027, 2024], loadingYear: 2010 });
    expect(scroll(seed, columnOf(2027, 0), columnOf(2027, 11)).model.year).toBe(2027);
  });
  it("moves the active day and the link along once scrolling leaves them behind", () => {
    const scrolled = scroll(seed, columnOf(2030, 6), columnOf(2031, 5)).model;
    const settled = update(scrolled, Message.SettledScroll());
    expect(settled.model.date).toBe("2031-03-10");
    expect(settled.commands?.map(args)).toEqual([
      { href: "/demo/2031?month=3&day=10&details=false", replace: true },
    ]);
    // The link comes back as a route that is already on screen, so nothing scrolls.
    const echoed = update(
      settled.model,
      Message.ChangedUrl({ href: "/demo/2031?month=3&day=10&details=false" }),
    );
    expect(names(echoed)).not.toContain("RevealDate");
    // Three columns do not include March: the middle one takes over.
    const phone = scroll({ ...seed, width: 390 }, columnOf(2027, 7), columnOf(2027, 9)).model;
    expect(update(phone, Message.SettledScroll()).model.date).toBe("2027-09-10");
    // The active day stays while it is on screen, or while its details are open.
    expect(update(seed, Message.SettledScroll()).model).toBe(seed);
    const open = { ...scrolled, details: true };
    expect(update(open, Message.SettledScroll()).model).toBe(open);
  });
  it("stops loading at the ends of the calendar", () => {
    const end = { ...seed, loadedYears: [2100, 2099] };
    expect(names(scroll(end, columnOf(2100, 0), columnOf(2100, 11)))).toEqual(["SettleScroll"]);
    const start = { ...seed, loadedYears: [1970, 1971] };
    expect(names(scroll(start, columnOf(1970, 0), columnOf(1970, 11)))).toEqual(["SettleScroll"]);
    const last = { ...seed, year: 2100, date: "2100-03-10" };
    expect(action(last, "next-year").model).toEqual(last);
  });
  it("shares events between years without copies, and lets a refresh replace them", () => {
    const known = seed.events[0]!;
    const overNewYear = { ...known, id: "cabin", start: "2026-12-30", end: "2027-01-03" };
    const gone = { ...known, id: "gone", start: "2026-05-01", end: "2026-05-02" };
    const model = {
      ...seed,
      events: [overNewYear, gone],
      loadedYears: [2026],
      loadingYear: 2027,
    };
    const next = update(model, loaded(2027, [{ ...overNewYear, title: "Old copy" }])).model;
    expect(next.events).toEqual([overNewYear, gone]);
    const refreshing = action(next, "refresh");
    expect(refreshing.model.events).toBe(next.events);
    expect(loads(refreshing)[0]).toMatchObject({ year: 2026, fresh: true });
    const renamed = { ...overNewYear, title: "Renamed" };
    const refreshed = update(refreshing.model, loaded(2026, [renamed], 2)).model;
    expect(refreshed.events).toEqual([renamed]);
  });
  it("keeps a failed year off until the next refresh, and fails quietly off screen", () => {
    const away = scroll(seed, columnOf(2030, 0), columnOf(2030, 11)).model;
    const failed = update(away, Message.FailedLoad({ id: 1, year: 2030, error: "Offline" })).model;
    expect(failed).toMatchObject({ failedYears: [2030], error: "Could not load 2030: Offline" });
    expect(isLoading(failed)).toBe(false);
    expect(loads(scroll(failed, columnOf(2030, 1), columnOf(2031, 0)))[0]).toMatchObject({
      year: 2031,
    });
    expect(loads(action(failed, "refresh"))[0]).toMatchObject({ year: 2030 });
    const ahead = { ...seed, loadedYears: [2026], loadingYear: 2027 };
    expect(
      update(ahead, Message.FailedLoad({ id: 1, year: 2027, error: "Offline" })).model,
    ).toMatchObject({ failedYears: [], loadingYear: null, error: null });
  });
  it("follows copied URLs and browser back/forward", () => {
    const changed = update(
      seed,
      Message.ChangedUrl({ href: "/demo/2027/02?day=28&details=true" }),
    ).model;
    expect(changed).toMatchObject({
      year: 2027,
      date: "2027-02-28",
      details: true,
      firstMonth: columnOf(2027, 0),
      lastMonth: columnOf(2027, 11),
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
    ["ArrowRight", { shift: true, alt: true }, "2026-03-17"],
    ["ArrowLeft", { shift: true, alt: true }, "2026-03-03"],
    ["ArrowDown", { shift: true, alt: true }, "2027-03-10"],
    ["ArrowUp", { shift: true, alt: true }, "2025-03-10"],
    ["PageDown", { shift: true }, "2027-03-10"],
    ["PageUp", { shift: true }, "2025-03-10"],
  ] as const)("moves with %s %o where months are rows", (value, modifiers, date) =>
    expect(key(seed, value, modifiers).model.date).toBe(date),
  );
  it("stays put for a nearby row, and shows a far day's whole year", () => {
    const near = key({ ...seed, date: "2026-12-10" }, "ArrowDown");
    expect(near.model).toMatchObject({ date: "2027-01-10", year: 2026 });
    expect(near.model.firstMonth).toBe(seed.firstMonth);
    expect(near.commands?.map(args)).toContainEqual(
      expect.objectContaining({ date: "2027-01-10", wholeYear: false }),
    );
    const far = action(scroll(seed, columnOf(2031, 3), columnOf(2032, 2)).model, "today");
    expect(far.model).toMatchObject({ year: 2026, firstMonth: columnOf(2026, 0) });
    expect(far.commands?.map(args)).toContainEqual(
      expect.objectContaining({ date: "2026-03-10", wholeYear: true }),
    );
  });
  it("steps years from the one scrolled to", () => {
    const scrolled = scroll(seed, columnOf(2030, 0), columnOf(2030, 11)).model;
    expect(action(scrolled, "next-year").model.date).toBe("2031-03-10");
    // Leaving the year field untouched does not jump back to January.
    expect(update(scrolled, Message.SubmittedYear()).commands).toBeUndefined();
    expect(names(key(scrolled, "Escape"))).not.toContain("RevealDate");
  });
  it("brings the active day back when the window swaps rows and columns", () => {
    const narrow = update(seed, Message.ChangedViewport({ width: 900 }));
    expect(narrow.model).toMatchObject({
      width: 900,
      firstMonth: columnOf(2026, 0),
      lastMonth: columnOf(2026, 4),
    });
    expect(names(narrow)).toEqual(["RevealDate"]);
    expect(update(seed, Message.ChangedViewport({ width: 1300 })).commands).toBeUndefined();
    expect(names(update(seed, Message.ChangedPrint({ printing: true })))).toBeUndefined();
    expect(
      names(update({ ...seed, printing: true }, Message.ChangedPrint({ printing: false }))),
    ).toEqual(["RevealDate"]);
  });
  it("steps from December into the next year's January", () => {
    const december = { ...columns, date: "2026-12-31" };
    const next = key(december, "ArrowRight");
    expect(next.model.date).toBe("2027-01-31");
    expect(next.model.year).toBe(2027);
    expect(key({ ...columns, date: "2026-01-31" }, "ArrowLeft").model.date).toBe("2025-12-31");
  });
  it("opens an event from another year, or on the first month in view", () => {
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
    const long = { ...preview, id: "long", start: "2025-11-03", end: "2026-04-04" };
    const clipped = update(
      { ...seed, events: [long] },
      Message.ClickedEvent({ key: eventKey(long) }),
    );
    expect(clipped.model).toMatchObject({ date: "2026-01-01", selectedKey: eventKey(long) });
  });
  it("supports modifier navigation and day/month typeahead", () => {
    expect(key(columns, "ArrowRight", { shift: true, alt: true }).model.date).toBe("2026-03-17");
    expect(key(seed, "PageDown", { shift: true }).model.year).toBe(2027);
    const first = key(seed, "2").model;
    expect(key(first, "5").model.date).toBe("2026-03-25");
    expect(key(seed, "&", { shift: true, code: "Digit7" }).model.date).toBe("2026-07-10");
    const waiting = key(seed, "1").model;
    expect(update(waiting, Message.ElapsedDigits({ id: waiting.digitId - 1 })).model).toBe(waiting);
    expect(update(waiting, Message.ElapsedDigits({ id: waiting.digitId })).model.date).toBe(
      "2026-03-01",
    );
  });
  it("selects days with Shift and lets go of them on any other move", () => {
    const shift = { shift: true };
    const two = key(seed, "ArrowRight", shift).model;
    expect(two).toMatchObject({ date: "2026-03-11", rangeStart: "2026-03-10" });
    const month = key(two, "ArrowDown", shift).model;
    expect(selectedDays(month)).toEqual({ first: "2026-03-10", last: "2026-04-11" });
    // Back past where it began, the selection turns around.
    const turned = key(key(two, "ArrowLeft", shift).model, "ArrowLeft", shift).model;
    expect(selectedDays(turned)).toEqual({ first: "2026-03-09", last: "2026-03-10" });
    expect(key(two, "ArrowLeft", shift).model.rangeStart).toBeNull();
    expect(selectedDays(key(seed, "End", shift).model).last).toBe("2026-03-31");
    expect(selectedDays(key(columns, "ArrowDown", shift).model).last).toBe("2026-03-11");
    const clicked = update(seed, Message.SelectedThrough({ date: "2026-03-14" })).model;
    expect(clicked).toMatchObject({ rangeStart: "2026-03-10", details: false });
    // Selecting from open details closes them.
    expect(key({ ...seed, details: true }, "ArrowRight", shift).model).toMatchObject({
      details: false,
      rangeStart: "2026-03-10",
    });
    expect(key(two, "ArrowRight").model.rangeStart).toBeNull();
    expect(key(two, "Escape").model).toMatchObject({ date: "2026-03-11", rangeStart: null });
    // The link the selection wrote comes back as a route, and leaves it alone.
    const back = (href: string) => update(two, Message.ChangedUrl({ href })).model.rangeStart;
    expect(back("/demo/2026?month=3&day=11")).toBe("2026-03-10");
    expect(back("/demo/2026?month=3&day=20")).toBeNull();
    // Scrolling the selection out of view keeps it.
    const away = scroll(two, columnOf(2030, 0), columnOf(2030, 11)).model;
    expect(update(away, Message.SettledScroll()).model).toBe(away);
  });
  it("creates an event over the selected days, or up to a chosen last day", () => {
    const days = update(seed, Message.SelectedThrough({ date: "2026-03-07" })).model;
    const typed = (model: Model, moveDate = model.moveDate) =>
      action({ ...model, titleInput: "Trip", moveDate }, "submit");
    const open = key(days, "n").model;
    expect(open).toMatchObject({ dialog: "create", moveDate: "2026-03-10" });
    expect(firstArgs(typed(open))).toMatchObject({ date: "2026-03-07", lastDate: "2026-03-10" });
    const single = key(seed, "n").model;
    expect(firstArgs(typed(single))).toMatchObject({ date: seed.date, lastDate: seed.date });
    expect(firstArgs(typed(single, "2027-01-02"))).toMatchObject({ lastDate: "2027-01-02" });
    for (const last of ["2026-03-09", "", "2101-01-01"])
      expect(typed(single, last).model).toMatchObject({
        busy: false,
        dialogError: "Choose a last day on or after the first.",
      });
    // Cancelling keeps the days; a saved event lets go of them.
    expect(action(open, "close-dialog").model.rangeStart).toBe("2026-03-10");
    const event = { ...seed.events[0]!, id: "trip" };
    expect(
      update(
        typed(open).model,
        Message.SucceededMutation({ operation: "create", event, key: null, title: "Trip" }),
      ).model.rangeStart,
    ).toBeNull();
    // Going back to another day closes the form that was for this one.
    expect(
      update(open, Message.ChangedUrl({ href: "/demo/2026?month=5&day=1" })).model.dialog,
    ).toBe("none");
  });
  it("opens details and keeps typing out of global shortcuts", () => {
    const opened = key(seed, "Enter").model;
    expect(opened.details).toBe(true);
    expect(opened.selectedKey).not.toBeNull();
    expect(key(opened, "Escape").model.details).toBe(false);
    expect(key(seed, "n", { area: "input" }).model.dialog).toBe("none");
    expect(key(seed, "n").model.dialog).toBe("create");
    expect(key(seed, "?", { shift: true }).model.dialog).toBe("help");
    expect(key(seed, "k").model.dialog).toBe("commands");
    expect(key(action(seed, "help").model, "k").model.dialog).toBe("help");
    expect(key({ ...seed, query: "trip" }, "Escape", { area: "search" }).model.query).toBe("");
  });
  it("releases the calendars panel before focusing search or Commands", () => {
    const panel = key(seed, "c").model;
    expect(panel.dialog).toBe("calendars");
    expect(key(panel, "/").model.dialog).toBe("none");
    expect(key(panel, "k").model.dialog).toBe("commands");
    expect(key(panel, "c").model.dialog).toBe("none");
    expect(update(panel, Message.ChangedViewport({ width: 390 })).model.dialog).toBe("calendars");
  });
  it("toggles calendars by number in the calendars panel", () => {
    const panel = key(seed, "c").model;
    const first = seed.calendars[0]!.id;
    const hidden = key(panel, "1", { code: "Digit1", area: "panel" }).model;
    expect(hidden.selectedCalendarIds).not.toContain(first);
    expect(hidden).toMatchObject({ dialog: "calendars", date: seed.date });
    expect(key(hidden, "1", { code: "Digit1", area: "panel" }).model.selectedCalendarIds).toContain(
      first,
    );
    expect(key(panel, "9", { code: "Digit9", area: "panel" }).model).toEqual(panel);
  });
  it("goes to a typed date and rejects one outside the calendar", () => {
    const open = key({ ...seed, details: true }, "g").model;
    expect(open).toMatchObject({ dialog: "go-to-date", moveDate: "2026-03-10" });
    const typed = (value: string) =>
      action(update(open, Message.ChangedField({ field: "moveDate", value })).model, "submit");
    expect(typed("2031-07-04").model).toMatchObject({
      dialog: "none",
      date: "2031-07-04",
      year: 2031,
      details: false,
    });
    expect(typed("1931-07-04").model).toMatchObject({ dialog: "go-to-date", date: "2026-03-10" });
    expect(typed("1931-07-04").model.dialogError).toContain("1970");
  });
  it("moves through commands with the arrows and runs the highlighted one", () => {
    const open = key(seed, "k").model;
    const move = (model: Model, step: number) =>
      update(model, Message.MovedCommand({ step })).model;
    expect(move(open, 1).commandIndex).toBe(1);
    expect(move(move(open, -1), 1).commandIndex).toBe(0);
    expect(update(move(open, 1), Message.SubmittedCommand()).model.dialog).toBe("go-to-date");
    const search = (model: Model, value: string) =>
      update(model, Message.ChangedField({ field: "commandQuery", value })).model;
    expect(search(move(open, 3), "set").commandIndex).toBe(0);
    const none = search(open, "zzz");
    expect(move(none, 1)).toBe(none);
  });

  const template = seed.events.find((event) => event.allDay)!;
  const allDay = (id: string, start: string, end: string) => ({ ...template, id, start, end });
  const long = allDay("long", "2026-03-09", "2026-03-12");
  const first = allDay("a-first", "2026-03-20", "2026-03-21");
  const second = allDay("b-second", "2026-03-20", "2026-03-21");
  const later = allDay("later", "2027-02-01", "2027-02-02");
  const sparse: Model = { ...seed, events: [later, second, long, first] };
  const next = (model: Model) => key(model, "ArrowDown", { alt: true }).model;
  const previous = (model: Model) => key(model, "ArrowUp", { alt: true }).model;
  it("jumps between days with events, across years, while details are closed", () => {
    const march = next(sparse);
    expect(march).toMatchObject({ date: "2026-03-20", details: false });
    expect(next(march).date).toBe("2027-02-01");
    expect(previous(march).date).toBe("2026-03-09");
    expect(next(next(march))).toMatchObject({
      date: "2027-02-01",
      status: "No later event loaded.",
    });
  });
  it("steps through one event at a time while details are open", () => {
    const open = key(sparse, "Enter").model;
    expect(open.selectedKey).toBe(eventKey(long));
    const one = next(open);
    expect(one).toMatchObject({
      date: "2026-03-20",
      details: true,
      selectedKey: eventKey(first),
    });
    const two = next(one);
    expect(two).toMatchObject({ date: "2026-03-20", selectedKey: eventKey(second) });
    expect(previous(two).selectedKey).toBe(eventKey(first));
    expect(previous(one)).toMatchObject({ date: "2026-03-09", selectedKey: eventKey(long) });
  });
  it("does not skip over a year that has yet to load", () => {
    const far = { ...sparse, date: "2026-12-01", loadedYears: [2026] };
    expect(next(far)).toMatchObject({ date: "2026-12-01", status: "No later event loaded." });
  });
  it("turns to the day beside the open one with left and right", () => {
    const open = key(seed, "Enter").model;
    expect(key(open, "ArrowRight").model).toMatchObject({ date: "2026-03-11", details: true });
    expect(key(open, "ArrowLeft").model).toMatchObject({ date: "2026-03-09", details: true });
    expect(key(open, "ArrowDown").model.date).toBe("2026-03-10");
    expect(key(open, "ArrowDown").model.selectedKey).not.toBe(open.selectedKey);
  });
  it("opens the first match from the active day on with Enter in search", () => {
    const enter = (model: Model) => key(model, "Enter", { area: "search" }).model;
    const titled = {
      ...sparse,
      events: sparse.events.map((event) => ({ ...event, title: `Trip ${event.id}` })),
    };
    expect(enter({ ...titled, query: "trip" })).toMatchObject({
      date: "2026-03-20",
      details: true,
      selectedKey: eventKey(first),
    });
    expect(enter({ ...titled, query: "trip long" }).date).toBe("2026-03-09");
    expect(enter({ ...titled, query: "nothing" }).date).toBe("2026-03-10");
    expect(enter(titled).details).toBe(false);
  });
  it("opens editing only for writable events", () => {
    const readonly = seed.events.find((event) => event.calendarId === "demo-birthdays")!;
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
    const failed = update(submitting.model, Message.FailedMutation({ error: "Offline" })).model;
    expect(failed).toMatchObject({ busy: false, dialogError: "Offline", titleInput: "Dinner" });
    const created = update(
      failed,
      Message.SucceededMutation({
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
        operation: "edit",
        event,
        key: null,
        title: "Renamed",
      }),
    ).model;
    expect(edited.events.find((item) => eventKey(item) === eventKey(event))?.title).toBe("Renamed");
    const deleted = update(
      edited,
      Message.SucceededMutation({ operation: "delete", event, key: null, title: "" }),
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
  it("applies a write's result wherever the visitor has gone since", () => {
    const moving = action(
      { ...action(selected, "move").model, moveDate: "2026-11-10" },
      "submit",
    ).model;
    const next = action(moving, "next-year").model;
    const failed = update(next, Message.FailedMove({ id: 0, error: "Late" })).model;
    expect(failed.events.find((item) => eventKey(item) === eventKey(event))?.start).toBe(
      event.start,
    );
    // The dialog closed on the way: no other dialog closes for it, and an error still shows.
    const helping = { ...next, dialog: "help" as const };
    const created = update(
      helping,
      Message.SucceededMutation({
        operation: "create",
        event: { ...event, id: "late" },
        key: null,
        title: "Late",
      }),
    ).model;
    expect(created.dialog).toBe("help");
    expect(created.events.some((item) => item.id === "late")).toBe(true);
    expect(update(helping, Message.FailedMutation({ error: "Offline" })).model.error).toBe(
      "Offline",
    );
  });
});
