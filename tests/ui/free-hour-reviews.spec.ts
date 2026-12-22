import { expect, test, type Page } from "@playwright/test";

test("mobile offer puts the code below the quote and slides the navbar with scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/book-2-get-1-free", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  const quote = page.getByRole("button", { name: "Free quote, no commitment" });
  const copy = page.getByRole("button", { name: /MUN1H Copy this code/ });
  await expect(copy).toBeVisible();
  const quoteBottom = await quote.evaluate(el => el.getBoundingClientRect().bottom);
  expect(await copy.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThan(quoteBottom);

  const header = page.locator("main > header");
  await expect(header).toHaveCSS("transition-property", "transform");
  await expect(header).toBeInViewport();
  await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }));
  await expect(header).not.toBeInViewport();
  await page.evaluate(() => window.scrollTo({ top: 200, behavior: "instant" }));
  await expect(header).toBeInViewport({ ratio: 1 });
  await header.getByRole("link", { name: "Book a clean" }).click();
  await expect(page).toHaveURL(/#get-a-quote$/);
  await expect(quote).toBeInViewport();
});

for (const width of [390, 1280]) {
  test(`free-hour reviews move in pairs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/*-reviews", (route) => route.fulfill({ json: { reviews: null } }));
    await page.goto("/book-2-get-1-free", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Reject optional cookies" }).click();
    const ratings = page.getByRole("list", { name: "Customer ratings" });
    const google = ratings.getByRole("link", { name: /Google/ });
    await expect(google).toContainText("4.8/5");
    await expect(google).toHaveAttribute("title", /last verified/);
    const trustpilot = ratings.getByRole("link", { name: /Trustpilot/ });
    await expect(trustpilot).toContainText("4.3/5");
    await expect(ratings).not.toContainText(/reviews/i);
    const rows = await ratings.getByRole("listitem").evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    expect(rows).toHaveLength(3);
    expect(new Set(rows).size).toBe(1);
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveCSS("color", "rgb(255, 220, 144)");
    await expect(title.locator("span")).toHaveCSS("color", "rgb(255, 220, 144)");
    await expect(page.locator("div:has(> p:text-is('Use it on your first regular clean or your next visit.')) + p:has(+ #get-a-quote)")).toHaveText(/^From £/);
    const quote = page.getByRole("button", { name: "Free quote, no commitment", exact: true });
    await expect(quote).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(quote).toHaveCSS("background-color", "rgb(227, 211, 255)");
    await expect(quote).toHaveCSS("color", "rgb(28, 19, 59)");
    const address = page.locator("#get-a-quote [role=combobox]");
    // Address search only renders when Geoapify is configured.
    if (await address.count()) {
      await expect(address).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(address).toHaveCSS("color", "rgb(28, 19, 59)");
      expect(await address.evaluate(el => getComputedStyle(el, "::placeholder").color)).toBe("rgb(111, 106, 130)");
      await address.focus();
      await expect(address).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await address.blur();
    }
    await expect(page.getByText("No commitment", { exact: true })).toHaveCount(0);
    const faq = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Frequently asked questions", exact: true }),
    });
    const questions = faq.getByRole("heading", { level: 3 });
    await expect(questions).toHaveCount(13);
    await expect(questions.first()).toHaveText("How does the free hour offer work?");
    await expect(questions.last()).toHaveText("What happens if I need to reschedule my clean?");
    await expect(faq.locator("strong")).toHaveText("MUN1H");
    await expect(faq).toContainText("book three hours and pay for two");
    await expect(faq).toContainText("15-minute increments");
    await expect(faq).not.toContainText(/&#|end-of- tenancy/);
    await checkReviewPairs(page, width);
  });

  test(`homepage shows the free-hour review section at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/*-reviews", route => route.fulfill({ json: { reviews: null } }));
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Reject optional cookies" }).click();

    const section = page.locator("#reviews");
    await expect(section.getByRole("heading")).toHaveText("See what people are saying…");
    const ratings = section.getByRole("list", { name: "Customer ratings" });
    await expect(ratings.getByRole("listitem")).toHaveText([/Google/, /Trustpilot/, /Mundoria/]);
    await checkReviewPairs(page, width);
  });
}

async function checkReviewPairs(page: Page, width: number) {
  const carousel = page.getByRole("group", { name: "Customer reviews", exact: true });
  await expect(carousel.getByText(/^(?:verified )?(?:mundoria )?(?:customer|booking)$/i)).toHaveCount(0);
  const slides = carousel.locator('[aria-roledescription="slide"]:not([aria-hidden])');
  const first = slides.first();
  await carousel.scrollIntoViewIfNeeded();
  await expect(first.getByRole("article")).toHaveCount(2);
  await expect(first.getByRole("article").first()).toContainText("Hannah M.");
  await expect(first.getByRole("article").first()).toContainText("First regular clean");
  const doubleQuote = 'svg[viewBox="0 0 64 48"]';
  await expect(first.locator(doubleQuote)).toHaveCount(1);
  await expect(first.locator(doubleQuote)).toBeVisible();
  for (const review of await first.getByRole("article").all()) {
    await expect(review).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(review).toHaveCSS("border-width", "0px");
    await expect(review.locator(doubleQuote)).toHaveCount(0);
  }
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
  await expect(slides.nth(1).locator(doubleQuote)).toHaveCount(1);
  await carousel.getByRole("button", { name: "Previous reviews" }).click();
  await expect(first).toBeInViewport({ ratio: 0.9 });
  await carousel.getByRole("button", { name: "Previous reviews" }).click();
  await expect(slides.last()).toBeInViewport({ ratio: 0.9 });
  await expect(slides.last().getByRole("article")).toHaveCount(2);
  await carousel.getByRole("button", { name: "Next reviews" }).click();
  await expect(first).toBeInViewport({ ratio: 0.9 });
}

test("the offer keeps each provider's rating separate and removes service menus", async ({ page }) => {
  await page.route("**/api/google-reviews", route => route.fulfill({
    json: { reviews: { rating: 4.9, reviewCount: 11, reviews: [] } },
  }));
  await page.route("**/api/trustpilot-reviews", route => route.fulfill({
    json: { reviews: { trustScore: 4.2, reviewCount: 12, reviews: [] } },
  }));
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto("/book-2-get-1-free", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your next hour is on us.");
  await expect(page.getByText("Use it on your first regular clean or your next visit.")).toBeVisible();
  await expect(page.locator("header nav")).toHaveCount(0);
  const ratings = page.getByRole("list", { name: "Customer ratings" });
  await expect(ratings.getByRole("link", { name: /Google/ })).toContainText("4.9/5");
  await expect(ratings.getByRole("link", { name: /Trustpilot/ })).toContainText("4.2/5");
  await expect(ratings.getByRole("listitem").filter({ hasText: "Mundoria" })).toContainText("4.5/5");
  await expect(ratings).not.toContainText(/reviews/i);
  const header = page.locator("main > header");
  for (const width of [320, 375, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    const logo = header.getByRole("link", { name: "Mundoria home" });
    const help = header.getByRole("link", { name: "Need help?" });
    const book = header.getByRole("link", { name: "Book a clean" });
    await expect(logo).toBeVisible();
    await expect(help).toHaveAttribute("href", "/help");
    await expect(book).toHaveAttribute("href", "#get-a-quote");
    await expect(header.locator("a")).toHaveCount(3);
    await expect(header.locator("button")).toHaveCount(0);
    const [brand, support, booking] = await Promise.all([logo, help, book].map(link =>
      link.evaluate(el => el.getBoundingClientRect().toJSON()),
    ));
    expect(brand.right).toBeLessThan(support.left);
    expect(support.right).toBeLessThan(booking.left);
    expect(booking.right).toBeLessThanOrEqual(width - 16);
    expect(support.top).toBe(booking.top);
  }
});

for (const path of [
  "/about",
  "/house-cleaning",
  "/workspace-cleaning",
  "/airbnb-cleaning",
  "/moving-cleaning",
  "/recovery-cleaning",
  "/house-cleaning/regular",
  "/oven-cleaning",
  "/house-cleaning/birmingham",
  "/house-cleaning/birmingham/harborne",
]) {
  test(`${path} uses a single sliding customer reviews section`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/*-reviews", route => route.fulfill({ json: { reviews: null } }));
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Reject optional cookies" }).click();
    const section = page.locator("#reviews");
    await expect(section).toHaveCount(1);
    await expect(section.getByRole("list", { name: "Customer ratings" }).getByRole("listitem"))
      .toHaveText([/Google/, /Trustpilot/, /Mundoria/]);
    const slides = section.locator('[aria-roledescription="slide"]:not([aria-hidden])');
    await expect(slides.first().getByRole("article")).toHaveCount(2);
    await section.getByRole("button", { name: "Next reviews" }).click();
    await expect(slides.nth(1)).toBeInViewport();
    await expect(slides.first()).not.toBeInViewport();
  });
}
