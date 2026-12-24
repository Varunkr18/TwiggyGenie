// Genie chat end to end with the scripted mock model (GENIE_MOCK=1 in playwright.config.ts): no OpenAI calls.
// Real API on the TEST database, real /mcp tools, real confirmation gate.
import { expect, test, type Page } from "@playwright/test";

async function startDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Bengaluru")).toBeVisible();
}

async function say(page: Page, text: string) {
  const box = page.getByRole("textbox").last();
  await box.fill(text);
  await box.press("Enter");
}

const cart = (page: Page) => page.getByRole("complementary", { name: "Your cart" });
const shots = "test-results/screens";

test("chip → dish cards → Add (no preview) → 'place the order' → preview → Yes → success card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await startDemo(page);
  await expect(cart(page).getByText("Your cart is empty.")).toBeVisible();

  // Empty state: a greeting and four quick replies that send messages.
  await expect(page.getByRole("heading", { name: /What are you craving today/ })).toBeVisible();
  const chips = page.getByLabel("Quick replies");
  for (const label of ["Spicy under ₹300", "Something sweet", "Fast delivery (under 30 min)", "What's in my cart?"])
    await expect(chips.getByText(label)).toBeVisible();
  await page.screenshot({ path: `${shots}/chat-empty-1280.png` });
  await chips.getByText("Spicy under ₹300").click();

  // Photo dish cards (at most 6 at first) with an Add button each, and quick replies that send messages.
  const dishes = page.getByLabel("Dishes Genie found");
  const addButtons = dishes.getByRole("button", { name: /^Add (?!all$)/ });
  await expect(addButtons.first()).toBeVisible();
  expect(await addButtons.count()).toBeLessThanOrEqual(6);
  await expect(dishes.getByLabel("Suggested replies").getByText(/^Just the /)).toBeVisible();
  await expect(dishes.getByText("Show more options")).toBeVisible();
  // The readable trace: a footer naming the MCP tools; it opens into friendly step labels.
  await page.getByText("MCP tools: search_restaurants").click();
  const steps = page.getByLabel("Genie's steps").first();
  await expect(steps.getByText(/^Found \d+ dish/)).toBeVisible();
  await expect(dishes.getByRole("img", { name: "Vegetarian" }).first()).toBeVisible();
  await expect(dishes.getByRole("img", { name: /^(Spice \d of 5|Not spicy)$/ }).first()).toBeVisible();
  // No developer numbers without ?debug=1: no timings; result codes only inside an opened step.
  await expect(page.getByText(/first word|done in/)).toHaveCount(0);
  await expect(page.getByText(/^Result: OK/)).toBeHidden();
  await page.screenshot({ path: `${shots}/chat-dishes-1280.png` });

  // Add sends a chat message; Genie adds and asks, and does NOT preview yet.
  await addButtons.first().click();
  await expect(page.getByText(/Anything else, or shall I place the order\?/)).toBeVisible();
  await expect(page.getByLabel("Order preview")).toHaveCount(0);
  await expect(cart(page).getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();

  await say(page, "place the order");
  const preview = page.getByLabel("Order preview");
  await expect(preview).toBeVisible();
  await expect(preview.getByText("Your order")).toBeVisible();
  await expect(preview.getByText("Total")).toBeVisible();
  await expect(page.getByText(/Here's your order\. Shall I place it\?/)).toBeVisible();
  await expect(preview.getByRole("button", { name: "Not now" })).toBeVisible();
  await page.screenshot({ path: `${shots}/chat-preview-1280.png` });

  await preview.getByRole("button", { name: "Yes, place it" }).click();
  const placed = page.getByLabel("Order placed");
  await expect(placed).toBeVisible();
  await expect(placed.getByText(/Order #[0-9A-F]{6},/)).toBeVisible();
  await expect(placed.getByRole("button", { name: "Track order" })).toBeVisible();
  await expect(page.getByText(/Order #[0-9A-F]{6} is placed!/)).toBeVisible();
  // Placing the order empties the cart; the buttons are gone.
  await expect(cart(page).getByText("Your cart is empty.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, place it" })).toHaveCount(0);
  await page.screenshot({ path: `${shots}/chat-placed-1280.png` });

  // A step's details (tool, inputs, result code, full order id) only when it is opened.
  await page.getByText("MCP tools: place_order").click();
  await page.getByLabel("Genie's steps").last().getByRole("button", { name: /placed/ }).click();
  await expect(page.getByText(/^Result: OK/).last()).toBeVisible();
  await expect(page.getByText(/^Order id: /)).toBeVisible();

  // Time to first visible word is still measured in the browser for each turn.
  const timings = await page.evaluate(() => window.__genieTimings ?? []);
  expect(timings).toHaveLength(4);
  for (const t of timings) expect(t.firstVisibleMs).toBeGreaterThan(0);
  console.log(`first visible word (mock): ${timings.map((t) => Math.round(t.firstVisibleMs)).join(" ms, ")} ms`);
});

test("one item in the cart + 'make it two' → quantity 2 without a question", async ({ page }) => {
  await startDemo(page);
  await say(page, "paneer");
  await page.getByLabel("Dishes Genie found").getByRole("button", { name: /^Add / }).first().click();
  await expect(cart(page).getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();
  await say(page, "make it two");
  await expect(cart(page).getByLabel("Cart items").getByText(/^2 × /)).toBeVisible();
  await expect(page.getByText(/Which dish should I change/)).toHaveCount(0);
});

test("a vague message gets one clarifying question", async ({ page }) => {
  await startDemo(page);
  await say(page, "hi");
  await expect(page.getByText(/Any dish or cuisine in mind/)).toBeVisible();
});

test("Not now keeps the order unplaced and the cart intact", async ({ page }) => {
  await startDemo(page);
  await say(page, "order paneer");
  const preview = page.getByLabel("Order preview");
  await expect(preview.getByRole("button", { name: "Not now" })).toBeVisible();
  await preview.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText(/I won't place it/)).toBeVisible();
  await expect(cart(page).getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();
});

// Timings are a dev tool: next dev shows them with ?debug=1; a production build (the default e2e mode) never does.
test("?debug=1 shows the timings in dev and never in a production build", async ({ page }) => {
  const isDev = process.env.E2E_MODE === "dev";
  await startDemo(page);
  await page.goto("/chat?debug=1");
  await say(page, "hi");
  if (isDev) await expect(page.getByText(/first word \d/)).toBeVisible();
  else {
    await expect(page.getByRole("log").getByRole("article").nth(1)).toBeVisible();
    await expect(page.getByText(/first word \d/)).toHaveCount(0);
  }
});

test("phone (390px): the cart is a bar that opens a bottom sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startDemo(page);
  await expect(cart(page)).toBeHidden();
  await page.screenshot({ path: `${shots}/chat-empty-390.png` });
  await say(page, "paneer");
  await page.getByLabel("Dishes Genie found").getByRole("button", { name: /^Add / }).first().click();
  const bar = page.getByRole("button", { name: /^View cart, 1 item, ₹\d+$/ });
  await expect(bar).toBeVisible();
  await page.screenshot({ path: `${shots}/chat-390.png` });
  await bar.click();
  const sheet = page.getByRole("dialog", { name: "Your cart" });
  await expect(sheet.getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();
  await page.screenshot({ path: `${shots}/chat-cart-sheet-390.png` });
});

// The notices are UI message streams from /api/chat (limits are tested on the API; here only how they look).
for (const notice of [
  { kind: "rate_limit", text: "You have sent 20 messages in 10 minutes. Take a short break, then try again. Your cart is safe meanwhile." },
  { kind: "daily_cap", text: "Genie is resting for today: the daily chat limit is used up. Please come back tomorrow." },
  { kind: "resting", text: "Genie is resting, please try again later." },
]) {
  test(`a ${notice.kind} notice shows as a friendly banner, not an error`, async ({ page }) => {
    await startDemo(page);
    await page.route("**/api/chat", (route) =>
      route.fulfill({
        status: 200,
        headers: { "Content-Type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
        body: [{ type: "start" }, { type: "data-notice", data: notice }, { type: "finish" }]
          .map((c) => `data: ${JSON.stringify(c)}\n\n`)
          .join("") + "data: [DONE]\n\n",
      }),
    );
    await say(page, "paneer");
    await expect(page.getByText(notice.text)).toBeVisible();
    await expect(page.getByText("Genie could not answer")).toHaveCount(0);
  });
}
