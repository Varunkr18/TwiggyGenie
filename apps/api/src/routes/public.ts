// GET /api/public/restaurants?city=: public, read-only, cached 5 minutes, per-IP rate limited.
// Never reads a user, a cart or a description. Separate from the 8 MCP tools and /api/eval/token.
import { CITIES } from "@twiggy/shared";
import { type RequestHandler, Router } from "express";
import type { Db } from "../db/index.js";
import { validationError } from "../http/errors.js";
import {
  type PublicRestaurantsOutput,
  publicCity,
  publicRestaurants,
} from "../services/public-catalog.js";

export const PUBLIC_CACHE_MS = 5 * 60_000;

export interface PublicDeps {
  getDb: () => Db;
  now: () => Date;
  limiter: RequestHandler;
}

export function publicRouter(deps: PublicDeps): Router {
  const router = Router();
  const cache = new Map<string, { until: number; body: PublicRestaurantsOutput }>();
  router.use(deps.limiter);
  router.get("/restaurants", async (req, res) => {
    const city = publicCity(req.query.city);
    if (!city)
      throw validationError(
        `Unknown city. city must be one of: ${CITIES.join(", ")}.`,
      );
    const t = Date.now();
    let hit = cache.get(city);
    if (!hit || hit.until <= t) {
      hit = { until: t + PUBLIC_CACHE_MS, body: await publicRestaurants(deps.getDb(), city, deps.now()) };
      cache.set(city, hit);
    }
    res.set("Cache-Control", `public, max-age=${PUBLIC_CACHE_MS / 1000}`);
    res.json(hit.body);
  });
  return router;
}
