import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db/index.js";
import { sendError } from "../http/errors.js";
import { type AuthUser, findUserById } from "../users/service.js";
import { verifyToken } from "./jwt.js";

export interface AuthDeps {
  getDb: () => Db;
  jwtSecret: string;
}

/**
 * The user for an "Authorization: Bearer <token>" header, or null for a missing, malformed, invalid,
 * expired token or a deleted user. Shared by REST (requireUser) and /mcp (M5).
 */
export async function authenticate(
  authorization: string | undefined,
  deps: AuthDeps,
): Promise<AuthUser | null> {
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(authorization ?? "");
  if (!match?.[1]) return null;
  const claims = verifyToken(match[1], deps.jwtSecret);
  if (!claims) return null;
  return findUserById(deps.getDb(), claims.userId);
}

export const UNAUTHORIZED_MESSAGE =
  "Missing or invalid bearer token. Send 'Authorization: Bearer <token>' with a token from " +
  "POST /api/auth/login or POST /api/eval/token.";

/** Express middleware: sets res.locals.user, or answers 401 UNAUTHORIZED. */
export function requireUser(deps: AuthDeps) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const user = await authenticate(req.headers.authorization, deps);
    if (!user) {
      res.setHeader("WWW-Authenticate", "Bearer");
      sendError(res, 401, "UNAUTHORIZED", UNAUTHORIZED_MESSAGE);
      return;
    }
    res.locals.user = user;
    next();
  };
}

/** The user set by requireUser. */
export function currentUser(res: Response): AuthUser {
  return res.locals.user as AuthUser;
}
