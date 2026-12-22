import { normalizeProfileInput } from "@twiggy/shared";
import { type RequestHandler, Router } from "express";
import { z } from "zod";
import { type AuthDeps } from "../auth/require-user.js";
import { signToken } from "../auth/jwt.js";
import { type Passwords, passwordProblem } from "../auth/password.js";
import { ApiError, validationError } from "../http/errors.js";
import {
  createUserWithProfile,
  findLoginUser,
  findUserById,
  publicUser,
} from "../users/service.js";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const nameSchema = z.string().trim().min(1).max(100);

const INVALID_CREDENTIALS = new ApiError(
  401,
  "INVALID_CREDENTIALS",
  "Email or password is wrong. Check both and try again, or sign up with POST /api/auth/signup.",
);

function bodyOf(body: unknown): Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

export function authRouter(
  deps: AuthDeps & {
    passwords: Passwords;
    signupLimiter: RequestHandler;
    loginLimiter: RequestHandler;
  },
): Router {
  const router = Router();

  router.post("/signup", deps.signupLimiter, async (req, res) => {
    const body = bodyOf(req.body);
    const problems: string[] = [];
    const email = emailSchema.safeParse(body.email);
    if (!email.success) problems.push("email must be a valid email address.");
    const name = nameSchema.safeParse(body.name);
    if (!name.success) problems.push("name is required (1-100 characters).");
    const pw = passwordProblem(body.password);
    if (pw) problems.push(pw);
    const profile = normalizeProfileInput(body, "create");
    if (!profile.ok) problems.push(profile.message);
    if (problems.length > 0 || !email.success || !name.success || !profile.ok)
      throw validationError(problems.join(" "));

    const user = await createUserWithProfile(deps.getDb(), {
      email: email.data,
      passwordHash: await deps.passwords.hash(body.password as string),
      name: name.data,
      isEvalUser: false,
      profile: profile.value,
    });
    if (!user)
      throw new ApiError(
        409,
        "EMAIL_TAKEN",
        "An account with this email already exists. Log in with POST /api/auth/login instead.",
      );
    res
      .status(201)
      .json({
        token: signToken(user.id, deps.jwtSecret),
        user: publicUser(user),
      });
  });

  router.post("/login", deps.loginLimiter, async (req, res) => {
    const body = bodyOf(req.body);
    const email = emailSchema.safeParse(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const found = email.success
      ? await findLoginUser(deps.getDb(), email.data)
      : null;
    // Always one bcrypt compare, so an unknown email takes as long as a wrong password.
    const match = await deps.passwords.verify(password, found?.passwordHash);
    if (!found || !match || found.isEvalUser) throw INVALID_CREDENTIALS;
    const user = await findUserById(deps.getDb(), found.id);
    if (!user) throw INVALID_CREDENTIALS;
    res.json({
      token: signToken(user.id, deps.jwtSecret),
      user: publicUser(user),
    });
  });

  return router;
}
