import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`free-hour reviews move in pairs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/*-reviews", (route) => route.fulfill({ json: { reviews: null } }));
    await page.goto("/book-2-get-1-free", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Reject optional cookies" }).click();
    const carousel = page.getByRole("group", { name: "Customer reviews", exact: true });
    const slides = carousel.locator('[aria-roledescription="slide"]:not([aria-hidden])');
    const first = slides.first();
    await carousel.scrollIntoViewIfNeeded();
    await expect(first.getByRole("article")).toHaveCount(2);
    const [a, b] = await first.getByRole("article").evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().toJSON()),
    );
    if (width < 768) {
      expect(b.top).toBeGreaterThan(a.bottom);
    } else {
      expect(b.left).toBeGreaterThan(a.right);
      expect(b.top).toBe(a.top);
    }
    await carousel.getByRole("button", { name: "Next reviews" }).click();
    await expect(slides.nth(1)).toBeInViewport({ ratio: 0.9 });
    await expect(first).not.toBeInViewport();
    await carousel.getByRole("button", { name: "Previous reviews" }).click();
    await expect(first).toBeInViewport({ ratio: 0.9 });
    await carousel.getByRole("button", { name: "Previous reviews" }).click();
    await expect(slides.last()).toBeInViewport({ ratio: 0.9 });
    await expect(slides.last().getByRole("article")).toHaveCount(2);
    await carousel.getByRole("button", { name: "Next reviews" }).click();
    await expect(first).toBeInViewport({ ratio: 0.9 });
  });
}
