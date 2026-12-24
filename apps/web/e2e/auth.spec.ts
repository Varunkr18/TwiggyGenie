// Session changes on a production build (next start): the client router prefetches and caches there, unlike
// next dev. A protected page prefetched while signed out is the proxy's redirect to /login; if a later client-side
// push replayed it, "Try the demo" or "Log in" would land on /login. These tests let the landing page prefetch
// first, then check every session change lands where it should.
import { expect, test, type Page, type Request } from "@playwright/test";

const PROTECTED = /^\/(chat|restaurants|orders|profile)(\/|$)/;

/** Router prefetches of protected pages (RSC requests sent before any click). */
function watchProtectedPrefetches(page: Page): Request[] {
  const seen: Request[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    const headers = req.headers();
    const isRsc = headers["rsc"] === "1" || headers["next-router-prefetch"] !== undefined || url.searchParams.has("_rsc");
    if (isRsc && PROTECTED.test(url.pathname)) seen.push(req);
  });
  return seen;
}

/** Load the landing page and give the router every chance to prefetch: all links scrolled into view, network idle. */
async function landingAfterPrefetch(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Order food anywhere, with AI.");
  await page.waitForLoadState("networkidle");
  await page.mouse.wheel(0, 20_000);
  await page.getByRole("link", { name: "Browse restaurants" }).hover();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1_500);
}

async function expectChat(page: Page) {
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole("heading", { name: "Chat with Genie" })).toBeVisible();
}

test("landing loads → prefetch settles → Try the demo → lands on /chat (never /login)", async ({ page }) => {
  const prefetches = watchProtectedPrefetches(page);
  await landingAfterPrefetch(page);
  expect(prefetches.map((r) => r.url()), "no protected page is prefetched while signed out").toEqual([]);

  await page.getByRole("button", { name: "Try the demo" }).click();
  await expectChat(page);
  // The app's own links work after the session change.
  await page.getByRole("link", { name: "Restaurants", exact: true }).first().click();
  await expect(page).toHaveURL(/\/restaurants$/);
});

test("a signed-out click on a protected link goes to /login; Try the demo there still lands on /chat", async ({ page }) => {
  await landingAfterPrefetch(page);
  await page.getByRole("link", { name: "Chat with Genie" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expectChat(page);
});

test("sign up → /chat; log out → home; log in → /chat; log out; protected pages are closed again", async ({ page }) => {
  const prefetches = watchProtectedPrefetches(page);
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const password = "e2e-password-1234";

  await landingAfterPrefetch(page);
  await page.getByRole("link", { name: "Sign up" }).first().click();
  await expect(page).toHaveURL(/\/signup$/);
  await page.getByLabel("Name").fill("E2E Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("combobox", { name: "City" }).click();
  await page.getByRole("option", { name: "Pune" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await expectChat(page);
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Pune")).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Log in" }).first()).toBeVisible();

  await landingAfterPrefetch(page);
  await page.getByRole("link", { name: "Log in" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expectChat(page);

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  for (const path of ["/chat", "/restaurants", "/orders", "/profile"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
  expect(prefetches.filter((r) => r.headers()["next-router-prefetch"] !== undefined).map((r) => r.url())).toEqual([]);
});
