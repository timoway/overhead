/**
 * When does a sighting of a watched aircraft deserve an alert?
 *
 * The rule is "one alert per flight", on a signal that is anything but continuous: a helicopter
 * working at 200 feet drops out of receiver coverage for minutes at a time. So a flight is
 * defined by silence. An aircraft is on a new flight when it has not been seen airborne in the
 * area for QUIET_MS, or when it has since been on the ground for LANDED_MS.
 *
 * No imports and no clock of its own, so the rule can be tested on its own.
 */

export const QUIET_MS = 20 * 60_000;
const LANDED_MS = 2 * 60_000;
const GROUND_MEMORY_MS = 10 * 60_000;

const NEVER = Number.NEGATIVE_INFINITY;

/** What is remembered about one aircraft. Times are ms on whatever clock the caller uses. */
export type Memory = {
  /** Last seen airborne inside the area. */
  air: number;
  /** Last seen on the ground, and when the current unbroken stay on the ground began. */
  ground: number;
  groundSince: number | null;
};

export const blank = (): Memory => ({ air: NEVER, ground: NEVER, groundSince: null });

export type Sighting = { onGround: boolean; inArea: boolean; altFt: number | null; climbFpm: number };

/**
 * Update `m` with one sighting. Returns the alert it calls for, if any:
 * "takeoff" when we saw it on the ground first or caught a first sight low and climbing,
 * "airborne" when it is simply in the air here and we cannot say where it came from.
 */
export function sight(m: Memory, s: Sighting, now: number): "takeoff" | "airborne" | null {
  if (s.onGround) {
    m.groundSince ??= now;
    m.ground = now;
    // Down for a while: the flight is over, and the next departure is a new one.
    if (now - m.groundSince >= LANDED_MS) m.air = NEVER;
    return null;
  }
  m.groundSince = null;
  if (!s.inArea) return null;
  const newFlight = now - m.air > QUIET_MS;
  const fromGround = now - m.ground < GROUND_MEMORY_MS;
  const firstSightLowAndClimbing = m.air === NEVER && s.altFt !== null && s.altFt < 600 && s.climbFpm > 100;
  m.air = now;
  if (!newFlight) return null;
  return fromGround || firstSightLowAndClimbing ? "takeoff" : "airborne";
}
