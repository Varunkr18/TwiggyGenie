import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const app = createApp({
  getDb: () => {
    throw new Error("/health must not touch the database");
  },
  jwtSecret: "x".repeat(32),
  webOrigin: "http://localhost:3000",
});

describe("app basics", () => {
  it("GET /health returns 200 without a database", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("unknown routes return 404 NOT_FOUND", async () => {
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });

  it("malformed JSON is a 400 that does not echo the body", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email":"a@b.co","password":"hunter2-secret"');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
  });

  it("a body over 100kb is a 413 VALIDATION_ERROR", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ pad: "x".repeat(110_000) }));
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  it("CORS allows WEB_ORIGIN on /api and no other origin", async () => {
    const ok = await request(app)
      .options("/api/auth/login")
      .set("Origin", "http://localhost:3000")
      .set("Access-Control-Request-Method", "POST");
    expect(ok.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000",
    );
    const evil = await request(app)
      .get("/api/me/profile")
      .set("Origin", "https://evil.example");
    expect(evil.headers["access-control-allow-origin"]).not.toBe(
      "https://evil.example",
    );
  });

  it("sets helmet security headers", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
