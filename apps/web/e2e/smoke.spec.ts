import { expect, request, test, type Page } from "@playwright/test";

const DEMO_EMAIL = "demo-veg@twiggy.app";

async function sessionUserId(page: Page): Promise<string> {
  const cookie = (await page.context().cookies()).find(
    (c) => c.name === "twiggy_session",
  );
  expect(cookie, "session cookie").toBeTruthy();
  expect(cookie!.httpOnly).toBe(true);
  expect(cookie!.secure).toBe(true);
  expect(cookie!.sameSite).toBe("Lax");
  const payload = JSON.parse(
    Buffer.from(cookie!.value.split(".")[1], "base64url").toString(),
  );
  return payload.sub as string;
}

test("protected pages redirect to /login without a session", async ({
  page,
}) => {
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login$/);
});

test("landing → demo account login → chat → profile → logout", async ({
  page,
}) => {
  const password = process.env.DEMO_PASSWORD;
  test.skip(!password, "DEMO_PASSWORD is not set");

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Order food anywhere, with AI.",
  );
  await expect(
    page.getByText("https://twiggy-api.vercel.app/mcp"),
  ).toBeVisible();

  await page.getByRole("link", { name: "Log in" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(DEMO_EMAIL);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Log in" }).click();

  await expect(page).toHaveURL(/\/chat$/);
  await expect(
    page.getByRole("heading", { name: "Chat with Genie" }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Your cart" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Bengaluru")).toBeVisible();
  // The token never reaches client JS.
  expect(await page.evaluate(() => document.cookie)).not.toContain(
    "twiggy_session",
  );

  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(
    page.getByRole("radio", { name: "Vegetarian", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Peanut", exact: true }),
  ).toBeChecked();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/login$/);
});

test("two 'Try the demo' sessions get different users and separate carts", async ({
  browser,
}) => {
  const tokens: string[] = [];
  const ids: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Try the demo" }).click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByRole("navigation", { name: "Main" }).getByText("Bengaluru")).toBeVisible();
    ids.push(await sessionUserId(page));
    tokens.push(
      (await page.context().cookies()).find((c) => c.name === "twiggy_session")!
        .value,
    );
    await context.close();
  }
  expect(ids[0]).not.toBe(ids[1]);

  // Guest A adds a dish (test-only: straight to the API with A's token); guest B's cart stays empty.
  const api = await request.newContext({
    baseURL: `http://localhost:${process.env.E2E_API_PORT ?? "4100"}`,
  });
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const add = await api.post("/api/cart/items", {
    headers: auth(tokens[0]),
    data: { dish_id: "D0001", quantity: 1 },
  });
  expect(add.ok(), await add.text()).toBe(true);
  const cartA = await (
    await api.get("/api/cart", { headers: auth(tokens[0]) })
  ).json();
  const cartB = await (
    await api.get("/api/cart", { headers: auth(tokens[1]) })
  ).json();
  expect(cartA.items).toHaveLength(1);
  expect(cartB.items).toHaveLength(0);
  await api.dispose();
});
