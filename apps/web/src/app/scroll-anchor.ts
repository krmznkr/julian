import { Effect } from "effect";
import { Component, Mount } from "effect/ui";

/**
 * Keeps the same months on screen when every month changes size. Row heights
 * follow the window's height and column widths its width, and with centuries of
 * months above, a pixel each would move the grid by years.
 */
export const KeepMonthInPlace = Mount.make("KeepMonthInPlace", {}, (months: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const root = months.closest<HTMLElement>("[data-year-grid-root]");
      if (!root || typeof ResizeObserver === "undefined") return () => {};
      const rows = root.matches("[data-layout='rows']");
      const measure = () => {
        const box = months.getBoundingClientRect();
        return rows ? box.height : box.width;
      };
      const sizes = new Map([["last", measure()]]);
      const observer = new ResizeObserver(() => {
        const size = measure();
        const last = sizes.get("last") ?? 0;
        sizes.set("last", size);
        if (size === last || last === 0 || size === 0) return;
        // Rows keep the month at the top, columns the one in the middle.
        if (rows) root.scrollTo({ top: root.scrollTop * (size / last), behavior: "instant" });
        else {
          const padding = months.offsetLeft - root.clientWidth / 2;
          root.scrollTo({
            left: (root.scrollLeft - padding) * (size / last) + padding,
            behavior: "instant",
          });
        }
      });
      observer.observe(months);
      return () => observer.disconnect();
    }),
    (stop) => Effect.sync(stop),
  ).pipe(Effect.as(Component.noop)),
);
