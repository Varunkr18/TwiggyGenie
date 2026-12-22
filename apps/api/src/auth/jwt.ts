// jsonwebtoken is CommonJS: only the default import works when Node runs our ESM bundle.
import jwt from "jsonwebtoken";
import { z } from "zod";

const ALGORITHM = "HS256";
export const TOKEN_TTL = "7d";

/** A signed HS256 token whose sub is the user id. Valid for 7 days. */
export function signToken(userId: string, secret: string): string {
  return jwt.sign({}, secret, {
    algorithm: ALGORITHM,
    subject: userId,
    expiresIn: TOKEN_TTL,
  });
}

const subSchema = z.uuid();

/**
 * The user id in a valid token, or null. Only HS256 is accepted (alg none, HS512 and others are refused).
 * Every failure (bad signature, expired, malformed, non-uuid sub) returns null, never throws.
 */
export function verifyToken(
  token: string,
  secret: string,
): { userId: string } | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
    if (typeof payload !== "object" || payload === null) return null;
    // The sub goes into a uuid column: anything else would be a database error.
    const sub = subSchema.safeParse(payload.sub);
    return sub.success ? { userId: sub.data } : null;
  } catch {
    return null;
  }
}
