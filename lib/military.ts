import type { Aircraft } from "@/lib/types";

/**
 * Military aircraft around Cuba: what kind each one is, and which stretch of water it is over.
 * No imports that run, so the unit tests can load this file on its own.
 */

export type Role = "Tanker" | "Patrol" | "Transport" | "Fighter" | "Bomber" | "Helicopter" | "Trainer";

/** ICAO type designators, as the feed's aircraft database gives them. */
const ROLES: Record<Role, readonly string[]> = {
  // The feed lists a KC-46 or KC-767 under the airliner it was built from, B762. This table is only
  // asked about aircraft the feed marks as military, and a military 767 is a tanker.
  Tanker: ["K35R", "K35E", "K35A", "KC10", "DC10", "K46", "KC46", "B762", "KC39", "A332"],
  // Surveillance, maritime patrol, airborne command and the high-flying drones.
  Patrol: ["R135", "P8", "P3", "E3TF", "E3CF", "E6", "E2", "E8", "E11", "U2", "Q4", "Q9", "MQ9", "C135", "DH8B", "DH8C", "C144", "CN35"],
  Transport: ["C17", "C5M", "C5", "C130", "C30J", "C2", "C27J", "C295", "C40", "B752", "B737", "C12", "BE20", "C560", "GLF5", "GLF4", "C37", "C32"],
  Fighter: ["F16", "F15", "F18", "F18H", "F18S", "F22", "F35", "A10", "EA18"],
  Bomber: ["B52", "B1", "B2"],
  Helicopter: ["H60", "H47", "H53", "H64", "H65", "AS65", "V22", "UH1", "H1"],
  Trainer: ["T38", "TEX2", "T6", "T45", "T1", "BE40"],
};

const ROLE_OF = new Map<string, Role>();
for (const [role, types] of Object.entries(ROLES) as [Role, readonly string[]][]) {
  for (const t of types) if (!ROLE_OF.has(t)) ROLE_OF.set(t, role);
}

/** What a military aircraft is for, from its type alone; undefined when the type does not say. */
export function roleOf(a: Pick<Aircraft, "type">): Role | undefined {
  return a.type ? ROLE_OF.get(a.type.toUpperCase()) : undefined;
}

/** Tankers and patrol aircraft first: they are what an operation looks like from outside. */
const RANK: Record<Role, number> = { Tanker: 0, Patrol: 1, Bomber: 2, Fighter: 3, Transport: 4, Helicopter: 5, Trainer: 6 };
export const roleRank = (r: Role | undefined) => (r ? RANK[r] : 7);

/** The island's long axis, west to east, as [lat, lon]: Cabo San Antonio to Punta de Maisí. */
const SPINE: readonly [number, number][] = [
  [21.87, -84.95],
  [22.42, -83.7],
  [23.05, -82.35],
  [22.41, -79.97],
  [21.38, -77.92],
  [20.89, -76.26],
  [20.14, -75.21],
  [20.21, -74.14],
];
const WEST_END = -84.95;
const EAST_END = -74.14;
/** Minutes of longitude are shorter than minutes of latitude by this much at Cuba's latitude. */
const SHRINK = Math.cos((21.5 * Math.PI) / 180);

/**
 * Distance to the island's axis in nautical miles, and which side of it. The island is 20 to
 * 60 NM from axis to shore, so this sorts aircraft by how close they are; it is not a
 * distance to the coast and is never printed as one.
 */
export function fromCuba(lat: number, lon: number): { nm: number; north: boolean } {
  const px = lon * 60 * SHRINK;
  const py = lat * 60;
  let best = Number.POSITIVE_INFINITY;
  let north = true;
  for (let i = 0; i + 1 < SPINE.length; i++) {
    const [aLat, aLon] = SPINE[i] as [number, number];
    const [bLat, bLon] = SPINE[i + 1] as [number, number];
    const ax = aLon * 60 * SHRINK;
    const ay = aLat * 60;
    const dx = bLon * 60 * SHRINK - ax;
    const dy = bLat * 60 - ay;
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) {
      best = d;
      // Left of a line drawn west to east is north.
      north = dx * (py - ay) - dy * (px - ax) >= 0;
    }
  }
  return { nm: best, north };
}

/**
 * A name for where an aircraft is, good to the nearest sea. Close to the island it says
 * "Cuba" and no more: the axis cannot tell the coast from the land behind it.
 */
export function zoneOf(lat: number, lon: number): string {
  const { nm, north } = fromCuba(lat, lon);
  if (nm < 25) return "Cuba";
  if (lon < WEST_END) return lat > 23.5 ? "Gulf of Mexico" : "Yucatán Channel";
  // The passage begins a little west of the cape, off the island's south-east corner.
  if (lon > EAST_END - 0.5 && nm < 90 && lat < 21) return "Windward Passage";
  if (lon > EAST_END) return lat > 21 ? "Bahamas" : "Caribbean";
  if (!north) return "South of Cuba";
  if (lat >= 25.2) return lon <= -83 ? "Gulf of Mexico" : lon < -79.9 ? "Florida" : "Bahamas";
  if (lon <= -84) return "Gulf of Mexico";
  if (lon <= -80) return "Florida Straits";
  return "Bahamas";
}
