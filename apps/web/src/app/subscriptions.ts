import { Effect, Option, Stream } from "effect";
import { Subscription } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";
import { Message } from "./model";
import { appHref } from "./routing";
import { PageEvents, type PageEventTarget } from "./services";

const keys = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Enter",
  " ",
  "Escape",
  "?",
  "/",
  "Backspace",
  "n",
  "e",
  "m",
  "t",
  "r",
  "s",
  "c",
  "g",
  "k",
]);
// Characters some keyboards type with AltGr or Option.
const typedWithAlt = new Set(["/", "?"]);
// Ctrl, Command and Alt chords belong to the browser: reload, find, tabs, history.
// Taking one would also cancel it, so the app keeps only the few browsers leave free.
const isBrowserShortcut = (event: KeyboardEvent) => {
  const mod = event.ctrlKey || event.metaKey;
  // Chrome's task manager.
  if (event.key === "Escape") return mod || event.altKey || event.shiftKey;
  if (event.altKey && !event.metaKey && typedWithAlt.has(event.key)) return false;
  if (mod) return event.altKey || event.shiftKey || event.key !== "Backspace";
  if (!event.altKey || event.key === "ArrowUp" || event.key === "ArrowDown") return false;
  // Alt+Left and Alt+Right are Back and Forward; with Shift they are free.
  return !(event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight"));
};
export const keyMessage = (event: KeyboardEvent): Option.Option<Message> => {
  if (event.isComposing || event.defaultPrevented || isBrowserShortcut(event)) return Option.none();
  const target = event.target instanceof HTMLElement ? event.target : null;
  const typing = target?.matches(
    "input:not([type='checkbox']):not([type='radio']):not([type='button']), textarea, select, [contenteditable='true']",
  );
  const area =
    target?.id === "event-search"
      ? "search"
      : typing
        ? "input"
        : target?.closest("[data-calendars-panel]")
          ? "panel"
          : target?.closest("[data-app-chrome]")
            ? "toolbar"
            : "grid";
  const opensMatch = area === "search" && event.key === "Enter";
  if (typing && event.key !== "Escape" && !opensMatch) return Option.none();
  if (
    !opensMatch &&
    (event.key === "Enter" || event.key === " ") &&
    target?.closest("button, a, input, select")
  )
    return Option.none();
  if (
    !keys.has(event.key) &&
    !keys.has(event.key.toLowerCase()) &&
    !/^Digit\d$/.test(event.code) &&
    !/^Numpad\d$/.test(event.code)
  )
    return Option.none();
  // Preserve native controls in the calendars panel and toolbar while keeping global shortcuts.
  if (
    (area === "panel" || area === "toolbar") &&
    [
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
      "PageUp",
      "PageDown",
    ].includes(event.key)
  )
    return Option.none();
  return Option.some(
    Message.PressedKey({
      key: event.key,
      code: event.code,
      shift: event.shiftKey,
      alt: event.altKey,
      mod: event.ctrlKey || event.metaKey,
      area,
    }),
  );
};

export const gridScroll = (event: Event): Option.Option<Message> => {
  const root = event.target;
  if (!(root instanceof HTMLElement) || !root.matches("[data-year-grid-root]"))
    return Option.none();
  const months = root.querySelector<HTMLElement>("[data-months]");
  const header = root.querySelector<HTMLElement>("[data-year-grid-header]");
  const count = Number(months?.dataset.months);
  if (!months || !header) return Option.none();
  const area = root.getBoundingClientRect();
  const box = months.getBoundingClientRect();
  // Rows scroll down through the months, below the header stuck to the top.
  const [start, end, size] = root.matches("[data-layout='rows']")
    ? [
        header.getBoundingClientRect().bottom - box.top,
        area.top + root.clientHeight - box.top,
        box.height,
      ]
    : [area.left - box.left, area.left + root.clientWidth - box.left, box.width];
  if (!(size > 0)) return Option.none();
  // A sliver of a month, such as one left by rounding, does not count as on screen.
  const month = (offset: number) => (offset / size) * count;
  const first = Math.min(count - 1, Math.max(0, Math.floor(month(start) + 0.05)));
  return Option.some(
    Message.ScrolledGrid({
      first,
      last: Math.min(count - 1, Math.max(first, Math.ceil(month(end) - 0.05) - 1)),
    }),
  );
};

// Primary clicks on same-window links stay in the app, as the browser would
// follow them; modified clicks and downloads keep their native behaviour.
export const linkMessage = (event: Event): Option.Option<Message> => {
  if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0)
    return Option.none();
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return Option.none();
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link?.href || (link.target && link.target !== "_self") || link.hasAttribute("download"))
    return Option.none();
  const url = new URL(link.href);
  const internal = url.origin === location.origin;
  return Option.some(
    Message.ClickedLink({
      href: internal ? appHref(url) : link.href,
      internal,
    }),
  );
};

const page = <A>(
  target: PageEventTarget,
  type: string,
  map: (event: Event) => Option.Option<A>,
  options?: { readonly capture?: boolean; readonly preventDefault?: boolean },
): Stream.Stream<A, never, PageEvents> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const events = yield* PageEvents;
      return events.on(target, type, map, options);
    }),
  );

const always =
  <A>(message: A) =>
  (): Option.Option<A> =>
    Option.some(message);

export const subscriptions = () => [
  Subscription.make(
    "keys",
    page("document", "keydown", (event) => keyMessage(event as KeyboardEvent), {
      preventDefault: true,
    }),
  ),
  Subscription.make("links", page("document", "click", linkMessage, { preventDefault: true })),
  Subscription.make(
    "history",
    page("window", "popstate", () =>
      Option.some(Message.ChangedUrl({ href: appHref(new URL(location.href)) })),
    ),
  ),
  Subscription.make("scrolling", page("document", "scroll", gridScroll, { capture: true })),
  Subscription.make(
    "before-print",
    page("window", "beforeprint", always(Message.ChangedPrint({ printing: true }))),
  ),
  Subscription.make(
    "after-print",
    page("window", "afterprint", always(Message.ChangedPrint({ printing: false }))),
  ),
  HtmlSubscription.onWindow("resize", ({ width }) => Message.ChangedViewport({ width })),
  HtmlSubscription.onMediaQuery("(prefers-color-scheme: dark)", (dark) =>
    Message.ChangedSystemTheme({ dark }),
  ),
];
