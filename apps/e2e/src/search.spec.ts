import { expect, test, yearGrid } from "./fixtures";

test("Enter in search opens a match, and Alt+arrows go through the rest", async ({
  demo: page,
}) => {
  await page.keyboard.press("/");
  await page.keyboard.type("sprint");
  await page.keyboard.press("Enter");
  const details = page.getByRole("dialog", { name: /events$/ });
  const selected = details.getByRole("option", { selected: true });
  await expect(selected).toHaveText(/sprint/i);
  const first = page.url();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page).not.toHaveURL(first);
  await expect(selected).toHaveText(/sprint/i);
  await page.keyboard.press("Alt+ArrowUp");
  await expect(page).toHaveURL(first);
});

test("/ searches the year, highlights matches, and Escape clears", async ({ demo: page }) => {
  const grid = yearGrid(page);
  const before = await grid.getByRole("button").count();

  const search = page.getByRole("searchbox", { name: "Search events" });
  await expect(search).toHaveAttribute("placeholder", "Search events  /");
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await search.fill("lisbon");

  await expect(grid.locator("mark").first()).toHaveText(/lisbon/i);
  await expect(grid.getByRole("button")).not.toHaveCount(before);
  await expect(page.getByText(/matching event/)).toBeAttached();

  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(grid).toBeFocused();
  await expect(grid.getByRole("button")).toHaveCount(before);
  await expect(grid.locator("mark")).toHaveCount(0);
});
