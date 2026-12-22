import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";

export const DEFAULT_BCRYPT_COST = 10;
export const MIN_PASSWORD_LENGTH = 8;
/** bcrypt silently ignores bytes after the 72nd, so longer passwords are refused. */
export const MAX_PASSWORD_BYTES = 72;

/** Why a password is not acceptable, or null if it is. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string") return "password is required.";
  if (password.length < MIN_PASSWORD_LENGTH)
    return `password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES)
    return `password must be at most ${MAX_PASSWORD_BYTES} bytes.`;
  return null;
}

export interface Passwords {
  hash(password: string): Promise<string>;
  /** Compares against the hash, or against a dummy hash of the same cost when there is none (same timing). */
  verify(password: string, hash: string | null | undefined): Promise<boolean>;
}

export function createPasswords(cost = DEFAULT_BCRYPT_COST): Passwords {
  let dummy: Promise<string> | undefined;
  return {
    hash: (password) => bcrypt.hash(password, cost),
    async verify(password, hash) {
      dummy ??= bcrypt.hash(randomUUID(), cost);
      const match = await bcrypt.compare(password, hash ?? (await dummy));
      return match && Boolean(hash);
    },
  };
}
