import type { Page } from "@playwright/test";
import { YEAR, expect, test, yearGrid } from "./fixtures";

// Below 768px the Calendars panel is a modal drawer. These drive it with the
// keyboard only, at the narrowest phone, a Pixel 7 and the widest drawer width.

const drawer = (page: Page) => page.getByRole("dialog", { name: "Calendars" });
const opener = (page: Page) => page.getByRole("button", { name: "Open calendars" });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search events" });

// The drawer slides in over 150ms. A click before it settles can miss it and
// land on the backdrop, which closes it.
const drawerSettled = (page: Page) =>
  expect
    .poll(async () => (await drawer(page).boundingBox())?.x, { message: "drawer slid in" })
    .toBe(0);

async function openWithKeyboard(page: Page) {
  // Day details may already be open. Enter still activates the focused opener.
  await opener(page).focus();
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toBeVisible();
  await drawerSettled(page);
}

const focusInsideDrawer = (page: Page) =>
  expect(drawer(page).locator(":focus"), "focus stays in the drawer").toHaveCount(1);

for (const width of [320, 412, 767]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`calendars drawer at ${width}px, ${colorScheme}`, () => {
      test.use({ viewport: { width, height: 839 }, colorScheme });

      test.beforeEach(async ({ demo: page }) => {
        const html = expect(page.locator("html"));
        await (colorScheme === "dark"
          ? html.toHaveClass(/\bdark\b/)
          : html.not.toHaveClass(/\bdark\b/));
      });

      test("opens with focus inside, contains Tab, and closes back to its opener", async ({
        demo: page,
      }) => {
        await openWithKeyboard(page);
        const panel = drawer(page);
        const close = panel.getByRole("button", { name: "Close", exact: true });
        const lastCalendar = panel.getByRole("checkbox", { name: "Birthdays" });
        await expect(close).toBeFocused();
        await expect(page.locator("#main-content")).toHaveAttribute("inert", "");

        // A full lap of Tab never leaves the drawer and comes back around.
        for (let step = 0; step < 8; step++) {
          await page.keyboard.press("Tab");
          await focusInsideDrawer(page);
        }
        await lastCalendar.focus();
        await page.keyboard.press("Tab");
        await expect(close).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(lastCalendar).toBeFocused();

        await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
        await expect(opener(page)).toBeFocused();
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert");

        // The backdrop closes it the same way. Its exposed strip is the right edge.
        await openWithKeyboard(page);
        await page
          .getByRole("button", { name: "Close calendars" })
          .click({ position: { x: width - 12, y: 300 } });
        await expect(panel).toBeHidden();
        await expect(opener(page)).toBeFocused();
      });

      test("/ and K close the drawer before moving focus", async ({ demo: page }) => {
        await openWithKeyboard(page);
        await drawer(page).getByRole("checkbox", { name: "Travel" }).focus();
        await page.keyboard.press("/");
        await expect(drawer(page)).toBeHidden();
        await expect(search(page)).toBeFocused();
        await page.keyboard.type("lisbon");
        await expect(search(page)).toHaveValue("lisbon");
        await page.keyboard.type("/k");
        await expect(search(page)).toBeFocused();
        await expect(search(page)).toHaveValue("lisbon/k");
        await expect(page.getByRole("dialog", { name: "Commands" })).toBeHidden();

        await openWithKeyboard(page);
        await drawer(page).getByRole("checkbox", { name: "Travel" }).focus();
        await page.keyboard.press("k");
        await expect(drawer(page)).toBeHidden();
        const commands = page.getByRole("dialog", { name: "Commands" });
        await expect(commands.getByRole("combobox")).toBeFocused();
        await page.keyboard.type("today");
        await expect(commands.getByRole("combobox")).toHaveValue("today");
        await page.keyboard.press("Escape");
        await expect(commands).toBeHidden();
        await expect(yearGrid(page)).toBeFocused();
      });

      test("suspends existing day details through pointer, Tab and Escape, retaining selection", async ({
        demo: page,
      }) => {
        await page.goto(`/demo/${YEAR}?month=3&day=10&details=true`);
        const details = page.getByRole("dialog", { name: "March 10 events" });
        const sprint = details.getByRole("option", { name: /Sprint 14/ });
        await expect(sprint).toBeVisible();
        // Select normally before opening Calendars so preservation is observable.
        await sprint.click();
        await expect(sprint).toHaveAttribute("aria-selected", "true");
        const box = await sprint.boundingBox();
        expect(box).not.toBeNull();
        await opener(page).click();
        await expect(drawer(page)).toBeVisible();
        await focusInsideDrawer(page);
        await expect(details).toHaveCount(0);
        await expect(page.getByRole("option", { name: /Sprint 14/ })).toHaveCount(0);

        await drawerSettled(page);
        // The old portal's actual pointer position must now hit Calendars. At
        // 767px only the portal's left edge lies over the drawer's panel.
        // Clicking empty drawer space focuses its tabindex=-1 container itself.
        await page.mouse.click(box!.x + 8, box!.y + box!.height / 2);
        await expect(drawer(page)).toBeFocused();
        await page.keyboard.press("Tab");
        await focusInsideDrawer(page);
        await page.keyboard.press("Shift+Tab");
        await focusInsideDrawer(page);
        await page.keyboard.press("Escape");
        await expect(drawer(page)).toBeHidden();
        await expect(opener(page)).toBeFocused();
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert");
        await expect(details).toBeVisible();
        await expect(sprint).toHaveAttribute("aria-selected", "true");
        await expect(page).toHaveURL(/month=3&day=10&details=true/);

        // Escape now belongs to the resumed day panel and restores the grid.
        await sprint.click();
        await page.keyboard.press("Tab");
        await expect(details.getByRole("button", { name: "Move to another day" })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(details).toBeHidden();
        await expect(yearGrid(page)).toBeFocused();
      });

      test("a command can hand focus to another portaled dialog", async ({ demo: page }) => {
        await openWithKeyboard(page);
        await page.keyboard.press("k");
        const commands = page.getByRole("dialog", { name: "Commands" });
        const input = commands.getByRole("combobox");
        await expect(input).toBeFocused();
        await input.fill("Show keyboard shortcuts");
        await page.keyboard.press("Enter");
        const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
        await expect(commands).toBeHidden();
        await expect(help.getByRole("button", { name: "Close", exact: true })).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(help.locator(":focus")).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect(help).toBeHidden();
        await expect(drawer(page)).toBeHidden();
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert");
        // Help's settled close-to-grid restoration is an existing limitation,
        // also reproduced on main. This test proves the child-dialog handoff
        // and drawer release; Commands' own restoration is asserted above.
        await openWithKeyboard(page);
        await focusInsideDrawer(page);
      });

      test("widening past 768px keeps the panel, its focus and its state", async ({
        demo: page,
      }) => {
        await search(page).fill("lisbon");
        await openWithKeyboard(page);
        const travel = drawer(page).getByRole("checkbox", { name: "Travel" });
        await travel.focus();
        await page.keyboard.press("Space");
        await expect(travel).not.toBeChecked();

        await page.setViewportSize({ width: 1100, height: 839 });
        await expect(travel).toBeVisible();
        await expect(travel).toBeFocused();
        await expect(travel).not.toBeChecked();
        await page.keyboard.press("Escape");
        await expect(drawer(page)).toBeHidden();
        await expect(page.locator("#main-content")).not.toHaveAttribute("inert");
        await expect(search(page)).toHaveValue("lisbon");
      });
    });
  }
}

test.describe("desktop", () => {
  test("C opens the calendars below the top bar, numbers toggle them, and C closes", async ({
    demo: page,
  }) => {
    await page.keyboard.press("c");
    const travel = drawer(page).getByRole("checkbox", { name: "Travel" });
    await expect(travel).toBeChecked();
    const box = await drawer(page).locator("[data-slot=dialog-content]").boundingBox();
    const bar = await page.locator("header").boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 8);
    await page.keyboard.press("4");
    await expect(travel).not.toBeChecked();
    await page.keyboard.press("c");
    await expect(drawer(page)).toBeHidden();
    await expect(yearGrid(page)).toBeFocused();
  });

  test("Commands hands focus back to the grid, and Enter on a top-bar button presses it", async ({
    demo: page,
  }) => {
    await yearGrid(page).focus();
    await page.keyboard.press("k");
    await expect(
      page.getByRole("dialog", { name: "Commands" }).getByRole("combobox"),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(yearGrid(page)).toBeFocused();

    if (new URL(page.url()).searchParams.get("details") === "true") {
      await page.keyboard.press("Escape");
    }
    await page.getByRole("button", { name: "Next year" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("spinbutton", { name: "Year" })).toHaveValue(String(YEAR + 1));
    await expect(page).toHaveURL(/details=false/);
  });
});
