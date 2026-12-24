import { normalizeProfileInput } from "@twiggy/shared";
import express, { Router } from "express";
import { signToken } from "../auth/jwt.js";
import { queryStatsScope } from "../db/query-stats.js";
import type { AuthDeps } from "../auth/require-user.js";
import { validationError } from "../http/errors.js";
import { createUserWithProfile } from "../users/service.js";

/**
 * POST /api/eval/token (docs/PLAN.md section 8, the judges' contract).
 * Lenient input, strict output: 200 with exactly {"token": "..."}. Not rate limited.
 */
export function evalRouter(deps: AuthDeps): Router {
  const router = Router();

  // Parse the body as JSON whatever the Content-Type (curl -d sends form-urlencoded by default).
  router.post(
    "/token",
    express.json({ limit: "100kb", type: () => true }),
    queryStatsScope,
    async (req, res) => {
      const input = normalizeProfileInput(req.body, "create");
      if (!input.ok) throw validationError(input.message);
      // Eval users always live at the city centre: a sent address is ignored.
      const { diet, allergens, city, budget } = input.value;
      const user = await createUserWithProfile(deps.getDb(), {
        email: null,
        passwordHash: null,
        name: null,
        guestKind: "eval",
        profile: { diet, allergens, city, budget },
      });
      if (!user) throw new Error("eval user insert returned no row");
      res.status(200).json({ token: signToken(user.id, deps.jwtSecret) });
    },
  );

  return router;
}
