/** Case generator for filters.ts (also used by sanity.ts). */
import { restaurants } from "../lib/data.ts";
import type { SArgs } from "./common.ts";
export const every = Number(process.argv.includes("--every") ? process.argv[process.argv.indexOf("--every") + 1] : 1);
type FKey = keyof SArgs;
function valuesFor(city: string): Record<FKey, (string | number | boolean)[]> {
  const rs = restaurants.filter((r) => r.city === city);
  const cuisines = [...new Set(rs.map((r) => r.cuisine))];
  const nm = (i: number) => rs[i]!.name;
  const queries = [
    "biryani", "paneer", "dosa", "chicken biryani", "gulab jamun", "salad", "combo", "spicy", "mild", "not spicy",
    "spicy paneer", "fish curry", "prawn", "biryanis", "Dosas", "PANEER TIKKA", "tikka paneer",
    nm(2), nm(9).split(" ")[0]!, nm(5).toLowerCase(), nm(13).split(" ").slice(0, 2).join(" "), nm(16).split(" ").pop()!,
    "cafe", "xyzzy",
  ];
  return {
    query: queries, cuisine: cuisines, veg_only: [true, false], max_price: [150, 250, 400],
    min_rating: [3.8, 4.2, 4.6], max_eta_minutes: [20, 30, 45, 60], min_spice: [1, 3, 5], max_spice: [0, 1, 3],
    limit: [1, 3, 5, 25],
  };
}

export function buildCases(city: string): SArgs[] {
  const vals = valuesFor(city);
  const keys = Object.keys(vals) as FKey[];
  const cases: SArgs[] = [{}];
  for (const k of keys) for (const v of vals[k]) cases.push({ [k]: v } as SArgs);
  let rot = 0;
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++)
      for (let n = 0; n < 3; n++) {
        const a = keys[i]!, b = keys[j]!;
        cases.push({ [a]: vals[a][(rot + n) % vals[a].length], [b]: vals[b][(rot * 2 + n * 3) % vals[b].length] } as SArgs);
        rot++;
      }
  // deterministic triples
  for (let t = 0; t < 24; t++) {
    const a = keys[t % keys.length]!, b = keys[(t * 3 + 1) % keys.length]!, c = keys[(t * 5 + 2) % keys.length]!;
    if (a === b || b === c || a === c) continue;
    cases.push({ [a]: vals[a][t % vals[a].length], [b]: vals[b][(t * 2) % vals[b].length], [c]: vals[c][(t * 3) % vals[c].length] } as SArgs);
  }
  return cases.filter((_, i) => i % every === 0);
}

