import { YEAR, expect, test, yearGrid } from "./fixtures";

test("the landing page runs the live demo with sample data", async ({ demo: page }) => {
  await expect(page).toHaveTitle(/Julian/);
  await expect(page.getByText("Demo · Sample data")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect my Google Calendar" })).toBeEnabled();
  await expect(page.getByRole("spinbutton", { name: "Year" })).toHaveValue(String(YEAR));

  await page.getByRole("button", { name: "Open calendars" }).click();
  const calendars = page.getByRole("dialog", { name: "Calendars" });
  for (const name of ["Personal", "Work", "Family", "Travel", "Birthdays"]) {
    await expect(calendars.getByRole("checkbox", { name })).toBeChecked();
  }
  await page.keyboard.press("Escape");
  await expect(yearGrid(page).getByRole("button").first()).toBeVisible();
});

test("hiding a calendar removes its events from the grid", async ({ demo: page }) => {
  const grid = yearGrid(page);
  const before = await grid.getByRole("button").count();
  await page.keyboard.press("c");
  const panel = page.getByRole("dialog", { name: "Calendars" });
  await panel.getByRole("checkbox", { name: "Travel" }).click();
  await page.keyboard.press("c");
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: "Open calendars, 4 of 5 shown" })).toBeVisible();
  await expect(grid.getByRole("button")).not.toHaveCount(before);
});

test("the theme toggle in Settings cycles light, dark, and system", async ({ demo: page }) => {
  const html = page.locator("html");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(html).toHaveClass(/\blight\b/);
  await settings.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(html).toHaveClass(/\bdark\b/);
  await settings.getByRole("button", { name: "Switch to system theme" }).click();
  await expect(settings.getByRole("button", { name: "Switch to light theme" })).toBeVisible();

  await settings.getByRole("button", { name: "Switch to light theme" }).click();
  await page.reload();
  await expect(html).toHaveClass(/\blight\b/);
});
