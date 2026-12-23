import { expect, test } from "@playwright/test";

test("the free-hour popup stays off after consent and on subsequent pages", async ({ page }) => {
  await page.clock.install();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Reject optional cookies" }).click();

  // The previous offer opened ten seconds after a cookie decision or a return visit.
  const offer = page.getByRole("button", { name: "Claim 1 hour free" });
  await page.clock.fastForward(15_000);
  await expect(offer).toHaveCount(0);

  await page.goto("/house-cleaning");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.clock.fastForward(15_000);
  await expect(offer).toHaveCount(0);
});
