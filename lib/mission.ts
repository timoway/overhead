/**
 * What is a mosquito control flight most likely doing?
 *
 * The app cannot see what is in the tank. It can see the two things that separate the two
 * kinds of treatment. Larvicide goes onto standing water where the larvae live, by helicopter,
 * in daylight, when the pilot can see the water. Adulticide is sprayed as a fine mist when
 * adult mosquitoes are flying, which is after sunset and before sunrise.
 *
 * No imports, so the rule can be tested on its own.
 */

export type Mission = "larvicide" | "adulticide" | "unclear";

/** `sunDeg` is the Sun's height above the horizon where the aircraft is; negative at night. */
export function missionOf(helicopter: boolean, sunDeg: number): Mission {
  if (sunDeg < 0) return "adulticide";
  // A fixed-wing aircraft in daylight may be on its way somewhere, training, or surveying.
  return helicopter ? "larvicide" : "unclear";
}
