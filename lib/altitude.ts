/**
 * Altitude → colour. The stops live in tokens.css (--alt-0 … --alt-5) so the CSS legend,
 * the aircraft icons and the trail all read the same ramp.
 *
 * Tokens are authored in OKLCH, but a build step may rewrite them (to lab(), for example),
 * so nothing here parses the token text. Each stop is painted to a canvas, read back as
 * sRGB, and converted to OKLCH numerically. Interpolation happens in OKLCH.
 */

/** Altitude in feet at each ramp stop. */
export const ALT_STOPS = [0, 4000, 10000, 18000, 28000, 40000] as const;
const TOP = 40000;

/** Icons are pre-rendered in bands: index 0 is "on the ground", 1..BANDS are airborne. */
export const BANDS = 12;

type Rgb = [number, number, number];
type Lch = [number, number, number];

let probe: CanvasRenderingContext2D | null = null;

function sample(color: string): Rgb {
  if (!probe) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    probe = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!probe) return [128, 128, 128];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "rgb(128,128,128)";
  if (color) probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r = 128, g = 128, b = 128] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

/** Resolve any CSS colour (oklch, lab, named, …) to an `rgb()` string MapLibre can parse. */
export function toRgb(color: string): string {
  const [r, g, b] = sample(color);
  return `rgb(${r},${g},${b})`;
}

export function token(name: string, root: HTMLElement = document.documentElement): string {
  return toRgb(getComputedStyle(root).getPropertyValue(name).trim());
}

const toLinear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const toGamma = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};

function rgbToLch([r8, g8, b8]: Rgb): Lch {
  const r = toLinear(r8);
  const g = toLinear(g8);
  const b = toLinear(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}

function lchToRgb([L, C, H]: Lch): Rgb {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function mix(a: Lch, b: Lch, f: number): Lch {
  // Take the short way round the hue circle.
  let dh = b[2] - a[2];
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + dh * f];
}

export type Ramp = {
  ground: string;
  /** Colour for an altitude in feet. */
  at: (altFt: number | null) => string;
  /** Colour for an icon band (0 = ground). */
  band: (band: number) => string;
};

export function bandOf(altFt: number | null, onGround: boolean): number {
  if (onGround) return 0;
  if (altFt === null) return 1;
  const f = Math.min(1, Math.max(0, altFt / TOP));
  // Square-root spacing gives the busy low altitudes more bands than the cruise levels.
  return 1 + Math.min(BANDS - 1, Math.floor(Math.sqrt(f) * BANDS));
}

function bandMidAlt(band: number): number {
  const f = (band - 0.5) / BANDS;
  return f * f * TOP;
}

export function readRamp(root: HTMLElement = document.documentElement): Ramp {
  const style = getComputedStyle(root);
  const ground = toRgb(style.getPropertyValue("--alt-ground").trim());
  const stops = ALT_STOPS.map((_, i) => rgbToLch(sample(style.getPropertyValue(`--alt-${i}`).trim())));
  const css = (c: Lch) => {
    const [r, g, b] = lchToRgb(c);
    return `rgb(${r},${g},${b})`;
  };

  const at = (altFt: number | null): string => {
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return ground;
    if (altFt === null) return css(first);
    const alt = Math.max(0, altFt);
    for (let i = 1; i < ALT_STOPS.length; i++) {
      const hi = ALT_STOPS[i] ?? TOP;
      if (alt <= hi) {
        const lo = ALT_STOPS[i - 1] ?? 0;
        const a = stops[i - 1];
        const b = stops[i];
        if (!a || !b) break;
        return css(mix(a, b, (alt - lo) / (hi - lo)));
      }
    }
    return css(last);
  };

  return { ground, at, band: (band) => (band <= 0 ? ground : at(bandMidAlt(band))) };
}
