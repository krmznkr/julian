import { Option } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { gridScroll, keyMessage, linkMessage } from "./subscriptions";

afterEach(() => {
  document.body.replaceChildren();
});

const mount = (html: string) => {
  document.body.innerHTML = html;
  return document.body;
};

// Dispatch on a real element so `event.target` is set the way the browser sets it.
const fire = <E extends Event, A>(target: EventTarget, event: E, map: (event: E) => A): A => {
  const results: A[] = [];
  const listener = (received: Event) => {
    results.push(map(received as E));
  };
  target.addEventListener(event.type, listener);
  target.dispatchEvent(event);
  target.removeEventListener(event.type, listener);
  return results[0]!;
};

const key = (target: EventTarget, init: KeyboardEventInit) =>
  Option.getOrUndefined(
    fire(target, new KeyboardEvent("keydown", { bubbles: true, ...init }), keyMessage),
  );

describe("keyMessage", () => {
  it("routes grid shortcuts with their modifiers", () => {
    const root = mount(`<div id="grid" tabindex="0"></div>`);
    expect(
      key(root.querySelector("#grid")!, { key: "ArrowRight", code: "ArrowRight", shiftKey: true }),
    ).toMatchObject({
      _tag: "PressedKey",
      key: "ArrowRight",
      shift: true,
      alt: false,
      mod: false,
      area: "grid",
    });
    expect(key(document.body, { key: "Backspace", metaKey: true })).toMatchObject({
      key: "Backspace",
      mod: true,
    });
    expect(key(document.body, { key: "N", code: "KeyN", shiftKey: true })).toMatchObject({
      key: "N",
    });
  });

  it("accepts digits by key code from the top row and the keypad", () => {
    expect(key(document.body, { key: "3", code: "Digit3" })).toMatchObject({ key: "3" });
    expect(key(document.body, { key: "7", code: "Numpad7" })).toMatchObject({ key: "7" });
  });

  it.each([
    ["Ctrl+R", { key: "r", ctrlKey: true }],
    ["Ctrl+Shift+R", { key: "R", ctrlKey: true, shiftKey: true }],
    ["Cmd+R", { key: "r", metaKey: true }],
    ["Ctrl+S", { key: "s", ctrlKey: true }],
    ["Ctrl+E", { key: "e", ctrlKey: true }],
    ["Ctrl+K", { key: "k", ctrlKey: true }],
    ["Ctrl+Shift+T", { key: "T", ctrlKey: true, shiftKey: true }],
    ["Ctrl+1", { key: "1", code: "Digit1", ctrlKey: true }],
    ["Alt+1", { key: "1", code: "Digit1", altKey: true }],
    ["Alt+Left", { key: "ArrowLeft", altKey: true }],
    ["Alt+Right", { key: "ArrowRight", altKey: true }],
    ["Alt+Home", { key: "Home", altKey: true }],
    ["Ctrl+PageDown", { key: "PageDown", ctrlKey: true }],
    ["Cmd+[", { key: "[", metaKey: true }],
    ["Cmd+Option+Left", { key: "ArrowLeft", metaKey: true, altKey: true }],
    ["Cmd+Shift+Backspace", { key: "Backspace", metaKey: true, shiftKey: true }],
    ["Shift+Escape", { key: "Escape", shiftKey: true }],
  ] as const)("leaves %s to the browser", (_, init) => {
    expect(key(document.body, init)).toBeUndefined();
  });

  it("keeps the chords browsers leave free, and symbols typed with AltGr or Option", () => {
    expect(key(document.body, { key: "Backspace", ctrlKey: true })).toMatchObject({ mod: true });
    expect(key(document.body, { key: "ArrowDown", altKey: true })).toMatchObject({ alt: true });
    expect(key(document.body, { key: "ArrowLeft", altKey: true, shiftKey: true })).toMatchObject({
      key: "ArrowLeft",
      shift: true,
      alt: true,
    });
    expect(key(document.body, { key: "ArrowUp", altKey: true, shiftKey: true })).toMatchObject({
      alt: true,
      shift: true,
    });
    expect(key(document.body, { key: "/", ctrlKey: true, altKey: true })).toMatchObject({
      key: "/",
    });
    expect(key(document.body, { key: "?", altKey: true })).toMatchObject({ key: "?" });
  });

  it("ignores keys without a shortcut, composition and handled events", () => {
    expect(key(document.body, { key: "q", code: "KeyQ" })).toBeUndefined();
    expect(key(document.body, { key: "n", code: "KeyN", isComposing: true })).toBeUndefined();
    const handled = new KeyboardEvent("keydown", { key: "n", code: "KeyN", cancelable: true });
    handled.preventDefault();
    expect(fire(document.body, handled, keyMessage)).toEqual(Option.none());
  });

  it("leaves typing alone except Escape, and tags the search box", () => {
    const root = mount(
      `<input id="title" /><textarea id="notes"></textarea><input id="event-search" />
       <input id="check" type="checkbox" />`,
    );
    expect(key(root.querySelector("#title")!, { key: "n", code: "KeyN" })).toBeUndefined();
    expect(key(root.querySelector("#notes")!, { key: "/", code: "Slash" })).toBeUndefined();
    expect(key(root.querySelector("#title")!, { key: "Escape", code: "Escape" })).toMatchObject({
      area: "input",
    });
    expect(
      key(root.querySelector("#event-search")!, { key: "Escape", code: "Escape" }),
    ).toMatchObject({ area: "search" });
    expect(
      key(root.querySelector("#event-search")!, { key: "Enter", code: "Enter" }),
    ).toMatchObject({ area: "search" });
    expect(key(root.querySelector("#title")!, { key: "Enter", code: "Enter" })).toBeUndefined();
    // A checkbox is not a text field, so global shortcuts still apply.
    expect(key(root.querySelector("#check")!, { key: "t", code: "KeyT" })).toMatchObject({
      key: "t",
    });
  });

  it("lets buttons and links activate natively on Enter and Space", () => {
    const root = mount(`<button id="b">Go</button><a id="a" href="#x">x</a>`);
    expect(key(root.querySelector("#b")!, { key: "Enter", code: "Enter" })).toBeUndefined();
    expect(key(root.querySelector("#a")!, { key: " ", code: "Space" })).toBeUndefined();
  });

  it("keeps arrow keys native in the calendars panel and toolbar but passes shortcuts through", () => {
    const root = mount(
      `<dialog data-calendars-panel><button id="cal">Work</button></dialog>
       <header data-app-chrome><button id="today">Today</button></header>`,
    );
    for (const id of ["#cal", "#today"]) {
      expect(key(root.querySelector(id)!, { key: "ArrowDown", code: "ArrowDown" })).toBeUndefined();
    }
    expect(key(root.querySelector("#cal")!, { key: "?", code: "Slash" })).toMatchObject({
      area: "panel",
    });
    expect(key(root.querySelector("#today")!, { key: "t", code: "KeyT" })).toMatchObject({
      area: "toolbar",
    });
  });
});

describe("gridScroll", () => {
  const box = (element: Element, rect: Partial<DOMRect>) =>
    Object.defineProperty(element, "getBoundingClientRect", { value: () => rect });
  // 1572 months, each 60px high or 300px wide, scrolled past `offset` pixels of them.
  const scrollGrid = (layout: "rows" | "columns", offset: number, extent: number) => {
    const root = mount(
      `<div data-year-grid-root data-layout="${layout}"><p data-year-grid-header></p><p data-months="1572"></p></div>`,
    ).firstElementChild as HTMLElement;
    const rows = layout === "rows";
    box(root, { left: 100, top: 50 });
    box(root.firstElementChild!, { bottom: 70 });
    box(root.lastElementChild!, {
      left: 100 - offset,
      top: 70 - offset,
      width: 1572 * 300,
      height: 1572 * 60,
    });
    // The header covers the first 20px of the rows.
    Object.defineProperty(root, rows ? "clientHeight" : "clientWidth", {
      value: rows ? extent + 20 : extent,
    });
    return Option.getOrUndefined(fire(root, new Event("scroll"), gridScroll));
  };

  it("reports the rows on screen, below the header", () => {
    expect(scrollGrid("rows", 60 * 672, 60 * 12)).toEqual({
      _tag: "ScrolledGrid",
      first: 672,
      last: 683,
    });
    expect(scrollGrid("rows", 60 * 672 + 30, 60 * 12)).toMatchObject({ first: 672, last: 684 });
    // Slivers left by rounding do not count.
    expect(scrollGrid("rows", 60 * 672 - 1, 60 * 12 + 2)).toMatchObject({ first: 672, last: 683 });
  });

  it("reports the columns on screen, and stays within the calendar", () => {
    expect(scrollGrid("columns", 300 * 672 + 150, 600)).toMatchObject({ first: 672, last: 674 });
    expect(scrollGrid("columns", -200, 600)).toMatchObject({ first: 0, last: 1 });
    expect(scrollGrid("columns", 300 * 1571, 600)).toMatchObject({ first: 1571, last: 1571 });
  });

  it("reports nothing before the months have a size", () => {
    const root = mount(`<div data-year-grid-root></div>`).firstElementChild!;
    expect(fire(root, new Event("scroll"), gridScroll)).toEqual(Option.none());
  });

  it("ignores scrolling anywhere but the year grid", () => {
    const root = mount(`<div id="other"></div>`);
    expect(fire(root.querySelector("#other")!, new Event("scroll"), gridScroll)).toEqual(
      Option.none(),
    );
    expect(fire(document, new Event("scroll"), gridScroll)).toEqual(Option.none());
  });
});

describe("linkMessage", () => {
  // jsdom cannot navigate, so every click is cancelled once it is read.
  const click = (target: Element, init: MouseEventInit = {}) =>
    Option.getOrUndefined(
      fire(
        target,
        new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
        (event) => {
          const message = linkMessage(event);
          event.preventDefault();
          return message;
        },
      ),
    );

  it("keeps same-origin links in the app and sends others out", () => {
    const root = mount(
      `<a id="demo" href="/demo/2027?month=2#main-content"><b id="label">Demo</b></a>
       <a id="google" href="https://calendar.google.com/">Google</a>`,
    );
    expect(click(root.querySelector("#label")!)).toEqual({
      _tag: "ClickedLink",
      href: "/demo/2027?month=2#main-content",
      internal: true,
    });
    expect(click(root.querySelector("#google")!)).toEqual({
      _tag: "ClickedLink",
      href: "https://calendar.google.com/",
      internal: false,
    });
  });

  it("leaves modified clicks, other windows, downloads and non-links to the browser", () => {
    const root = mount(
      `<a id="plain" href="/2026">Year</a><a id="tab" href="/2026" target="_blank">Tab</a>
       <a id="file" href="/2026" download>File</a><button id="button">Button</button>`,
    );
    expect(click(root.querySelector("#plain")!, { ctrlKey: true })).toBeUndefined();
    expect(click(root.querySelector("#plain")!, { button: 1 })).toBeUndefined();
    expect(click(root.querySelector("#tab")!)).toBeUndefined();
    expect(click(root.querySelector("#file")!)).toBeUndefined();
    expect(click(root.querySelector("#button")!)).toBeUndefined();
    const handled = new MouseEvent("click", { bubbles: true, cancelable: true });
    handled.preventDefault();
    expect(fire(root.querySelector("#plain")!, handled, linkMessage)).toEqual(Option.none());
  });
});
