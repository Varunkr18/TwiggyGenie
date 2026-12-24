// M10 on the mock model (GENIE_MOCK=1): live tracking, "your usual", time-of-day chips and saved chat history.
// The e2e API runs with SIM_SPEED=120, so a whole order timeline takes about 15 seconds.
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

/** A UTC Date for this India time today (IST = UTC+5:30). */
const ist = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 24, hh, mm) - 5.5 * 60 * 60_000);

test("live tracker: Placed → … → Delivered with an ETA countdown, in the chat and the cart panel", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await startDemo(page);
  await say(page, "paneer");
  await page.getByLabel("Dishes Genie found").getByRole("button", { name: /^Add / }).first().click();
  await expect(cart(page).getByLabel("Cart items").getByText(/^1 × /)).toBeVisible();
  await say(page, "place the order");
  await page.getByLabel("Order preview").getByRole("button", { name: "Yes, place it" }).click();

  const placed = page.getByLabel("Order placed");
  const tracker = placed.getByLabel("Live order tracking");
  await expect(tracker).toBeVisible();
  await expect(tracker.getByRole("list", { name: "Order progress" })).toBeVisible();
  await expect(tracker.getByText(/^Arriving in \d+:\d{2}$/)).toBeVisible();
  // The cart panel shows the same active order.
  const active = cart(page).getByLabel("Your active order");
  await expect(active.getByLabel("Live order tracking")).toBeVisible();
  await page.screenshot({ path: `${shots}/tracker-early-1280.png` });

  // Watch the status change step by step (PLACED and ACCEPTED last under a second at SIM_SPEED=120).
  const seen = new Set<string>();
  await expect
    .poll(
      async () => {
        const s = (await tracker.getAttribute("data-status")) ?? "";
        if (s === "OUT_FOR_DELIVERY" && !seen.has(s)) await page.screenshot({ path: `${shots}/tracker-out-1280.png` });
        if (s) seen.add(s);
        return s;
      },
      { timeout: 60_000, intervals: [100] },
    )
    .toBe("DELIVERED");
  expect([...seen]).toEqual(expect.arrayContaining(["PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]));
  await expect(tracker.getByText(/^Delivered at .+ Enjoy your meal!$/)).toBeVisible();
  await expect(active.getByText(/^Delivered/).first()).toBeVisible();
  await page.screenshot({ path: `${shots}/tracker-delivered-1280.png` });
});

test("your usual: a fresh demo guest sees the chip; it sends a chat message (nothing is added by itself)", async ({ page }) => {
  await startDemo(page);
  const usual = page.getByText(/^🔁 Your usual: .+ from .+\?$/);
  await expect(usual).toBeVisible();
  await expect(cart(page).getByText("Your cart is empty.")).toBeVisible();
  const label = (await usual.textContent())!;
  const dish = /Your usual: (.+) from /.exec(label)![1]!;
  await page.screenshot({ path: `${shots}/usual-chip-1280.png` });
  await usual.click();
  await expect(page.getByText(new RegExp(`Get me my usual: ${dish.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))).toBeVisible();
  await expect(page.getByLabel("Dishes Genie found").getByText(dish).first()).toBeVisible();
  await expect(cart(page).getByText("Your cart is empty.")).toBeVisible();
});

for (const [hh, mm, chip] of [
  [8, 0, "Breakfast: idli, dosa or poha"],
  [13, 0, "A filling lunch thali"],
  [16, 30, "Evening snacks under ₹200"],
  [20, 0, "Dinner: biryani or curry"],
  [0, 30, "Late-night food from the night kitchens"],
] as const)
  test(`time chips at ${hh}:${String(mm).padStart(2, "0")} IST show "${chip}" beside the generic chips`, async ({ page }) => {
    await page.clock.setFixedTime(ist(hh, mm));
    await startDemo(page);
    const chips = page.getByLabel("Quick replies");
    await expect(chips.getByText(chip)).toBeVisible();
    await expect(chips.getByText("Spicy under ₹300")).toBeVisible();
    for (const other of ["Breakfast: idli", "A filling lunch thali", "Evening snacks", "Dinner: biryani", "Late-night food"])
      if (!chip.startsWith(other)) await expect(chips.getByText(other)).toHaveCount(0);
  });

test("chat history survives a reload and is cleared on logout", async ({ page }) => {
  await startDemo(page);
  await say(page, "paneer");
  await expect(page.getByLabel("Dishes Genie found")).toBeVisible();
  await page.reload();
  await expect(page.getByText("paneer", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Dishes Genie found")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("genie-chat:")))).toHaveLength(1);

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("genie-chat:")))).toEqual([]);
  // A new guest in the same tab starts with an empty chat.
  await startDemo(page);
  await expect(page.getByRole("heading", { name: /What are you craving/ })).toBeVisible();
  await expect(page.getByText("paneer", { exact: true })).toHaveCount(0);
});

test("a demo account is greeted by name and sees its usual", async ({ page }) => {
  const password = process.env.DEMO_PASSWORD;
  test.skip(!password, "DEMO_PASSWORD is not set");
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo-veg@twiggy.app");
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  // demo-veg is a shared account: earlier runs may have left a chat; a fresh tab has none.
  await expect(page.getByRole("heading", { name: "Hi Asha! What are you craving?" })).toBeVisible();
  await expect(page.getByText(/^🔁 Your usual: .+ from .+\?$/)).toBeVisible();
});
