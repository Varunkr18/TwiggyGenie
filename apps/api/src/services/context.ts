import type { Db } from "../db/index.js";

/** What every service needs. `now` is injectable so tests can move time. */
export interface CommerceDeps {
  getDb: () => Db;
  now: () => Date;
  /** > 1 speeds up the order timeline (SIM_SPEED). */
  simSpeed: number;
}
