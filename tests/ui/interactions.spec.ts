import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://api.geoapify.com/**", (route) =>
    route.fulfill({
      json: {
        features: [1, 2].map((number) => ({
          type: "Feature",
          properties: {
            formatted: `${number} Example Street, Birmingham, B1 1AA, United Kingdom`,
            city: "Birmingham",
            postcode: "B1 1AA",
            lat: number,
            lon: -1.9,
          },
        })),
      },
    }),
  );
});

test("address selection with keyboard stays closed and preserves the chosen value", async ({
  page,
}) => {
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  const field = page.getByRole("combobox", { name: "Search address" });
  await field.fill("Example Street");
  await expect(page.getByRole("option")).toHaveCount(2);
  await field.press("ArrowUp");
  await field.press("Enter");
  await expect(page.getByTestId("selection")).toContainText("2 Example Street");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await page.waitForTimeout(700); // Regression: a formatted selection used to trigger another search.
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("mobile tap selects suggestions without losing the click on blur", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 500 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.route("https://api.geoapify.com/**", (route) =>
    route.fulfill({
      json: {
        features: [
          {
            properties: {
              formatted: "8 Example Lane, Birmingham, B1 1AA",
              city: "Birmingham",
              postcode: "B1 1AA",
              lat: 52,
              lon: -1,
            },
          },
        ],
      },
    }),
  );
  await page.goto(
    `${process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000"}/dev/ui-review`,
  );
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  await page.getByRole("combobox").fill("Example Lane");
  await page.getByRole("option").tap();
  await expect(page.getByTestId("selection")).toContainText("8 Example Lane");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await context.close();
});

test("command menu supports search, Escape and restored focus", async ({
  page,
}) => {
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  const trigger = page.getByRole("button", { name: "Find a page" });
  await trigger.focus();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("combobox", { name: "Find a page" }).fill("Help");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("undo restores the reversible item", async ({ page }) => {
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  await page.getByRole("button", { name: "Remove test item" }).click();
  await expect(
    page.getByRole("button", { name: "Remove test item" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Remove test item" }),
  ).toBeVisible();
});

test("short drag leaves the sheet open; a full drag dismisses it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  await page.getByRole("button", { name: "Open sheet" }).click();
  const handle = page.getByRole("button", {
    name: "Drag down or activate to close",
    exact: true,
  });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 22);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 45, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.mouse.move(box.x + box.width / 2, box.y + 22);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 190, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("reduced motion stops decorative animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  await page.getByRole("button", { name: "Open sheet" }).click();
  const duration = await page
    .getByRole("dialog")
    .evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(parseFloat(duration)).toBeLessThan(0.01);
});

test("simulated software keyboard keeps suggestions under the field and clears the booking footer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  // Simulates the API event, not a real iPhone keyboard. Physical Safari is a separate check.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", {
      configurable: true,
      get: () => 300,
    });
    viewport.dispatchEvent(new Event("resize"));
  });
  const field = page.getByRole("combobox");
  await field.fill("Example Street");
  await expect(page.getByRole("option")).toHaveCount(2);
  await expect(page.locator("[data-booking-footer]")).toBeHidden();
  const fieldBox = (await field.boundingBox())!;
  const bounds = (await page.getByRole("listbox").boundingBox())!;
  // Always opens under the field — never flips above when the keyboard shrinks.
  expect(bounds.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height - 1);
});

test("room controls retain 44px targets at narrow phone widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  for (const name of [
    "Increase bedrooms",
    "Decrease bedrooms",
    "Increase bathrooms",
    "Decrease bathrooms",
  ]) {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
});
