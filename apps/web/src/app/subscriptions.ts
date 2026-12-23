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
  "[",
  "]",
  "Backspace",
  "n",
  "e",
  "m",
  "t",
  "r",
  "s",
  "k",
]);
// Characters some keyboards type with AltGr or Option, such as [ on a German one.
const typedWithAlt = new Set(["[", "]", "/", "?"]);
// Ctrl, Command and Alt chords belong to the browser: reload, find, tabs, history.
// Taking one would also cancel it, so the app keeps only the few browsers leave free.
const isBrowserShortcut = (event: KeyboardEvent) => {
  const mod = event.ctrlKey || event.metaKey;
  // Chrome's task manager.
  if (event.key === "Escape") return mod || event.altKey || event.shiftKey;
  if (event.altKey && !event.metaKey && typedWithAlt.has(event.key)) return false;
  if (mod) return event.altKey || event.shiftKey || event.key !== "Backspace";
  return event.altKey && event.key !== "ArrowUp" && event.key !== "ArrowDown";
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
        : target?.closest("[data-mobile-sidebar], [data-sidebar-root]")
          ? "sidebar"
          : target?.closest("[data-app-chrome]")
            ? "toolbar"
            : "grid";
  if (typing && event.key !== "Escape") return Option.none();
  if ((event.key === "Enter" || event.key === " ") && target?.closest("button, a, input, select"))
    return Option.none();
  if (
    !keys.has(event.key) &&
    !keys.has(event.key.toLowerCase()) &&
    !/^Digit\d$/.test(event.code) &&
    !/^Numpad\d$/.test(event.code)
  )
    return Option.none();
  // Preserve native controls in the sidebar and toolbar while keeping global shortcuts.
  if (
    (area === "sidebar" || area === "toolbar") &&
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
  // Rows scroll down through the months, and their height follows the window's.
  const row = root.matches("[data-layout='rows']")
    ? root.querySelector<HTMLElement>("[data-month-column]")
    : null;
  if (row)
    return Option.some(
      Message.ScrolledGrid({
        first: Math.max(0, Math.floor(root.scrollTop / row.offsetHeight) - 1),
        last: Math.floor((root.scrollTop + root.clientHeight) / row.offsetHeight) + 1,
      }),
    );
  const width =
    Number.parseFloat(getComputedStyle(root).getPropertyValue("--month-col-width")) || 220;
  const first = Math.max(0, Math.floor(root.scrollLeft / (width + 4)) - 1);
  return Option.some(
    Message.ScrolledGrid({
      first,
      // Unclamped: reaching past the loaded months asks update for more.
      last: first + Math.ceil(root.clientWidth / (width + 4)) + 2,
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
