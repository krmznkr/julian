import { YEAR, cellId, expect, test, yearGrid } from "./fixtures";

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

test("modifiers change how far the arrows go", async ({ demo: page }) => {
  const grid = yearGrid(page);
  await page.keyboard.press("Shift+Alt+ArrowRight");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 17));
  await page.keyboard.press("Shift+Alt+ArrowLeft");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(grid).not.toHaveAttribute("aria-activedescendant", cellId(2, 10));
  await page.keyboard.press("Alt+ArrowUp");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 10));
  await page.keyboard.press("Shift+Alt+ArrowDown");
  await expect(page).toHaveURL(new RegExp(`/demo/${YEAR + 1}\\?month=3&day=10`));
});

test("Shift+arrows select days, and N creates an event over them", async ({ demo: page }) => {
  const grid = yearGrid(page);
  const selection = page.locator("[data-selected-days]");
  // Pressed as fast as the browser takes them, as a held key is.
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("Shift+ArrowRight");
  await expect(grid).toHaveAttribute("aria-activedescendant", cellId(2, 14));
  await expect(selection).toHaveAttribute("data-selected-days", "10-14");
  await expect(page.getByText(`March 10 – March 14, ${YEAR}, 5 days selected`)).toBeAttached();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(selection).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(selection).toHaveCount(0);

  await page.locator(`#${cellId(3, 16)}`).click({ modifiers: ["Shift"], position: { x: 4, y: 4 } });
  await expect(selection).toHaveAttribute("data-selected-days", "14-16");
  await page.keyboard.press("n");
  const create = page.getByRole("dialog", { name: "New event" });
  await expect(create.getByLabel("Last day")).toHaveValue(`${YEAR}-04-16`);
  await page.keyboard.type("Trip");
  await page.keyboard.press("Enter");
  await expect(create).toBeHidden();
  await expect(selection).toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Trip", exact: true })).toHaveAttribute(
    "title",
    /Apr 14.*Apr 16/,
  );
});

test("left and right turn to the day beside the open one", async ({ demo: page }) => {
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog", { name: "March 11 events" })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("dialog", { name: "March 10 events" })).toBeVisible();
});

test("G goes to a date, and arrows choose a command", async ({ demo: page }) => {
  await page.keyboard.press("k");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Go to date" });
  await expect(dialog.getByLabel("Date", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("g");
  await dialog.getByLabel("Date", { exact: true }).fill("2031-07-04");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/demo\/2031\?month=7&day=4/);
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
