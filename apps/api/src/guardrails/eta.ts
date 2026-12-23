// ETA (docs/PLAN.md section 7).
const EARTH_RADIUS_KM = 6371;
export const ROAD_FACTOR = 1.3;
export const SPEED_KMH = 20;

export interface Point {
  lat: number;
  lng: number;
}

export function haversineKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Road minutes from the restaurant to the user; at least 1. */
export function travelMinutes(from: Point, to: Point): number {
  const km = haversineKm(from, to);
  return Math.max(1, Math.ceil(((km * ROAD_FACTOR) / SPEED_KMH) * 60));
}

/** ETA = prep + travel. For a cart, pass the largest prep_minutes in it. */
export const etaMinutes = (prepMinutes: number, travel: number) =>
  prepMinutes + travel;
