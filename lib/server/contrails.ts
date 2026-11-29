import { HOME } from "@/lib/config";
import { LEVELS, persistentContrail, type ContrailPayload } from "@/lib/contrails";
import { USER_AGENT, cached } from "@/lib/server/cached";

/**
 * Temperature and humidity at cruise levels over home, from the 51-member ECMWF ensemble
 * by way of Open-Meteo (free for non-commercial use, no key).
 *
 * The model is named on purpose. Open-Meteo's default blend switches to models that report
 * humidity over liquid water, which reads 30 to 40 points lower at these temperatures and
 * would show no contrail days at all.
 */

const FRESH_MS = 3 * 3600_000;
const KEEP_MS = 24 * 3600_000;
const DAYS = 3;

type Ensemble = { utc_offset_seconds: number; hourly: Record<string, (number | string | null)[]> };

export function contrailForecast(): Promise<ContrailPayload> {
  return cached("contrails", FRESH_MS, KEEP_MS, load);
}

async function load(): Promise<ContrailPayload> {
  const vars = LEVELS.flatMap((l) => [`temperature_${l.hPa}hPa`, `relative_humidity_${l.hPa}hPa`]);
  const url =
    `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${HOME.lat}&longitude=${HOME.lon}` +
    `&hourly=${vars.join(",")}&models=ecmwf_ifs025&forecast_days=${DAYS}&timezone=${encodeURIComponent(HOME.tz)}`;
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  const body = (await res.json()) as Ensemble;
  const times = body.hourly.time ?? [];

  // The control run has no suffix; the perturbed members are _member01 … _member50.
  const first = LEVELS[0];
  const suffixes = Object.keys(body.hourly)
    .filter((k) => k.startsWith(`temperature_${first.hPa}hPa`))
    .map((k) => k.slice(`temperature_${first.hPa}hPa`.length));
  if (suffixes.length < 10 || !times.length) throw new Error("Open-Meteo sent no ensemble members");

  const hours = times.map((local, i) => {
    const yes = LEVELS.map(() => 0);
    let any = 0;
    let seen = 0;
    for (const s of suffixes) {
      const verdicts = LEVELS.map((level) => {
        const t = body.hourly[`temperature_${level.hPa}hPa${s}`]?.[i];
        const rh = body.hourly[`relative_humidity_${level.hPa}hPa${s}`]?.[i];
        return typeof t === "number" && typeof rh === "number" ? persistentContrail(t, rh, level.hPa) : null;
      });
      if (verdicts.includes(null)) continue;
      seen++;
      verdicts.forEach((v, l) => {
        if (v) yes[l] = (yes[l] ?? 0) + 1;
      });
      if (verdicts.includes(true)) any++;
    }
    const share = (n: number) => (seen ? Math.round((n / seen) * 100) / 100 : 0);
    // Times arrive as local wall-clock strings, with one UTC offset for the whole response.
    return { t: Date.parse(`${String(local)}:00Z`) - body.utc_offset_seconds * 1000, p: yes.map(share), any: share(any) };
  });
  return { members: suffixes.length, hours };
}
