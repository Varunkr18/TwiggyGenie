import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { testApp, testEmail } from "../test/app.js";

const t = testApp();
afterAll(() => t.close());

const profile = {
  name: "Asha",
  city: "Pune",
  diet: "veg",
  allergens: ["peanut"],
  budget: 600,
};

async function signup(body: Record<string, unknown>) {
  const res = await request(t.app).post("/api/auth/signup").send(body);
  if (res.body?.user?.id) t.track(res.body.user.id);
  return res;
}

describe("signup and login", () => {
  it("signup → login → GET profile", async () => {
    const email = testEmail();
    const s = await signup({
      ...profile,
      email: `  ${email.toUpperCase()} `,
      password: "correct-horse",
    });
    expect(s.status).toBe(201);
    expect(Object.keys(s.body).sort()).toEqual(["token", "user"]);
    expect(s.body.user.email).toBe(email);
    expect(s.body.user).not.toHaveProperty("password_hash");
    expect(s.body.user).not.toHaveProperty("passwordHash");

    const l = await request(t.app)
      .post("/api/auth/login")
      .send({ email, password: "correct-horse" });
    expect(l.status).toBe(200);
    expect(l.body.user.id).toBe(s.body.user.id);

    const p = await request(t.app)
      .get("/api/me/profile")
      .set("Authorization", `Bearer ${l.body.token}`);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({
      city: "Pune",
      diet: "veg",
      allergens: ["peanut"],
      budget: 600,
      address_text: "Pune city centre",
    });
  });

  it("missing lat/lng uses the city centre; given lat/lng are kept", async () => {
    const centre = await signup({
      ...profile,
      email: testEmail(),
      password: "password1",
    });
    const pinned = await signup({
      ...profile,
      email: testEmail(),
      password: "password1",
      lat: 18.6,
      lng: 73.9,
      address_text: "Flat 4",
    });
    const [row] = await t.db.query.cities.findMany({
      where: (c, { eq }) => eq(c.name, "Pune"),
    });
    expect(centre.body.user.profile.lat).toBeCloseTo(row!.centreLat, 6);
    expect(centre.body.user.profile.lng).toBeCloseTo(row!.centreLng, 6);
    expect(pinned.body.user.profile).toMatchObject({
      lat: 18.6,
      lng: 73.9,
      address_text: "Flat 4",
    });
  });

  it("a duplicate email → 409 EMAIL_TAKEN without leaking the hash", async () => {
    const email = testEmail();
    expect(
      (await signup({ ...profile, email, password: "password1" })).status,
    ).toBe(201);
    const dup = await signup({
      ...profile,
      email: email.toUpperCase(),
      password: "password2",
    });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("EMAIL_TAKEN");
    expect(JSON.stringify(dup.body)).not.toContain("$2");
  });

  it.each([
    ["a short password", { password: "short" }],
    ["a password over 72 bytes", { password: "é".repeat(37) }],
    ["a bad email", { email: "not-an-email" }],
    ["a missing name", { name: "" }],
    ["an unknown city", { city: "Paris" }],
  ])("%s → 400 VALIDATION_ERROR", async (_label, patch) => {
    const res = await signup({
      ...profile,
      email: testEmail(),
      password: "password1",
      ...patch,
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  it("ignores is_eval_user and id in the signup body", async () => {
    const res = await signup({
      ...profile,
      email: testEmail(),
      password: "password1",
      is_eval_user: true,
      id: "00000000-0000-4000-8000-000000000000",
    });
    expect(res.status).toBe(201);
    expect(res.body.user.id).not.toBe("00000000-0000-4000-8000-000000000000");
    const row = await t.db.query.users.findFirst({
      where: (u, { eq }) => eq(u.id, res.body.user.id),
    });
    expect(row?.isEvalUser).toBe(false);
  });

  it("wrong password and unknown email give the identical response", async () => {
    const email = testEmail();
    await signup({ ...profile, email, password: "password1" });
    const wrong = await request(t.app)
      .post("/api/auth/login")
      .send({ email, password: "password2" });
    const unknown = await request(t.app)
      .post("/api/auth/login")
      .send({ email: testEmail(), password: "password2" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(wrong.status);
    expect(unknown.body).toEqual(wrong.body);
    expect(wrong.body.code).toBe("INVALID_CREDENTIALS");
  });

  it("login with no body → 401 INVALID_CREDENTIALS", async () => {
    const res = await request(t.app).post("/api/auth/login");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("INVALID_CREDENTIALS");
  });
});

describe("rate limits", () => {
  const limited = testApp({
    rateLimits: { login: { windowMs: 60_000, limit: 2 } },
  });
  afterAll(() => limited.close());

  it("login is limited → 429 RATE_LIMITED", async () => {
    const send = () =>
      request(limited.app)
        .post("/api/auth/login")
        .send({ email: testEmail(), password: "password1" });
    expect((await send()).status).toBe(401);
    expect((await send()).status).toBe(401);
    const third = await send();
    expect(third.status).toBe(429);
    expect(third.body.code).toBe("RATE_LIMITED");
  });

  it("eval/token is not limited", async () => {
    for (let i = 0; i < 3; i += 1) {
      const res = await request(limited.app)
        .post("/api/eval/token")
        .send({ diet: "veg", city: "Pune" });
      expect(res.status).toBe(200);
      limited.track(res.body.token);
    }
  });
});
