import { devices, type Page } from "@playwright/test";
import { YEAR, cellId, expect, monthId, test } from "./fixtures";

/** The grid runs through every year. These guard that it does, without ever jumping. */
const application = (page: Page) => page.getByRole("application");
const yearField = (page: Page) => page.getByRole("spinbutton", { name: "Year" });

/** The first month at least half on screen, and how far it sits from the grid's edge. */
const firstMonth = (page: Page) =>
  application(page).evaluate((grid) => {
    const rows = grid.dataset.layout === "rows";
    const area = grid.getBoundingClientRect();
    const header = grid.querySelector("[data-year-grid-header]")!.getBoundingClientRect();
    const edge = rows ? header.bottom : area.left;
    const months = Array.from(grid.querySelectorAll<HTMLElement>("[data-month-column]"));
    const first = months
      .map((month) => ({ month, box: month.getBoundingClientRect() }))
      .find(({ box }) => (rows ? box.top + box.height / 2 : box.left + box.width / 2) > edge)!;
    return {
      id: first.month.dataset.monthColumn,
      offset: Math.round((rows ? first.box.top : first.box.left) - edge),
    };
  });

/** Scrolls by months a little each frame, as a wheel or a finger does. */
const scrollMonths = (page: Page, months: number, frames: number) =>
  application(page).evaluate(
    async (grid, [total, steps]) => {
      const rows = grid.dataset.layout === "rows";
      const box = grid.querySelector("[data-month-column]")!.getBoundingClientRect();
      const distance = total! * (rows ? box.height : box.width + 4);
      const start = rows ? grid.scrollTop : grid.scrollLeft;
      let blank = 0;
      for (let step = 0; step < steps!; step += 1) {
        const to = start + (distance * (step + 1)) / steps!;
        grid.scrollTo(rows ? { top: to } : { left: to });
        await new Promise(requestAnimationFrame);
        const area = grid.getBoundingClientRect();
        // Two points either side of a possible gap between months.
        const covered = [-4, 4].some((shift) =>
          document
            .elementFromPoint(
              area.left + area.width / 2 + (rows ? 0 : shift),
              area.top + area.height / 2 + (rows ? shift : 0),
            )
            ?.closest("[data-month-column]"),
        );
        if (!covered) blank += 1;
      }
      return blank;
    },
    [months, frames],
  );

const { defaultBrowserType: _, ...pixel7 } = devices["Pixel 7"];
for (const [name, device] of [
  ["rows", { viewport: { width: 1440, height: 900 } }],
  ["phone columns", pixel7],
] as const) {
  test.describe(name, () => {
    test.use(device);

    test("scrolls years back and forth, loading events on the way", async ({ demo: page }) => {
      const start = await firstMonth(page);
      expect(await scrollMonths(page, -32, 90)).toBe(0);
      await expect(yearField(page)).toHaveValue(String(YEAR - 3));
      // The scroll position holds while the years around it load.
      const past = await firstMonth(page);
      await expect(
        application(page)
          .getByRole("button", { name: /Deep work sprint|Papa's birthday/ })
          .first(),
      ).toBeVisible();
      await page.waitForTimeout(500);
      expect(await firstMonth(page)).toEqual(past);

      expect(await scrollMonths(page, 60, 180)).toBe(0);
      await expect(yearField(page)).toHaveValue(String(YEAR + 2));
      expect(await scrollMonths(page, -28, 90)).toBe(0);
      const back = await firstMonth(page);
      expect(back.id).toBe(start.id);
      expect(Math.abs(back.offset - start.offset)).toBeLessThanOrEqual(2);
    });
  });
}

test.describe("at 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("year navigation goes on from the year scrolled to", async ({ demo: page }) => {
    await scrollMonths(page, -60, 40);
    await expect(yearField(page)).toHaveValue(String(YEAR - 5));
    // The link and the active day follow once scrolling rests.
    await page.waitForURL((url) => url.pathname === `/demo/${YEAR - 5}`);
    await expect(application(page)).toHaveAttribute(
      "aria-activedescendant",
      cellId(2, 10, YEAR - 5),
    );
    await page.getByRole("button", { name: "Next year" }).click();
    await expect(yearField(page)).toHaveValue(String(YEAR - 4));
    expect(await firstMonth(page)).toMatchObject({ id: monthId(0, YEAR - 4) });
    await page.getByRole("button", { name: /^Go to today/ }).click();
    expect(await firstMonth(page)).toMatchObject({ id: monthId(0) });
    await page.goBack();
    await expect(yearField(page)).toHaveValue(String(YEAR - 4));
  });

  test("a new window height keeps the same months on screen", async ({ demo: page }) => {
    await scrollMonths(page, -30, 30);
    const before = await firstMonth(page);
    for (const height of [1200, 1000]) {
      await page.setViewportSize({ width: 1440, height });
      await expect.poll(async () => (await firstMonth(page)).id).toBe(before.id);
    }
  });

  test("the calendar runs from 1970 to 2100", async ({ demo: page }) => {
    const grid = application(page);
    await grid.evaluate((element) => element.scrollTo({ top: 0 }));
    await expect(yearField(page)).toHaveValue("1970");
    expect(await firstMonth(page)).toMatchObject({ id: monthId(0, 1970) });
    await grid.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
    await expect(yearField(page)).toHaveValue("2100");
    await expect(page.locator(`#${cellId(11, 31, 2100)}`)).toBeInViewport();
  });

  test("only the months near the screen are mounted", async ({ demo: page }) => {
    await scrollMonths(page, 120, 60);
    expect(await page.locator("[data-month-column]").count()).toBeLessThan(40);
  });
});
