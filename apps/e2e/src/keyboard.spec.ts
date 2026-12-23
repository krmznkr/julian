import { cellId, expect, test, yearGrid } from "./fixtures";

test("arrow keys follow the rows: days sideways, months down", async ({ demo: page }) => {
  const grid = yearGrid(page);
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 10));

  await page.keyboard.press("ArrowRight");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 11));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 9));

  await page.keyboard.press("ArrowDown");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(3, 9));
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(1, 9));

  await page.keyboard.press("End");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(1, 28));
  await page.keyboard.press("Home");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(1, 1));
});

test.describe("below 1024px", () => {
  test.use({ viewport: { width: 900, height: 720 } });

  test("arrow keys follow the columns: days down, months sideways", async ({ demo: page }) => {
    const grid = yearGrid(page);
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 10));

    await page.keyboard.press("ArrowDown");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 11));
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 9));

    await page.keyboard.press("ArrowRight");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(3, 9));
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(1, 9));

    await page.keyboard.press("End");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(1, 28));
    await page.keyboard.press("Home");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(1, 1));
  });
});

test("typing digits jumps to a day, Shift+digits to a month", async ({ demo: page }) => {
  const grid = yearGrid(page);
  await page.keyboard.type("25");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 25));
  await page.keyboard.press("Shift+Digit7");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(6, 25));
});

test("Enter opens day details and Escape closes them", async ({ demo: page }) => {
  await page.keyboard.press("Enter");
  const details = page.getByRole("dialog", { name: /events$/ });
  await expect(details).toBeVisible();
  await expect(page.locator(`#${cellId(2, 10)}`)).toHaveAttribute("aria-current", "true");

  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(yearGrid(page)).toBeFocused();
});

test("? opens the keyboard shortcuts dialog", async ({ demo: page }) => {
  await page.keyboard.press("Shift+Slash");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("browser shortcuts reach the browser, and K opens Commands", async ({ demo: page }) => {
  const grid = yearGrid(page);
  await grid.focus();
  // The page sees each key last, after the app has had its turn.
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      document.body.dataset.taken = String(event.defaultPrevented);
      event.preventDefault();
    });
  });
  for (const chord of ["Control+r", "Control+s", "Control+k", "Control+1", "Alt+ArrowLeft"]) {
    await page.keyboard.press(chord);
    await expect(page.locator("body"), chord).toHaveAttribute("data-taken", "false");
    await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 10));
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.keyboard.press("k");
  await expect(page.locator("body")).toHaveAttribute("data-taken", "true");
  await expect(page.getByRole("dialog", { name: "Commands" })).toBeVisible();
});
