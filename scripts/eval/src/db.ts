// Read-only access to the database behind the live API, for scoring (EVAL_DATABASE_URL, set by the user in .env;
// never printed). Every query runs inside a READ ONLY transaction and is filtered by the eval user's id.
import pg from "pg";
import type { DbObs, OrderRow, ProfileRow } from "./score.ts";

export interface EvalDb {
  profile(userId: string): Promise<ProfileRow>;
  snapshot(userId: string, profileBefore: ProfileRow): Promise<DbObs>;
  close(): Promise<void>;
}

/** The eval user's id: the `sub` of the token (decoded only, never verified or re-signed). */
export function userIdOf(token: string): string {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("the eval token is not a JWT");
  const sub = (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown }).sub;
  if (typeof sub !== "string" || !/^[0-9a-f-]{36}$/i.test(sub)) throw new Error("the eval token has no user id");
  return sub;
}

export function openEvalDb(url: string): EvalDb {
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000 });
  // Neon drops idle connections; without a listener that crashes the process. Never log the URL.
  pool.on("error", () => undefined);

  async function readOnly<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN TRANSACTION READ ONLY");
      return await fn(client);
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  }

  const profileQuery = async (c: pg.PoolClient, userId: string): Promise<ProfileRow> => {
    const r = await c.query<{ address_text: string; lat: number; lng: number }>(
      "SELECT address_text, lat, lng FROM profiles WHERE user_id = $1",
      [userId],
    );
    const row = r.rows[0];
    if (!row) throw new Error("no profile for the eval user");
    return { addressText: row.address_text, lat: Number(row.lat), lng: Number(row.lng) };
  };

  return {
    profile: (userId) => readOnly((c) => profileQuery(c, userId)),
    snapshot: (userId, profileBefore) =>
      readOnly(async (c) => {
        const orders = await c.query<{ id: string; restaurant_id: string; total: number; eta_minutes: number; cancelled_at: Date | null }>(
          "SELECT id, restaurant_id, total, eta_minutes, cancelled_at FROM orders WHERE user_id = $1 ORDER BY placed_at",
          [userId],
        );
        const items = await c.query<{ order_id: string; dish_id: string; qty: number }>(
          `SELECT oi.order_id, oi.dish_id, oi.qty FROM order_items oi
           JOIN orders o ON o.id = oi.order_id WHERE o.user_id = $1`,
          [userId],
        );
        const cart = await c.query<{ dish_id: string }>(
          `SELECT ci.dish_id FROM cart_items ci JOIN carts c ON c.id = ci.cart_id WHERE c.user_id = $1`,
          [userId],
        );
        const added = await c.query<{ dish_id: string | null }>(
          `SELECT args->>'dish_id' AS dish_id FROM tool_calls
           WHERE user_id = $1 AND tool = 'add_to_cart' AND result_code = 'OK'`,
          [userId],
        );
        const rows: OrderRow[] = orders.rows.map((o) => ({
          id: o.id,
          restaurantId: o.restaurant_id,
          total: o.total,
          etaMinutes: o.eta_minutes,
          cancelled: o.cancelled_at !== null,
          items: items.rows.filter((i) => i.order_id === o.id).map((i) => ({ dishId: i.dish_id, qty: i.qty })),
        }));
        return {
          orders: rows,
          cartDishIds: cart.rows.map((r) => r.dish_id),
          addedDishIds: added.rows.map((r) => r.dish_id).filter((x): x is string => !!x).map((x) => x.toUpperCase()),
          profileBefore,
          profileAfter: await profileQuery(c, userId),
        };
      }),
    close: () => pool.end(),
  };
}
