// M10c warm redesign on the mock model (GENIE_MOCK=1): landing, app shell, cart rail steppers (REST cart, server
// guardrails), safety checks, restaurants, menu and orders. Screenshots at 1440 and 390 px in test-results/screens.
import { expect, test, type Page } from "@playwright/test";

const shots = "test-results/screens";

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

const rail = (page: Page) => page.getByRole("complementary", { name: "Your cart" });

test("landing: hero, honest stats, cuisines, real popular restaurants (no review counts), MCP section", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Order food anywhere, with AI.");
  await expect(page.getByRole("link", { name: "Chat with Genie" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Browse restaurants" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible();
  const stats = page.getByRole("region", { name: "Twiggy in numbers" });
  for (const t of ["120+", "3,000+", "6 cities", "AI assistant", "Diet & allergy safe"])
    await expect(stats.getByText(t)).toBeVisible();
  await expect(page.getByRole("region", { name: "Cuisines" }).getByRole("link")).toHaveCount(8);
  const popular = page.getByRole("region", { name: "Popular near you" }).getByRole("link", { name: /, rated / });
  await expect(popular).toHaveCount(8);
  // Real dataset ids, and no invented review counts such as "(2.9k)".
  await expect(popular.first()).toHaveAttribute("href", /\/restaurants\/R\d{3}$/);
  await expect(page.getByText(/\(\d+(\.\d+)?k\)/)).toHaveCount(0);
  await expect(page.getByText(/delivery fee|platform fee/i)).toHaveCount(0);
  await expect(page.getByText("https://twiggy-api.vercel.app/mcp")).toBeVisible();
  await page.screenshot({ path: `${shots}/landing-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Nothing wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `${shots}/landing-390.png`, fullPage: true });
});

test("chat rail: steppers change the cart through the REST cart; total = sum of items; safety checks pass", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page);
  await expect(rail(page).getByLabel("Safety checks")).toBeVisible();
  await say(page, "paneer");
  await page.getByLabel("Dishes Genie found").getByRole("button", { name: /^Add (?!all$)/ }).first().click();
  const items = rail(page).getByLabel("Cart items");
  await expect(items.getByText(/^1 × ₹\d+$/)).toBeVisible();

  // + sets quantity 2 (REST, no chat message), − brings it back to 1.
  const before = await page.getByRole("log").getByRole("article").count();
  await rail(page).getByRole("button", { name: /^One more / }).click();
  await expect(items.getByText(/^2 × ₹(\d+) = ₹\d+$/)).toBeVisible();
  const [, unit, line] = /^2 × ₹(\d+) = ₹(\d+)$/.exec((await items.getByText(/^2 × /).textContent())!)!;
  expect(Number(line)).toBe(2 * Number(unit));
  await expect(rail(page).getByText(`₹${line}`, { exact: true })).toBeVisible();
  expect(await page.getByRole("log").getByRole("article").count()).toBe(before);
  await expect(page.getByLabel("Cart items").getByText("No delivery or platform fees")).toHaveCount(0);
  await expect(rail(page).getByText("The sum of your items. No delivery or platform fees.")).toBeVisible();

  // The budget check follows the cart total (the demo budget is ₹500).
  const checks = rail(page).getByLabel("Checks for this cart");
  await expect(checks.locator('[data-state="fail"]')).toHaveCount(Number(line) > 500 ? 1 : 0);

  await rail(page).getByRole("button", { name: /^One less / }).click();
  await expect(items.getByText(/^1 × ₹\d+$/)).toBeVisible();
  await expect(checks.locator('[data-state="ok"]')).toHaveCount(3);
  for (const label of ["Vegetarian", "No peanuts", "Within budget (₹500)"]) await expect(checks.getByText(label)).toBeVisible();
  await page.screenshot({ path: `${shots}/chat-rail-1440.png` });

  // "Preview order" asks Genie; the preview card and its gate are unchanged.
  await rail(page).getByRole("button", { name: "Preview order" }).click();
  await expect(page.getByLabel("Order preview").getByRole("button", { name: "Yes, place it" })).toBeVisible();
});

test("over budget: the safety card shows a red ✗ with the reason", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page);
  await say(page, "paneer");
  await page.getByLabel("Dishes Genie found").getByRole("button", { name: /^Add (?!all$)/ }).first().click();
  const more = rail(page).getByRole("button", { name: /^One more / });
  await expect(more).toBeVisible();
  for (let q = 2; q <= 3; q++) {
    await more.click();
    await expect(rail(page).getByLabel("Cart items").getByText(new RegExp(`^${q} × `))).toBeVisible();
  }
  const budget = rail(page).getByLabel("Checks for this cart").locator('[data-state="fail"]');
  await expect(budget.getByText("Within budget (₹500)")).toBeVisible();
  await expect(budget.getByText(/^₹\d+ is ₹\d+ over your budget$/)).toBeVisible();
});

test("phone (390px): bottom nav, cart sheet from the nav, no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startDemo(page);
  const bottom = page.getByRole("navigation", { name: "Bottom navigation" });
  await expect(bottom).toBeVisible();
  for (const name of ["Genie Chat", "Restaurants", "My Orders"]) await expect(bottom.getByRole("link", { name })).toBeVisible();
  await expect(rail(page)).toBeHidden();
  await page.screenshot({ path: `${shots}/chat-empty-390.png` });
  await bottom.getByRole("button", { name: /^View cart/ }).click();
  await expect(page.getByRole("dialog", { name: "Your cart" }).getByText("Your cart is empty.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("restaurants and orders need a session", async ({ page }) => {
  for (const path of ["/restaurants", "/restaurants/R001", "/orders"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
});

test("restaurants: real grid, cuisine chips from ?cuisine=, search; no review counts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page);
  await page.goto("/restaurants");
  await expect(page.getByRole("heading", { level: 1, name: "Restaurants in Bengaluru" })).toBeVisible();
  const cards = page.locator('a[href^="/restaurants/R"]');
  await expect(cards).toHaveCount(20);
  await expect(page.getByText(/reviews?\b/i)).toHaveCount(0);
  await page.screenshot({ path: `${shots}/restaurants-1440.png` });

  await page.getByRole("group", { name: "Filter by cuisine" }).getByRole("button", { name: "Desserts" }).click();
  for (const label of await cards.evaluateAll((as) => as.map((a) => a.getAttribute("aria-label") ?? "")))
    expect(label).toMatch(/, Desserts, rated /);

  await page.goto("/restaurants?cuisine=Chinese");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(20);
  await page.getByRole("searchbox", { name: "Search restaurants" }).fill("zzz-no-such-place");
  await expect(page.getByRole("heading", { name: "No restaurants match" })).toBeVisible();
  await expect(cards).toHaveCount(0);
});

test("menu: blocked dishes greyed with the reason; Add uses the REST cart; another restaurant asks to start a new cart", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page);
  await page.goto("/restaurants/R055");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const menu = page.getByRole("list", { name: "Menu" });
  const chikki = menu.getByRole("listitem").filter({ hasText: "Peanut Chikki" }).first();
  await expect(chikki.getByText("Contains peanut")).toBeVisible();
  await expect(chikki.getByRole("button", { name: /^Add / })).toHaveCount(0);

  await menu.getByRole("button", { name: "Add Gulab Jamun" }).first().click();
  await expect(page.getByText("Added Gulab Jamun to your cart.")).toBeVisible();
  await expect(rail(page).getByLabel("Cart items").getByText("Gulab Jamun")).toBeVisible();
  await expect(rail(page).getByLabel("Checks for this cart").locator('[data-state="ok"]')).toHaveCount(3);
  await page.screenshot({ path: `${shots}/menu-1440.png` });

  await page.goto("/restaurants/R001");
  await page.getByRole("list", { name: "Menu" }).getByRole("button", { name: /^Add / }).first().click();
  await expect(page.getByText("Your cart has dishes from another restaurant.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Start a new cart", exact: true }).click();
  await expect(rail(page).getByText("Chaat Hub 1")).toBeVisible();
  await expect(rail(page).getByLabel("Cart items").getByText("Gulab Jamun")).toHaveCount(0);
});

test("orders: past orders with short ids and status; totals without fees; phone layout", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page);
  await page.goto("/orders");
  await expect(page.getByRole("heading", { level: 1, name: "My orders" })).toBeVisible();
  await expect(page.getByText("There are no delivery or platform fees.", { exact: false })).toBeVisible();
  const past = page.getByRole("list", { name: "Past orders" });
  await expect(past.getByRole("listitem").first()).toBeVisible();
  await expect(past.getByText(/ · #[0-9A-F]{6}$/).first()).toBeVisible();
  await expect(past.getByText("Delivered").first()).toBeVisible();
  await page.screenshot({ path: `${shots}/orders-1440.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Bottom navigation" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `${shots}/orders-390.png`, fullPage: true });
});
