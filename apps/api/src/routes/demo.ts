// POST /api/demo/guest: the web app's "Try the demo" guest. Like /api/eval/token (a fresh user at the city centre,
// flagged is_eval_user with guest_kind demo, so cleanup covers it) plus 3 past DELIVERED orders, so "your usual" shows at once.
// Only the Twiggy web server may call it (X-Twiggy-Internal-Key = INTERNAL_API_KEY). /api/eval/token is unchanged:
// judges' users never get made-up history.
import { normalizeProfileInput } from "@twiggy/shared";
import { Router } from "express";
import { signToken } from "../auth/jwt.js";
import type { AuthDeps } from "../auth/require-user.js";
import { seedPastOrders } from "../db/past-orders.js";
import { INTERNAL_KEY_HEADER, safeEqual } from "../http/client-key.js";
import { ApiError, validationError } from "../http/errors.js";
import { createUserWithProfile } from "../users/service.js";

export function demoRouter(
  deps: AuthDeps & { internalApiKey?: string; now: () => Date },
): Router {
  const router = Router();

  router.post("/guest", async (req, res) => {
    const key = req.get(INTERNAL_KEY_HEADER);
    if (!deps.internalApiKey || !key || !safeEqual(key, deps.internalApiKey))
      throw ApiError.of(
        "FORBIDDEN",
        "Only the Twiggy web app can create demo guests. For a test user, call POST /api/eval/token.",
      );
    const input = normalizeProfileInput(req.body, "create");
    if (!input.ok) throw validationError(input.message);
    const { diet, allergens, city, budget } = input.value;
    const db = deps.getDb();
    const user = await createUserWithProfile(db, {
      email: null,
      passwordHash: null,
      name: null,
      guestKind: "demo",
      profile: { diet, allergens, city, budget },
    });
    if (!user) throw new Error("demo guest insert returned no row");
    await seedPastOrders(db, user, deps.now());
    res.status(201).json({ token: signToken(user.id, deps.jwtSecret) });
  });

  return router;
}
