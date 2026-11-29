/** Where the Sun is, and whether a point in orbit is in the Earth's shadow. No imports: plain geometry. */

export type Vec = { x: number; y: number; z: number };

const EARTH_KM = 6378.137;
const RAD = Math.PI / 180;

/**
 * Direction of the Sun from the Earth's centre at a moment (epoch ms), as a unit vector in the
 * equatorial inertial frame satellite orbits use. The Astronomical Almanac's low-precision
 * formula, good to about 0.01°.
 */
export function sunDirection(at: number): Vec {
  const n = at / 86_400_000 + 2440587.5 - 2451545.0;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (((280.46 + 0.9856474 * n) % 360) + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = (23.439 - 0.0000004 * n) * RAD;
  return { x: Math.cos(lambda), y: Math.cos(tilt) * Math.sin(lambda), z: Math.sin(tilt) * Math.sin(lambda) };
}

/** Is this point (km from the Earth's centre) behind the Earth as seen from the Sun? The shadow is treated as a cylinder. */
export function inShadow(p: Vec, sun: Vec): boolean {
  const along = p.x * sun.x + p.y * sun.y + p.z * sun.z;
  if (along > 0) return false;
  return Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z - along * along) < EARTH_KM;
}
