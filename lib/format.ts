import { compassPoint } from "@/lib/geo";

const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const fmtInt = (n: number) => int.format(Math.round(n));

export function fmtAlt(alt: number | null, onGround: boolean): string {
  if (onGround) return "Ground";
  if (alt === null) return "—";
  return `${fmtInt(alt)} ft`;
}

/** Compact altitude for list rows: flight levels above the transition altitude. */
export function fmtAltShort(alt: number | null, onGround: boolean): string {
  if (onGround) return "GND";
  if (alt === null) return "—";
  if (alt >= 18000) return `FL${String(Math.round(alt / 100)).padStart(3, "0")}`;
  return fmtInt(Math.round(alt / 100) * 100);
}

export function fmtSpeed(gs: number | undefined): string {
  return gs === undefined ? "—" : `${fmtInt(gs)} kt`;
}

export function fmtVertical(vr: number | undefined, onGround: boolean): string {
  if (onGround) return "—";
  if (vr === undefined) return "—";
  if (Math.abs(vr) < 150) return "Level";
  return `${vr > 0 ? "↑" : "↓"} ${fmtInt(Math.abs(vr))} fpm`;
}

export function trendOf(vr: number | undefined): "up" | "down" | "level" {
  if (vr === undefined || Math.abs(vr) < 150) return "level";
  return vr > 0 ? "up" : "down";
}

export function fmtHeading(deg: number | undefined): string {
  if (deg === undefined) return "—";
  const d = Math.round(deg) % 360;
  return `${String(d).padStart(3, "0")}° ${compassPoint(d)}`;
}

export function fmtDistance(nm: number): string {
  return nm < 10 ? `${nm.toFixed(1)} NM` : `${fmtInt(nm)} NM`;
}

export function fmtDuration(minutes: number): string {
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes - h * 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function fmtAge(seconds: number): string {
  if (seconds < 2) return "just now";
  if (seconds < 90) return `${Math.round(seconds)} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

const SOURCES: Record<string, string> = {
  adsb: "ADS-B",
  mlat: "Multilateration",
  tisb: "TIS-B relay",
  adsr: "ADS-R relay",
  other: "Mode S",
};
export const fmtSource = (src: string) => SOURCES[src] ?? "Mode S";

const EMERGENCIES: Record<string, string> = {
  general: "General emergency",
  lifeguard: "Medical flight",
  minfuel: "Minimum fuel",
  nordo: "Radio failure",
  unlawful: "Unlawful interference",
  downed: "Downed aircraft",
  reserved: "Emergency",
};
export const fmtEmergency = (code: string) => EMERGENCIES[code] ?? "Emergency";

const KEEP_UPPER = /^(LLC|USA|US|II|III|IV|LP|LLP|PLC|NA)\.?$/;
const SMALL_WORDS = /^(of|and|the|for|de|la)$/;

/**
 * "BOEING 737-800" → "Boeing 737-800". Registry data arrives in capitals, and some of it
 * half in capitals ("BEECH 90 King Air"), so a string that is already mixed keeps its short
 * all-capital words: they are more likely a code (ATR, CRJ) than a shouted name.
 */
export function titleCase(s: string): string {
  const mixed = s !== s.toUpperCase();
  return s
    .split(" ")
    .map((word, i) => {
      // Model numbers and a few company suffixes stay as they are.
      if (/\d/.test(word) || KEEP_UPPER.test(word)) return word;
      if (mixed && (word !== word.toUpperCase() || word.length < 4)) return word;
      const lower = word.toLowerCase();
      if (i > 0 && SMALL_WORDS.test(lower)) return lower;
      return lower.replace(/(^|[-/'(])([a-z])/g, (_, pre: string, ch: string) => pre + ch.toUpperCase());
    })
    .join(" ");
}
