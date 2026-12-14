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
  const field = page.getByRole("combobox", { name: "Your full address" });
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
  // Wait for snap-back before starting a separate drag; the old coordinates
  // can land above the moving handle while its return animation is running.
  await expect.poll(async () => (await handle.boundingBox())!.y).toBeCloseTo(box.y, 0);
  const returned = (await handle.boundingBox())!;
  await page.mouse.move(returned.x + returned.width / 2, returned.y + 22);
  await page.mouse.down();
  await page.mouse.move(returned.x + returned.width / 2, returned.y + 190, { steps: 8 });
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

test("simulated software keyboard keeps results below the input and clears the booking footer", async ({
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
  await page.getByRole("combobox").fill("Example Street");
  await expect(page.getByRole("option")).toHaveCount(2);
  await expect(page.locator("[data-booking-footer]")).toBeHidden();
  const bounds = (await page.getByRole("listbox").boundingBox())!;
  const field = (await page.getByRole("combobox").boundingBox())!;
  const rooms = (await page.getByTestId("room-controls").boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(field.y + field.height);
  expect(rooms.y).toBeGreaterThanOrEqual(bounds.y + bounds.height);
  // Rows below the visible keyboard area stay in the page's scrollable flow.
  await page.getByRole("option").last().scrollIntoViewIfNeeded();
  await page.getByRole("option").last().click();
  await expect(page.getByTestId("selection")).toContainText("2 Example Street");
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

test("booking chat keeps the composer at the keyboard edge when the visual viewport pans", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://supabase.test/**", (route) => route.fulfill({ status: 204 }));
  await page.routeWebSocket(/supabase\.test/, () => {});
  await page.route("**/api/messages", (route) => route.fulfill({
    json: {
      message: {
        booking_id: "booking-chat-fixture",
        content: "The keys are ready.",
        created_at: "2026-12-12T10:01:00Z",
        id: "sent-message",
        is_read: false,
        receiver_id: "customer",
        sender_id: "cleaner",
      },
    },
  }));
  await page.goto("/dev/ui-review?view=booking-chat");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  const thread = page.getByRole("region", { name: "Booking conversation" });
  const composer = thread.getByRole("textbox", { name: "Write a message" });
  await expect(thread.getByText("Cleaning visit message 20")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await composer.fill("The keys are ready.");
  // Safari can both shrink and offset the visible area while the keyboard is up.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 480 },
      offsetTop: { configurable: true, value: 52 },
    });
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
  });
  await expect.poll(async () => (await thread.boundingBox())!.y).toBeCloseTo(52, 0);
  const send = thread.getByRole("button", { name: "Send", exact: true });
  const sendBox = (await send.boundingBox())!;
  expect(532 - sendBox.y - sendBox.height).toBeGreaterThanOrEqual(0);
  expect(532 - sendBox.y - sendBox.height).toBeLessThanOrEqual(24);
  await expect(composer).toBeInViewport();
  await expect(thread.getByRole("button", { name: "Add photo or video" })).toBeInViewport();
  await expect(thread.getByRole("button", { name: "Add emoji" })).toBeInViewport();
  await expect(thread.getByText("Cleaning visit message 20")).toBeInViewport();

  await composer.blur();
  await expect(thread).toHaveCSS("position", "static");
  await expect(composer).toHaveValue("The keys are ready.");
  await composer.focus();
  await expect(thread).toHaveCSS("position", "fixed");
  const posted = page.waitForResponse((response) =>
    response.url().endsWith("/api/messages") && response.request().method() === "POST",
  );
  await send.click();
  expect((await posted).ok()).toBe(true);
  await expect(thread.getByText("The keys are ready.")).toBeInViewport();
  await expect(composer).toHaveValue("");
});

test("cleaner pay previews booked supplies and resets a deep-clean series to the standard base", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route("**/api/admin/bookings/deep-clean-fixture", (route) =>
    route.fulfill({ json: { success: true, updated: [{}] } }),
  );
  await page.goto("/dev/ui-review?view=cleaner-pay");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
  await page.getByRole("button", { name: "Change cleaner pay…" }).click({ timeout: 10_000 });
  const modal = page.getByRole("dialog", { name: "Change cleaner pay" });
  const baseInput = modal.getByRole("textbox", { name: "Base hourly rate" });
  await expect(baseInput).toHaveValue("15.00");
  await expect(modal.getByText("£1.50/h", { exact: true })).toBeVisible();
  await expect(modal.getByText("£2.00/h", { exact: true })).toBeVisible();
  await expect(modal.getByText("£37.00", { exact: true })).toBeVisible();
  await baseInput.fill("17.50");
  await expect(modal.getByText("£42.00", { exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Use standard base rate of £16.00/h" }).click();
  await expect(baseInput).toHaveValue("16.00");
  await expect(modal.getByText("£19.50/h", { exact: true })).toBeVisible();
  await expect(modal.getByText("£39.00", { exact: true })).toBeVisible();
  await modal.getByRole("radio", { name: "This and future visits in the series" }).check();
  await modal.getByRole("textbox", { name: "Reason for change (required)" }).fill("Restore the standard base");
  const request = page.waitForRequest((item) =>
    item.method() === "POST" && item.url().endsWith("/api/admin/bookings/deep-clean-fixture"),
  );
  await modal.getByRole("button", { name: "Save cleaner pay" }).click();
  expect((await request).postDataJSON()).toMatchObject({
    action: "set_cleaner_rate",
    cleanerRatePence: null,
    rateScope: "future",
  });
  await expect(modal).toHaveCount(0);
});
