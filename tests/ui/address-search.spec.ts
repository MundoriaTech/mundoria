import { expect, test, type Page } from "@playwright/test";

const addresses = Array.from({ length: 6 }, (_, index) => ({
  properties: {
    formatted: `${index + 1} Example Lane, Long Neighbourhood, Birmingham, B1 1AA, United Kingdom`,
    city: "Birmingham",
    postcode: "B1 1AA",
    lat: 52 + index / 100,
    lon: -1.9,
  },
}));

async function openReview(page: Page) {
  await page.goto("/dev/ui-review");
  await page.getByRole("button", { name: "Reject optional cookies" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.route("https://api.geoapify.com/**", (route) =>
    route.fulfill({ json: { features: addresses } }),
  );
});

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]]) {
  test(`address rows flow below the input without covering later fields at ${width}×${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await openReview(page);
    const input = page.getByRole("combobox", { name: "Your full address" });
    await input.fill("Example Lane");
    const list = page.getByRole("listbox", { name: "Address suggestions" });
    await expect(list.getByRole("option")).toHaveCount(6);
    const frame = await input.evaluate((el) => el.parentElement!.parentElement!.getBoundingClientRect().toJSON());
    const bounds = (await list.boundingBox())!;
    const rooms = (await page.getByTestId("room-controls").boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(frame.bottom);
    expect(bounds.x).toBeCloseTo(frame.x, 0);
    expect(bounds.width).toBeCloseTo(frame.width, 0);
    expect(rooms.y).toBeGreaterThanOrEqual(bounds.y + bounds.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    for (const option of await list.getByRole("option").all()) {
      expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    // Each row has one complete address, without repeating its city/postcode.
    await expect(list.getByRole("option").first()).toHaveText(addresses[0].properties.formatted);
    if (width === 390) {
      await page.screenshot({ path: testInfo.outputPath("inline-address-phone.png"), fullPage: true });
    }
    // The page scrolls to the final result; the input/list remain in one flow.
    await list.getByRole("option").last().click();
    await expect(page.getByTestId("selection")).toHaveText(addresses[5].properties.formatted);
    await expect(list).toHaveCount(0);
  });
}

test("keyboard Done leaves results available and refocusing does not repeat the lookup", async ({ page }) => {
  let lookups = 0;
  page.on("request", (request) => {
    if (request.url().startsWith("https://api.geoapify.com/")) lookups++;
  });
  await openReview(page);
  const field = page.getByRole("combobox");
  await field.fill("Example Lane");
  await expect(page.getByRole("option")).toHaveCount(6);
  await field.press("Enter");
  await expect(field).not.toBeFocused();
  await expect(page.getByRole("option")).toHaveCount(6);
  await expect(page.getByTestId("selection")).toBeEmpty();
  await field.focus();
  await field.press("ArrowDown");
  await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  expect(lookups).toBe(1);
  await field.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(page.getByTestId("selection")).toHaveText(addresses[0].properties.formatted);
  await field.focus();
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("closing the keyboard during a slow lookup does not discard its results", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("https://api.geoapify.com/**", async (route) => {
    await pending;
    await route.fulfill({ json: { features: addresses } });
  });
  await openReview(page);
  const field = page.getByRole("combobox");
  const requested = page.waitForRequest("https://api.geoapify.com/**");
  await field.fill("Example Lane");
  await requested;
  await expect(page.getByRole("status")).toContainText("Searching addresses");
  await field.evaluate((el: HTMLInputElement) => el.blur());
  release();
  await expect(page.getByRole("option")).toHaveCount(6);
  await expect(field).toHaveValue("Example Lane");
  await page.getByRole("option").first().click();
  await expect(page.getByTestId("selection")).toHaveText(addresses[0].properties.formatted);
});

test("keyboard Done does not silently choose a sole suggestion", async ({ page }) => {
  await page.route("https://api.geoapify.com/**", (route) =>
    route.fulfill({ json: { features: [addresses[0]] } }),
  );
  await openReview(page);
  const field = page.getByRole("combobox");
  await field.fill("Example Lane");
  await expect(page.getByRole("option")).toHaveCount(1);
  await field.press("Enter");
  await expect(field).not.toBeFocused();
  await expect(page.getByTestId("selection")).toBeEmpty();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option").click();
  await expect(page.getByTestId("selection")).toHaveText(addresses[0].properties.formatted);
});

test("clearing a search cancels old results instead of reopening the list", async ({ page }) => {
  let release!: () => void;
  let completed!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const finished = new Promise<void>((resolve) => { completed = resolve; });
  await page.route("https://api.geoapify.com/**", async (route) => {
    await pending;
    try {
      await route.fulfill({ json: { features: addresses } });
    } finally {
      completed();
    }
  });
  await openReview(page);
  const requested = page.waitForRequest("https://api.geoapify.com/**");
  await page.getByRole("combobox").fill("Example Lane");
  await requested;
  await page.getByRole("combobox").fill("");
  release();
  await finished;
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveValue("");
  await expect(page.getByTestId("selection")).toBeEmpty();
});

test("failed and empty searches recover when the customer edits the address", async ({ page }) => {
  await page.route("https://api.geoapify.com/**", (route) => {
    const query = new URL(route.request().url()).searchParams.get("text");
    if (query === "Failed search") return route.fulfill({ status: 503, body: "Unavailable" });
    return route.fulfill({ json: { features: query === "No matches" ? [] : addresses } });
  });
  await openReview(page);
  const field = page.getByRole("combobox");
  await field.fill("Failed search");
  await expect(page.getByRole("status")).toContainText("Address search is unavailable");
  await field.fill("No matches");
  await expect(page.getByRole("status")).toContainText("No addresses found");
  await field.fill("Example Lane");
  await expect(page.getByRole("option")).toHaveCount(6);
  await expect(page.getByRole("status")).toBeEmpty();
});

test("address results stay within a scrolling mobile sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openReview(page);
  await page.getByRole("button", { name: "Open sheet" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Sheet address" }).fill("Example Lane");
  await expect(dialog.getByRole("option")).toHaveCount(6);
  await dialog.getByRole("combobox").press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await dialog.getByRole("combobox").press("ArrowDown");
  await expect(dialog.getByRole("option")).toHaveCount(6);
  await dialog.getByRole("option").last().click();
  await expect(dialog.getByRole("combobox")).toHaveValue(addresses[5].properties.formatted);
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox").focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
