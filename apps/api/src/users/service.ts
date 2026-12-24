// Users and profiles. Every query on a user's data is filtered by that user's id.
import type { City, Diet, ProfileInput, ProfilePatch } from "@twiggy/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { cities, type GuestKind, profiles, users } from "../db/schema.js";

/** A profile as the API returns it. */
export interface Profile {
  address_text: string;
  lat: number;
  lng: number;
  city: string;
  diet: Diet;
  allergens: string[];
  budget: number;
}

/** The logged-in user (never includes the password hash). */
export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  isEvalUser: boolean;
  profile: Profile;
}

/** The shared demo accounts (demo-*@twiggy.app) are read-only: their profile cannot change. */
export const isDemoAccount = (user: Pick<AuthUser, "email">): boolean =>
  /^demo-[^@]+@twiggy\.app$/i.test(user.email ?? "");

/** The public user object in signup/login responses. */
export function publicUser(user: AuthUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    profile: user.profile,
  };
}

const profileColumns = {
  address_text: profiles.addressText,
  lat: profiles.lat,
  lng: profiles.lng,
  city: profiles.city,
  diet: profiles.diet,
  allergens: profiles.allergens,
  budget: profiles.budget,
};

const defaultAddress = (city: string) => `${city} city centre`;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The average lat/lng of the city's restaurants (filled by the seed). */
export async function cityCentre(
  db: Db | Tx,
  city: City | string,
): Promise<{ lat: number; lng: number }> {
  const [row] = await db
    .select({ lat: cities.centreLat, lng: cities.centreLng })
    .from(cities)
    .where(eq(cities.name, city))
    .limit(1);
  if (!row) throw new Error(`city centre missing for ${city}; run db:seed`);
  return row;
}

/** Loads a user and their profile by id, or null. */
export async function findUserById(
  db: Db,
  userId: string,
): Promise<AuthUser | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      isEvalUser: users.isEvalUser,
      profile: profileColumns,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  return row ?? null;
}

/** The user for a login attempt (with the hash), or null. */
export async function findLoginUser(db: Db, email: string) {
  const [row] = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      isEvalUser: users.isEvalUser,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return row ?? null;
}

export interface NewUser {
  email: string | null;
  passwordHash: string | null;
  name: string | null;
  /** eval (POST /api/eval/token) or demo (POST /api/demo/guest) guest; null for a real account. Sets is_eval_user. */
  guestKind: GuestKind | null;
  profile: ProfileInput;
}

/**
 * Creates a user and their profile in one transaction. Missing lat/lng → the city centre.
 * Returns null if the email is already taken.
 */
export async function createUserWithProfile(
  db: Db,
  input: NewUser,
): Promise<AuthUser | null> {
  const p = input.profile;
  const userId = await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: input.email,
        passwordHash: input.passwordHash,
        name: input.name,
        isEvalUser: input.guestKind !== null,
        guestKind: input.guestKind,
      })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    if (!user) return null;
    const location =
      p.lat !== undefined && p.lng !== undefined
        ? { lat: p.lat, lng: p.lng }
        : await cityCentre(tx, p.city);
    await tx.insert(profiles).values({
      userId: user.id,
      addressText: p.address_text ?? defaultAddress(p.city),
      lat: location.lat,
      lng: location.lng,
      city: p.city,
      diet: p.diet,
      allergens: p.allergens,
      budget: p.budget,
    });
    return user.id;
  });
  return userId ? findUserById(db, userId) : null;
}

/**
 * A partial update: fields not sent keep their stored values.
 * When the city or address changes without lat/lng, the location becomes the (new) city centre.
 * A new city without a new address_text gets "<City> city centre".
 */
export async function updateProfile(
  db: Db,
  userId: string,
  patch: ProfilePatch,
): Promise<Profile | null> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select(profileColumns)
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1)
      .for("update");
    if (!current) return null;

    const city = patch.city ?? current.city;
    const cityChanged = city !== current.city;
    const addressChanged = patch.address_text !== undefined;
    let location = { lat: current.lat, lng: current.lng };
    if (patch.lat !== undefined && patch.lng !== undefined)
      location = { lat: patch.lat, lng: patch.lng };
    else if (cityChanged || addressChanged)
      location = await cityCentre(tx, city);

    const [updated] = await tx
      .update(profiles)
      .set({
        city,
        addressText:
          patch.address_text ??
          (cityChanged ? defaultAddress(city) : current.address_text),
        lat: location.lat,
        lng: location.lng,
        diet: patch.diet ?? current.diet,
        allergens: patch.allergens ?? current.allergens,
        budget: patch.budget ?? current.budget,
      })
      .where(eq(profiles.userId, userId))
      .returning(profileColumns);
    return updated ?? null;
  });
}
