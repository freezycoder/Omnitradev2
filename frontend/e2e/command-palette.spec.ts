import { expect, test } from "@playwright/test";

test("command palette opens, filters, and navigates with the keyboard", async ({ page }) => {
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1, name: /^Scanner\b/ })).toBeVisible();

  await page.keyboard.press("Control+k");
  const palette = page.getByTestId("command-palette");
  await expect(palette).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  const box = await palette.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeLessThan(300);

  await page.getByLabel("Command palette search").fill("AAPL");
  const apple = palette.getByRole("option", { name: /AAPL/ });
  await expect(apple).toBeVisible();
  await expect(apple).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/ticker\?ticker=AAPL/);
  await expect(page.getByRole("heading", { level: 1, name: /^Ticker Analysis\b/ })).toBeVisible();
  await expect(page.getByLabel("Ticker")).toHaveValue("AAPL");
  await expect(palette).toHaveCount(0);
});

test("slash opens the command palette when not typing in a field", async ({ page }) => {
  await page.goto("/watchlist");
  await expect(page.getByRole("heading", { level: 1, name: /^Watchlist\b/ })).toBeVisible();

  await page.keyboard.press("/");
  await expect(page.getByTestId("command-palette")).toBeVisible();
  await expect(page.getByLabel("Command palette search")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("command-palette")).toHaveCount(0);
});
