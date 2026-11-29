import type { Aircraft } from "@/lib/types";
import { isWatched } from "@/lib/watch";

export type Shape = "airliner" | "heavy" | "bizjet" | "light" | "heli" | "dart";
export type Group = "airline" | "private" | "heli" | "military" | "watch" | "ground";

export const GROUPS: { id: Group; label: string }[] = [
  { id: "airline", label: "Airliners" },
  { id: "private", label: "Private" },
  { id: "heli", label: "Helicopters" },
  { id: "military", label: "Military" },
  { id: "watch", label: "Mosquito control" },
  { id: "ground", label: "On ground" },
];

/** Type designators of the helicopters that work this region, for aircraft that broadcast no category. */
const HELICOPTER_TYPES = new Set(["AS50", "B06", "B407", "B429", "B47G", "B505", "EC30", "EC35", "EC45", "H500", "R22", "R44", "R66", "S76", "UH1"]);

export function isHelicopter(a: Aircraft): boolean {
  return a.cat === "A7" || (a.type !== undefined && HELICOPTER_TYPES.has(a.type));
}

/** Which silhouette to draw. Driven by the ADS-B emitter category the aircraft itself broadcasts. */
export function shapeOf(a: Aircraft): Shape {
  if (isHelicopter(a)) return "heli";
  switch (a.cat) {
    case "A5":
      return "heavy";
    case "A3":
    case "A4":
      return "airliner";
    case "A2":
    case "A6":
      return "bizjet";
    case "A1":
      return "light";
    default:
      break;
  }
  // No category: guess from how it is flying.
  if (a.alt !== null && a.alt > 24000) return "airliner";
  if (a.cat?.startsWith("B")) return "dart";
  return a.gs !== undefined && a.gs > 250 ? "bizjet" : "dart";
}

/**
 * Which filter chip an aircraft belongs to. An aircraft on the ground is always "ground",
 * and a watched aircraft is "watch" whatever it is flying.
 */
export function groupOf(a: Aircraft): Group {
  if (a.gnd) return "ground";
  if (isWatched(a)) return "watch";
  if (a.mil) return "military";
  if (isHelicopter(a)) return "heli";
  if (a.cat === "A3" || a.cat === "A4" || a.cat === "A5") return "airline";
  if (!a.cat && a.alt !== null && a.alt > 24000) return "airline";
  return "private";
}

/** What to print next to the icon and at the top of the detail panel. */
export function labelOf(a: Aircraft): string {
  return a.fl || a.reg || a.hex.toUpperCase();
}

/**
 * Only airline-style callsigns (three letters, then a flight number) have a scheduled route.
 * A callsign that is just the tail number does not.
 */
export const AIRLINE_CALLSIGN = /^[A-Z]{3}\d[A-Z0-9]{0,4}$/;

export function routableCallsign(a: Aircraft): string | null {
  const cs = a.fl?.toUpperCase();
  if (!cs || !AIRLINE_CALLSIGN.test(cs)) return null;
  if (a.reg && cs === a.reg.replace(/-/g, "").toUpperCase()) return null;
  return cs;
}
