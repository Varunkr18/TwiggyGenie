import { normalizeProfileInput } from "@twiggy/shared";
import { Router } from "express";
import {
  type AuthDeps,
  currentUser,
  requireUser,
} from "../auth/require-user.js";
import { ApiError, validationError } from "../http/errors.js";
import type { Commerce } from "../services/index.js";
import { isDemoAccount, updateProfile } from "../users/service.js";

/** /api/me: only ever the token's own user. */
export function meRouter(deps: AuthDeps, commerce: Commerce): Router {
  const router = Router();
  router.use(requireUser(deps));

  // The chat page's one call: the name for the greeting and the profile.
  router.get("/", (_req, res) => {
    const user = currentUser(res);
    res.json({ name: user.name, profile: user.profile });
  });

  // "Your usual" (G2): the most frequent restaurant and dish from 2+ past orders, or null. Only a suggestion.
  router.get("/usual", async (_req, res) => {
    res.json({ usual: await commerce.usual(currentUser(res)) });
  });

  router.get("/profile", (_req, res) => {
    res.json(currentUser(res).profile);
  });

  router.put("/profile", async (req, res) => {
    if (isDemoAccount(currentUser(res)))
      throw ApiError.of(
        "FORBIDDEN",
        "Demo accounts are read-only, so their profile cannot be changed. Sign up for your own account to edit a profile; you can still search, chat and order with this one.",
      );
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
