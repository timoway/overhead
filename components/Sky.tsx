"use client";

import Link from "next/link";
import { useMemo } from "react";
import { HOME } from "@/lib/config";
import { LEVELS, bandOf, outlook, type Band, type ContrailPayload, type Outlook } from "@/lib/contrails";
import { compassPoint, distanceNm } from "@/lib/geo";
import { useNow } from "@/lib/hooks";
import type { IssPass } from "@/lib/iss";
import { store } from "@/lib/store";
import { useStoreVersion } from "@/lib/useStore";
import type { Iss } from "@/lib/useSky";

const HOUR_MS = 3600_000;
const STRIP_HOURS = 48;
const TRAFFIC_NM = 100;

// Forecast hours and pass times are on home's clock, wherever the viewer is.
const hourText = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric" });
const timeText = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, weekday: "short" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: HOME.tz });

/** Home's zone as a viewer elsewhere needs to see it: "EST". */
const zone = (t: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, timeZoneName: "short" }).formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "";

/** Noon, so that adding a day never lands on the wrong date when the clocks change. */
const dayAfter = (t: number) => dayKey.format(Date.parse(`${dayKey.format(t)}T12:00:00Z`) + 24 * HOUR_MS);

const dayName = (t: number, now: number) =>
  dayKey.format(t) === dayKey.format(now) ? "Today" : dayKey.format(t) === dayAfter(now) ? "Tomorrow" : weekday.format(t);

/** "until midnight", "2 PM to 9 PM", "all day": the hours an outlook covers, as a person would say them. */
function hoursText(o: Outlook, dayHours: { t: number }[], now: number): string {
  const end = o.to + HOUR_MS;
  const endText = hourText.format(end) === "12 AM" ? "midnight" : hourText.format(end);
  const first = dayHours[0]?.t ?? o.from;
  const last = dayHours[dayHours.length - 1]?.t ?? o.to;
  if (o.from <= now) return `until ${endText}`;
  if (o.from === first && o.to === last && dayHours.length >= 23) return "all day";
  return `${hourText.format(o.from)} to ${endText}`;
}

const BAND_WORD: Record<Band, string> = { unlikely: "Unlikely", possible: "Possible", likely: "Likely" };
const flightLevels = (indexes: number[]) => indexes.map((i) => `FL${LEVELS[i]?.fl}`).join(", ");

/**
 * Will contrails last today? One line per day, a 48-hour strip, and how much traffic is
 * at the humid levels right now.
 */
export function ContrailOutlook({ data }: { data: ContrailPayload }) {
  const now = useNow(60_000);
  const version = useStoreVersion();

  const hours = useMemo(() => data.hours.filter((h) => h.t + HOUR_MS > now).slice(0, STRIP_HOURS), [data, now]);
  const days = useMemo(() => {
    const today = dayKey.format(now);
    return [today, dayAfter(now)].map((key) => {
      const dayHours = hours.filter((h) => dayKey.format(h.t) === key);
      return { name: key === today ? "Today" : "Tomorrow", dayHours, outlook: outlook(dayHours) };
    });
  }, [hours, now]);

  // Aircraft near home that are inside a layer the forecast flags for this hour.
  const traffic = useMemo(() => {
    const current = hours[0];
    if (!current) return null;
    const flagged = LEVELS.map((_, i) => i).filter((i) => (current.p[i] ?? 0) >= 0.2);
    if (!flagged.length || bandOf(current.any) === "unlikely") return null;
    let count = 0;
    for (const a of store.all().values()) {
      if (a.gnd || a.alt === null) continue;
      const alt = a.alt;
      if (!flagged.some((i) => alt >= (LEVELS[i]?.floorFt ?? 0) && alt < (LEVELS[i]?.ceilFt ?? 0))) continue;
      if (distanceNm(HOME.lat, HOME.lon, a.lat, a.lon) <= TRAFFIC_NM) count++;
    }
    return { count, levels: flightLevels(flagged) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours, version]);

  if (!hours.length) return null;
  return (
    <section aria-labelledby="contrail-title">
      <h2 className="section-title section-title-split" id="contrail-title">
        Lasting contrails
        <span>{data.members} model runs</span>
      </h2>
      <dl className="outlook">
        {days.map(({ name, dayHours, outlook: o }) =>
          o ? (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <b className={`band band-${o.band}`}>{BAND_WORD[o.band]}</b>
                {o.band !== "unlikely" && (
                  <span className="num">
                    {hoursText(o, dayHours, now)} · {flightLevels(o.levels)}
                  </span>
                )}
              </dd>
            </div>
          ) : null,
        )}
      </dl>
      <ol className="strip" aria-hidden="true">
        {hours.map((h, i) => {
          const midnight = i > 0 && hourText.format(h.t) === "12 AM";
          return <li key={h.t} className={`band-${bandOf(h.any)}${midnight ? " strip-midnight" : ""}`} style={{ blockSize: `${3 + h.any * 19}px` }} />;
        })}
      </ol>
      <ol className="strip-days num" aria-hidden="true">
        <li>Now</li>
        {hours.map((h, i) =>
          // A midnight in the first few hours would print its weekday on top of "Now".
          i >= 6 && hourText.format(h.t) === "12 AM" ? (
            <li key={h.t} style={{ insetInlineStart: `${(i / hours.length) * 100}%` }}>
              {weekday.format(h.t)}
            </li>
          ) : null,
        )}
      </ol>
      <p className="sky-note">
        {traffic ? `${traffic.count} aircraft within ${TRAFFIC_NM} NM are cruising near ${traffic.levels} now. ` : ""}
        Next 48 hours over {HOME.short}, in {HOME.short} time ({zone(now)}). Humidity at cruise height is hard to forecast: read
        this like a chance of rain. <Link href="/contrails">How this is worked out</Link>
      </p>
    </section>
  );
}

const SKY_WORD: Record<IssPass["sky"], string> = { visible: "Visible", daylight: "Daylight", shadow: "In shadow" };

/** The next pass of the space station, and the next one you could actually see. */
export function IssPasses({ iss, shown, onShow }: { iss: Iss; shown: number | null; onShow: (pass: IssPass) => void }) {
  const now = useNow(20_000);
  const next = iss.passes[0];
  const visible = iss.passes.find((p) => p.sky === "visible");
  const rows = [next, visible].filter((p, i, all): p is IssPass => p !== undefined && all.indexOf(p) === i);

  return (
    <section aria-labelledby="iss-title">
      <h2 className="section-title section-title-split" id="iss-title">
        Space station
        <span>
          over {HOME.short} · {zone(now)}
        </span>
      </h2>
      {rows.length === 0 ? (
        <p className="empty">No pass higher than 10° in the next five days.</p>
      ) : (
        <ol className="near-list">
          {rows.map((p) => (
            <li key={p.start}>
              <button
                type="button"
                className={`near-row pass-row${p.start === shown ? " is-selected" : ""}`}
                aria-pressed={p.start === shown}
                onClick={() => onShow(p)}
              >
                <span className="near-id near-id-stack">
                  <b>{p.start <= now && now <= p.end ? "Overhead now" : `${dayName(p.start, now)} ${timeText.format(p.start)}`}</b>
                  <span>
                    {compassPoint(p.from)} to {compassPoint(p.to)}, up to {Math.round(p.maxElevation)}°
                  </span>
                </span>
                <span className={`pass-sky pass-sky-${p.sky}`}>{SKY_WORD[p.sky]}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
