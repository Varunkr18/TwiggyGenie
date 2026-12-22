import { normalizeProfileInput } from "@twiggy/shared";
import { Router } from "express";
import {
  type AuthDeps,
  currentUser,
  requireUser,
} from "../auth/require-user.js";
import { ApiError, validationError } from "../http/errors.js";
import { updateProfile } from "../users/service.js";

/** /api/me: only ever the token's own user. */
export function meRouter(deps: AuthDeps): Router {
  const router = Router();
  router.use(requireUser(deps));

  router.get("/profile", (_req, res) => {
    res.json(currentUser(res).profile);
  });

  router.put("/profile", async (req, res) => {
    const patch = normalizeProfileInput(req.body, "update");
    if (!patch.ok) throw validationError(patch.message);
    const profile = await updateProfile(
      deps.getDb(),
      currentUser(res).id,
      patch.value,
    );
    if (!profile)
      throw new ApiError(
        401,
        "UNAUTHORIZED",
        "This account no longer exists. Sign up or get a new token.",
      );
    res.json(profile);
  });

  return router;
}
