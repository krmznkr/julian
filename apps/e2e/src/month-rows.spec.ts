import { cellId, expect, test, yearGrid } from "./fixtures";

/** Wide screens show each month as a row of days. These guard what that promises. */
test.use({ viewport: { width: 1440, height: 900 } });

test("all twelve months are on screen at once, with weekends lined up", async ({ demo: page }) => {
  const layout = await page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>("[data-year-grid-root]")!;
    const december = grid.querySelector<HTMLElement>('[data-month-column="2026-11"]')!;
    const left = (month: number, day: number) =>
      Math.round(
        document.getElementById(`year-grid-cell-2026-${month}-${day}`)!.getBoundingClientRect()
          .left,
      );
    return {
      below: december.getBoundingClientRect().bottom - grid.getBoundingClientRect().bottom,
      sideways: grid.scrollWidth - grid.clientWidth,
      saturdays: [left(0, 3), left(5, 6), left(11, 5)],
    };
  });
  expect(layout.below).toBeLessThanOrEqual(1);
  expect(layout.sideways).toBe(0);
  expect(new Set(layout.saturdays).size).toBe(1);
});

test("a laptop window shows all twelve months, today in December included", async ({ page }) => {
  // What a 13-inch laptop leaves for the page once the browser has its bars.
  await page.setViewportSize({ width: 1440, height: 780 });
  await page.clock.setFixedTime(new Date("2026-12-23T12:00:00Z"));
  await page.goto("/demo");
  await expect(page.locator(`#${cellId(11, 23)}`)).toBeInViewport({ ratio: 1 });
  const cut = await page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return {
      january: box("[data-year-grid-header]").bottom - box('[data-month-column="2026-0"]').top,
      december: box('[data-month-column="2026-11"]').bottom - box("[data-year-grid-root]").bottom,
    };
  });
  expect(cut.january).toBeLessThanOrEqual(1);
  expect(cut.december).toBeLessThanOrEqual(1);
});

test("the demo never opens a dialog by itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install({ time: new Date("2026-03-10T12:00:00Z") });
  await page.goto("/demo");
  await expect(page.getByRole("application")).toBeFocused();
  await page.clock.runFor(20_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a date and its count of hidden events never overlap in the narrowest day", async ({
  demo: page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  // March 10 has five events in the demo; three more leave some without a line.
  for (const title of ["One", "Two", "Three"]) {
    await page.keyboard.press("n");
    const create = page.getByRole("dialog", { name: "New event" });
    await create.getByRole("textbox", { name: "Event title" }).fill(title);
    await create.getByRole("button", { name: "Add event" }).click();
    await expect(create).toBeHidden();
  }
  const gap = await page.locator(`#${cellId(2, 10)}`).evaluate((cell) => {
    const more = cell.querySelector("[data-hidden-events]")!;
    const date = cell.querySelector(".year-grid-day-number")!;
    return more.getBoundingClientRect().left - date.getBoundingClientRect().right;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
});

test("clicking a day opens its details, and narrowing the window switches to columns", async ({
  demo: page,
}) => {
  await page.locator(`#${cellId(9, 14)}`).click();
  await expect(page.getByRole("dialog", { name: "October 14 events" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(yearGrid(page)).toHaveAttribute("data-layout", "rows");
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(yearGrid(page)).toHaveAttribute("data-layout", "columns");
  await expect(page.locator(`#${cellId(9, 14)}`)).toBeInViewport();
});
