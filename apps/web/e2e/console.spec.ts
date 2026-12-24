// No console errors, uncaught page errors or failed requests on our own pages. Only our origins count (the web app
// and the API): browser-extension and other third-party noise is ignored. No chat message is sent.
import { expect, test, type Page } from "@playwright/test";

const API_ORIGIN = `http://localhost:${process.env.E2E_API_PORT ?? "4100"}`;

function watch(page: Page, webOrigin: string) {
  const ours = (url: string | undefined) =>
    !!url && (url.startsWith(webOrigin) || url.startsWith(API_ORIGIN));
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && ours(m.location().url || page.url()))
      problems.push(`console: ${m.text()} (${m.location().url})`);
  });
  page.on("pageerror", (e) => {
    // An uncaught error from an extension's script names that script; ours name our origin or nothing at all.
    const stack = e.stack ?? "";
    if (/(chrome|moz|safari)-extension:\/\//.test(stack) && !stack.includes(webOrigin)) return;
    problems.push(`pageerror: ${e.message}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && ours(r.url())) problems.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  page.on("requestfailed", (r) => {
    // Next aborts prefetches when a navigation wins; that is not an error.
    if (ours(r.url()) && !/ERR_ABORTED|NS_BINDING_ABORTED/.test(r.failure()?.errorText ?? ""))
      problems.push(`failed ${r.method()} ${r.url()}: ${r.failure()?.errorText}`);
  });
  return problems;
}

async function visit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test("home, demo → chat, restaurants, a menu and orders log no errors on our origins", async ({ page, baseURL }) => {
  const problems = watch(page, new URL(baseURL!).origin);

  await visit(page, "/");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await page.waitForLoadState("networkidle");
  await visit(page, "/chat");
  await visit(page, "/restaurants");
  await visit(page, "/restaurants/R001");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await visit(page, "/orders");
  await visit(page, "/");

  expect(problems).toEqual([]);
});

test("the guard itself: an error logged by our page is caught", async ({ page, baseURL }) => {
  const problems = watch(page, new URL(baseURL!).origin);
  await visit(page, "/login");
  await page.evaluate(() => console.error("probe"));
  await expect.poll(() => problems.length).toBe(1);
  expect(problems[0]).toContain("probe");
});
