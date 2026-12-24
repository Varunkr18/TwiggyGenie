import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { signToken } from "../auth/jwt.js";
import { users } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { TEST_JWT_SECRET, testApp, testEmail } from "../test/app.js";

const t = testApp();
afterAll(() => t.close());

async function newUser(extra: Record<string, unknown> = {}) {
  const res = await request(t.app)
    .post("/api/auth/signup")
    .send({
      email: testEmail(),
      password: "password1",
      name: "U",
      city: "Mumbai",
      diet: "nonveg",
      budget: 700,
      ...extra,
    });
  expect(res.status).toBe(201);
  t.track(res.body.user.id);
  return { id: res.body.user.id as string, token: res.body.token as string };
}

const get = (token: string) =>
  request(t.app).get("/api/me/profile").set("Authorization", `Bearer ${token}`);
const put = (token: string, body: object) =>
  request(t.app)
    .put("/api/me/profile")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
const centreOf = (city: string) =>
  t.db.query.cities.findFirst({ where: (c, { eq: e }) => e(c.name, city) });
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("tokens on /api/me/profile", () => {
  it.each([
    ["no header", undefined],
    ["garbage", "Bearer not.a.token"],
    ["no Bearer prefix", "TOKEN"],
  ])("%s → 401 UNAUTHORIZED", async (_label, header) => {
    let req = request(t.app).get("/api/me/profile");
    if (header) req = req.set("Authorization", header);
    const res = await req;
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
    expect(res.headers["www-authenticate"]).toBe("Bearer");
  });

  it("expired, wrongly-signed, alg none, HS512, non-uuid sub and deleted-user tokens → 401", async () => {
    const { id } = await newUser();
    const now = Math.floor(Date.now() / 1000);
    const tokens = {
      expired: jwt.sign({ sub: id, exp: now - 60 }, TEST_JWT_SECRET, {
        algorithm: "HS256",
      }),
      wrongSecret: signToken(id, "another-secret-that-is-32-chars-long!!"),
      algNone: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, exp: now + 600 })}.`,
      algNoneFakeSig: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, exp: now + 600 })}.abc`,
      hs512: jwt.sign({}, TEST_JWT_SECRET, {
        algorithm: "HS512",
        subject: id,
        expiresIn: "1h",
      }),
      nonUuidSub: jwt.sign({}, TEST_JWT_SECRET, {
        algorithm: "HS256",
        subject: "1 OR 1=1",
        expiresIn: "1h",
      }),
      badPayload: `${b64({ alg: "HS256", typ: "JWT" })}.bm90LWpzb24.sig`,
    };
    for (const [name, token] of Object.entries(tokens)) {
      const res = await get(token);
      expect([name, res.status, res.body.code]).toEqual([
        name,
        401,
        "UNAUTHORIZED",
      ]);
    }

    const ghost = await newUser();
    await t.db.delete(users).where(eq(users.id, ghost.id));
    expect((await get(ghost.token)).status).toBe(401);
  });

  it("a valid token works", async () => {
    const { token } = await newUser();
    expect((await get(token)).status).toBe(200);
  });
});

describe("PUT /api/me/profile", () => {
  it("is a partial update: budget 800, then only a new address → budget still 800", async () => {
    const { token } = await newUser({ allergens: ["egg"] });
    expect((await put(token, { budget: 800 })).body.budget).toBe(800);
    const res = await put(token, { address_text: "12 Marine Drive" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      budget: 800,
      diet: "nonveg",
      allergens: ["egg"],
      city: "Mumbai",
      address_text: "12 Marine Drive",
    });
  });

  it("an update without lat/lng uses the city centre", async () => {
    const { token } = await newUser({
      lat: 19.2,
      lng: 72.9,
      address_text: "Old flat",
    });
    const res = await put(token, { city: "bombay", address_text: "New flat" });
    const centre = await centreOf("Mumbai");
    expect(res.body.lat).toBeCloseTo(centre!.centreLat, 6);
    expect(res.body.lng).toBeCloseTo(centre!.centreLng, 6);

    const moved = await put(token, { city: "Delhi" });
    const delhi = await centreOf("Delhi");
    expect(moved.body).toMatchObject({
      city: "Delhi",
      address_text: "Delhi city centre",
    });
    expect(moved.body.lat).toBeCloseTo(delhi!.centreLat, 6);
  });

  it("keeps lat/lng when they are sent, and keeps them when only diet changes", async () => {
    const { token } = await newUser();
    const pinned = await put(token, {
      address_text: "Pinned",
      lat: 19.1,
      lng: 72.8,
    });
    expect(pinned.body).toMatchObject({ lat: 19.1, lng: 72.8 });
    const diet = await put(token, { diet: "jain" });
    expect(diet.body).toMatchObject({
      diet: "jain",
      lat: 19.1,
      lng: 72.8,
      address_text: "Pinned",
    });
  });

  it("validates like signup", async () => {
    const { token } = await newUser();
    for (const body of [
      {},
      { budget: 0 },
      { city: "Paris" },
      { diet: "vegan" },
      { lat: 10 },
    ]) {
      const res = await put(token, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    }
  });

  it("user A can't see or change user B's profile", async () => {
    const a = await newUser({ budget: 300, city: "Pune" });
    const b = await newUser({ budget: 900, city: "Chennai" });
    expect((await get(a.token)).body).toMatchObject({
      budget: 300,
      city: "Pune",
    });
    expect((await get(b.token)).body).toMatchObject({
      budget: 900,
      city: "Chennai",
    });

    const res = await put(a.token, {
      user_id: b.id,
      userId: b.id,
      budget: 111,
    });
    expect(res.body.budget).toBe(111);
    expect((await get(b.token)).body.budget).toBe(900);
  });

  it("requires a token", async () => {
    const res = await request(t.app)
      .put("/api/me/profile")
      .send({ budget: 100 });
    expect(res.status).toBe(401);
  });
});

describe("read-only demo accounts", () => {
  it("PUT /api/me/profile → 403 FORBIDDEN with a next step; the profile is unchanged and GET still works", async () => {
    const email = `demo-t${Date.now()}${Math.floor(Math.random() * 1e6)}@twiggy.app`;
    const { token } = await newUser({ email });
    const before = await get(token);
    const res = await put(token, { budget: 999, city: "Delhi" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.message).toMatch(/read-only/);
    expect(res.body.message).toMatch(/Sign up/);
    const after = await get(token);
    expect(after.status).toBe(200);
    expect(after.body).toEqual(before.body);
  });

  it("an ordinary account whose email only looks similar can still edit its profile", async () => {
    const { token } = await newUser({ email: `notdemo-${Date.now()}@twiggy.app` });
    const res = await put(token, { budget: 650 });
    expect(res.status).toBe(200);
    expect(res.body.budget).toBe(650);
  });
});
