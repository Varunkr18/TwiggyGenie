import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { testApp } from "../test/app.js";

const t = testApp();
afterAll(() => t.close());

async function evalToken(body: unknown, contentType?: string) {
  let req = request(t.app).post("/api/eval/token");
  if (contentType) req = req.set("Content-Type", contentType);
  const res = body === undefined ? await req : await req.send(body as object);
  if (res.status === 200) t.track(res.body.token);
  return res;
}

const profileOf = (token: string) =>
  request(t.app).get("/api/me/profile").set("Authorization", `Bearer ${token}`);

describe("POST /api/eval/token", () => {
  it("returns exactly {token}, and the token works on GET /api/me/profile", async () => {
    const res = await evalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Mumbai",
      budget: 500,
    });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(["token"]);
    expect(typeof res.body.token).toBe("string");
    const p = await profileOf(res.body.token);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({
      diet: "veg",
      allergens: ["peanut"],
      city: "Mumbai",
      budget: 500,
      address_text: "Mumbai city centre",
    });
  });

  it("creates a new user on every call", async () => {
    const a = await evalToken({ diet: "jain", city: "Delhi" });
    const b = await evalToken({ diet: "jain", city: "Delhi" });
    expect(t.track(a.body.token)).not.toBe(t.track(b.body.token));
  });

  it("creates a passwordless eval user", async () => {
    const res = await evalToken({ diet: "veg", city: "Pune" });
    const id = t.track(res.body.token);
    const row = await t.db.query.users.findFirst({
      where: (u, { eq }) => eq(u.id, id),
    });
    expect(row).toMatchObject({
      isEvalUser: true,
      guestKind: "eval",
      email: null,
      passwordHash: null,
    });
  });

  it("normalizes lenient input", async () => {
    const res = await evalToken({
      diet: "Non-Veg",
      allergens: ["Peanuts", "milk"],
      city: "bangalore",
      budget: "450",
    });
    expect(res.status).toBe(200);
    expect((await profileOf(res.body.token)).body).toMatchObject({
      diet: "nonveg",
      allergens: ["peanut", "dairy"],
      city: "Bengaluru",
      budget: 450,
    });
  });

  it("missing budget → 500, missing allergens → []", async () => {
    const res = await evalToken({ diet: "veg", city: "Chennai" });
    expect((await profileOf(res.body.token)).body).toMatchObject({
      budget: 500,
      allergens: [],
    });
  });

  it("accepts eggetarian", async () => {
    const res = await evalToken({ diet: "eggetarian", city: "Hyderabad" });
    expect(res.status).toBe(200);
    expect((await profileOf(res.body.token)).body.diet).toBe("eggetarian");
  });

  it("always uses the city centre, even if lat/lng are sent", async () => {
    const res = await evalToken({
      diet: "veg",
      city: "Pune",
      lat: 1,
      lng: 2,
      address_text: "elsewhere",
    });
    const p = (await profileOf(res.body.token)).body;
    const centre = await t.db.query.cities.findFirst({
      where: (c, { eq }) => eq(c.name, "Pune"),
    });
    expect(p.lat).toBeCloseTo(centre!.centreLat, 6);
    expect(p.lng).toBeCloseTo(centre!.centreLng, 6);
    expect(p.address_text).toBe("Pune city centre");
  });

  it("parses a JSON body sent without a JSON Content-Type", async () => {
    const res = await evalToken(
      JSON.stringify({ diet: "veg", city: "Pune" }),
      "text/plain",
    );
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(["token"]);
  });

  it("an unknown city → 400 listing the 6 valid cities", async () => {
    const res = await evalToken({ diet: "veg", city: "Kolkata" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(res.body.message).toContain(
      "Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune",
    );
  });

  it.each([
    ["a bad diet", { diet: "vegan", city: "Pune" }],
    ["a missing diet", { city: "Pune" }],
    ["a bad budget", { diet: "veg", city: "Pune", budget: -5 }],
    ["a decimal budget", { diet: "veg", city: "Pune", budget: "12.5" }],
  ])("%s → 400 VALIDATION_ERROR", async (_label, body) => {
    const res = await evalToken(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  it("no body → 400 naming diet and city", async () => {
    const res = await evalToken(undefined);
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("diet is required");
    expect(res.body.message).toContain("city is required");
  });

  it("the passwordless eval user can't log in", async () => {
    await evalToken({ diet: "veg", city: "Pune" });
    for (const body of [
      { email: null, password: "" },
      { email: "", password: "" },
      {},
    ]) {
      const res = await request(t.app).post("/api/auth/login").send(body);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_CREDENTIALS");
    }
  });
});
