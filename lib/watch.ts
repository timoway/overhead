import { titleCase } from "@/lib/format";
import type { Aircraft } from "@/lib/types";
import { WATCH_FLEET } from "@/lib/watchFleet";

/**
 * The watch list: mosquito control aircraft.
 *
 * Two ways in. The registered owner the feed sends says so ("... MOSQUITO CONTROL DISTRICT"),
 * which also catches districts outside Florida. Or the aircraft is in the Florida fleet list
 * built from the FAA registry, which still works when the feed leaves the owner out.
 */

/** Add an aircraft by hand here: ICAO hex in lower case → the name to show. */
const EXTRA: Readonly<Record<string, string>> = {};

const named = (op: string | undefined): op is string =>
  op !== undefined && (op.includes("MOSQUIT") || op.includes("HYACINTH CONTROL"));

/** Cheap enough to call for every aircraft on every frame. */
export function isWatched(a: Aircraft): boolean {
  return Object.hasOwn(WATCH_FLEET, a.hex) || Object.hasOwn(EXTRA, a.hex) || named(a.op);
}

/** Who flies it, e.g. "Manatee County Mosquito Control"; null when the aircraft is not on the list. */
export function watchOwner(a: Aircraft): string | null {
  if (Object.hasOwn(EXTRA, a.hex)) return EXTRA[a.hex] as string;
  if (Object.hasOwn(WATCH_FLEET, a.hex)) return WATCH_FLEET[a.hex] as string;
  if (!named(a.op)) return null;
  // "LEE COUNTY MOSQUITO CONTROL DISTRICT, 15191 HOMESTEAD RD" → "Lee County Mosquito Control"
  return titleCase(a.op.replace(/,.*$/, "").replace(/\s+DISTRICT\b.*$/, "").trim());
}

/** The part that tells two districts apart: "Manatee County". */
export function watchShort(owner: string): string {
  return owner.replace(/\s+Mosquito.*$/i, "").trim() || owner;
}
