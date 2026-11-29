/**
 * Will a contrail form here, and will it last?
 *
 * Two tests, both from the published literature and both cross-checked against the
 * open-source pycontrails library (Apache-2.0):
 *
 * 1. Formation: the Schmidt-Appleman criterion. Hot, wet exhaust mixing into cold air
 *    passes through liquid saturation only if the air is cold enough for its pressure.
 *    (Schumann 1996; critical humidity form from Ponater et al. 2002.)
 * 2. Persistence: the air must be supersaturated with respect to ice, or the ice
 *    crystals sublimate within a minute or two.
 *
 * Forecast humidity at cruise levels is rough, so the answer is a chance, not a fact.
 */

/** The cruise levels the forecast is read at. 150 hPa is above almost all traffic, so it is left out. */
export const LEVELS = [
  { hPa: 300, fl: 300, floorFt: 28_000, ceilFt: 32_000 },
  { hPa: 250, fl: 340, floorFt: 32_000, ceilFt: 36_300 },
  { hPa: 200, fl: 390, floorFt: 36_300, ceilFt: 41_500 },
] as const;

export type ContrailHour = {
  /** Start of the hour, epoch ms. */
  t: number;
  /** Per level, the fraction of ensemble members that say "persistent". */
  p: number[];
  /** The fraction that say so at any level. This is the hour's chance: one humid layer with traffic in it is enough. */
  any: number;
};

export type ContrailPayload = {
  /** Ensemble members behind each fraction. */
  members: number;
  hours: ContrailHour[];
};

/* Water vapour emission index (kg/kg), specific heat of air (J/kg/K), ratio of molar masses,
   heat of combustion of jet fuel (J/kg), overall propulsion efficiency. pycontrails defaults. */
const EI_H2O = 1.23;
const CP = 1004;
const EPS = 0.622;
const Q_FUEL = 43.13e6;
const ETA = 0.3;

/** Forecast humidity is known to run dry where the air is ice-supersaturated; 97 % is the threshold published for ECMWF data. */
export const RHI_THRESHOLD = 0.97;

/** Saturation vapour pressure over supercooled water, Pa, at T kelvin. Murphy and Koop 2005. */
export function eLiquid(T: number): number {
  return Math.exp(
    54.842763 - 6763.22 / T - 4.21 * Math.log(T) + 0.000367 * T +
      Math.tanh(0.0415 * (T - 218.8)) * (53.878 - 1331.22 / T - 9.44523 * Math.log(T) + 0.014025 * T),
  );
}

/** Saturation vapour pressure over ice, Pa, at T kelvin. Murphy and Koop 2005. */
export function eIce(T: number): number {
  return Math.exp(9.550426 - 5723.265 / T + 3.53068 * Math.log(T) - 0.00728332 * T);
}

/**
 * What ECMWF calls 100 % relative humidity: saturation over water above 0 °C, over ice
 * below -23 °C, a quadratic blend between. At cruise temperatures that is simply ice.
 */
function eEcmwf(T: number): number {
  const a = Math.min(1, Math.max(0, (T - 250.16) / 23)) ** 2;
  const water = 611.21 * Math.exp((17.502 * (T - 273.16)) / (T - 32.19));
  const ice = 611.21 * Math.exp((22.587 * (T - 273.16)) / (T + 0.7));
  return a * water + (1 - a) * ice;
}

/** Slope of the line along which exhaust mixes into the air, Pa/K. Steeper at higher pressure. */
export function mixingSlope(hPa: number): number {
  return (EI_H2O * CP * hPa * 100) / (EPS * Q_FUEL * (1 - ETA));
}

/** The warmest air, in kelvin, in which a contrail can form at this pressure (Schumann 1996). Drier air must be colder still. */
export function formationLimit(hPa: number): number {
  const x = Math.log(mixingSlope(hPa) - 0.053);
  return 273.15 - 46.46 + 9.43 * x + 0.72 * x * x;
}

/** True when a jet at this level would leave a contrail that lasts. */
export function persistentContrail(tempC: number, rhPercent: number, hPa: number): boolean {
  const T = tempC + 273.15;
  const e = (rhPercent / 100) * eEcmwf(T);
  if (e / eIce(T) < RHI_THRESHOLD) return false;

  const G = mixingSlope(hPa);
  const tMax = formationLimit(hPa);
  if (T > tMax) return false;
  // Below that temperature it still needs enough humidity for the mixing line to reach liquid saturation.
  const needed = (G * (T - tMax) + eLiquid(tMax)) / eLiquid(T);
  return e / eLiquid(T) > Math.min(1, Math.max(0, needed));
}

export type Band = "unlikely" | "possible" | "likely";

/** A rain-forecast style reading of an ensemble fraction. */
export function bandOf(p: number): Band {
  return p >= 0.6 ? "likely" : p >= 0.2 ? "possible" : "unlikely";
}

export type Outlook = {
  band: Band;
  /** First and last hour (epoch ms, start of hour) that reach the band. Hours between them may dip below it. */
  from: number;
  to: number;
  /** Indexes into LEVELS that reach the band in those hours. */
  levels: number[];
};

/** Sum up a stretch of hours as one line: how likely at its peak, between which hours, and at which levels. */
export function outlook(hours: ContrailHour[]): Outlook | null {
  const first = hours[0];
  if (!first) return null;
  const band = bandOf(Math.max(...hours.map((h) => h.any)));
  if (band === "unlikely") return { band, from: first.t, to: first.t, levels: [] };
  const floor = band === "likely" ? 0.6 : 0.2;
  const reaching = hours.filter((h) => h.any >= floor);
  const levels = LEVELS.map((_, i) => i).filter((i) => reaching.some((h) => (h.p[i] ?? 0) >= floor));
  return { band, from: (reaching[0] ?? first).t, to: (reaching[reaching.length - 1] ?? first).t, levels };
}
