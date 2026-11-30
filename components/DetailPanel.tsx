"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ALT_STOPS, type Ramp } from "@/lib/altitude";
import { MISSIONS, agencyOf } from "@/lib/agencies";
import { isHelicopter, labelOf, shapeOf } from "@/lib/classify";
import { CREDITS, HOME } from "@/lib/config";
import {
  fmtAge,
  fmtAlt,
  fmtDistance,
  fmtDuration,
  fmtEmergency,
  fmtHeading,
  fmtInt,
  fmtSource,
  fmtSpeed,
  fmtVertical,
  titleCase,
} from "@/lib/format";
import { bearing, compassPoint, distanceNm } from "@/lib/geo";
import { useNow } from "@/lib/hooks";
import { missionOf } from "@/lib/mission";
import { store } from "@/lib/store";
import { GAP_S } from "@/lib/trail";
import { sunElevation } from "@/lib/sun";
import { useStoreVersion } from "@/lib/useStore";
import type { End, Ends } from "@/lib/endpoints";
import { watchOwner } from "@/lib/watch";
import { CloseGlyph, PlaneGlyph } from "./Glyphs";

/** Where the schedule lookup stands. "none": this callsign is not a flight number, so nothing was asked. */
export type Lookup = "none" | "loading" | "error" | "done";
/**
 * Why an aircraft followed outside the Southeast has no fresh position, when the reason is ours:
 * "lost" not heard for half an hour, "refused" the link carries no valid leave to follow it,
 * "busy" the server is following as many aircraft as it allows.
 */
export type FarNote = "lost" | "refused" | "busy" | null;
const GONE: Record<"lost" | "refused" | "none", string> = {
  none: "Not in range right now. It may have landed or flown out of receiver coverage. Its track stays on the map.",
  lost: "Not heard for 30 minutes, so the app stopped asking. It may have landed or flown out of receiver coverage. Its track stays on the map.",
  refused: "This link cannot follow the aircraft outside the Southeast. Select it again while it is over the Southeast.",
};

type Props = {
  hex: string;
  ramp: Ramp | null;
  ends: Ends | null;
  lookup: Lookup;
  follow: boolean;
  farNote: FarNote;
  onFollow: (on: boolean) => void;
  onFitRoute: () => void;
  onClose: () => void;
};

export function DetailPanel({ hex, ramp, ends, lookup, follow, farNote, onFollow, onFitRoute, onClose }: Props) {
  const version = useStoreVersion();
  const now = useNow(1000);
  const a = store.get(hex);
  const panel = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");

  useEffect(() => {
    if (copied === "no") return;
    const id = setTimeout(() => setCopied("no"), 1800);
    return () => clearTimeout(id);
  }, [copied]);

  // Move focus into the panel when it opens with focus nowhere useful (a map click, a search pick,
  // a list row that just unmounted). A row that is still focused keeps it, so the list stays browsable.
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active.classList.contains("maplibregl-canvas")) {
      panel.current?.focus({ preventScroll: true });
    }
  }, []);

  // On a phone the panel is a sheet of no fixed height; the map credit rides just above it.
  const inRange = Boolean(a);
  useEffect(() => {
    const el = panel.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const watch = new ResizeObserver(() => root.style.setProperty("--sheet-h", `${el.offsetHeight}px`));
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--sheet-h");
    };
  }, [inRange]);

  const copyLink = async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      else {
        // Plain-http origins (a phone on the LAN) have no clipboard API.
        const field = document.createElement("textarea");
        field.value = url;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.append(field);
        field.select();
        const ok = document.execCommand("copy");
        field.remove();
        if (!ok) throw new Error("copy refused");
      }
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };

  const profile = useMemo(() => {
    const pts = store.trail(hex).filter((p) => p[3] >= -1);
    if (pts.length < 4) return null;
    const t0 = pts[0]?.[0] ?? 0;
    const t1 = pts[pts.length - 1]?.[0] ?? 0;
    if (t1 - t0 < 180) return null;
    const top = Math.max(2000, ...pts.map((p) => p[3]));
    // As on the map: a stretch nobody recorded is a dotted join, not a line.
    let d = "";
    let gaps = "";
    let before = "";
    pts.forEach((p, i) => {
      const at = `${(((p[0] - t0) / (t1 - t0)) * 100).toFixed(2)} ${(30 - (Math.max(0, p[3]) / top) * 28).toFixed(2)}`;
      const hole = i > 0 && p[0] - (pts[i - 1]?.[0] ?? 0) > GAP_S;
      if (hole) gaps += `M${before}L${at}`;
      d += `${i && !hole ? "L" : "M"}${at}`;
      before = at;
    });
    return { d, gaps, top, minutes: (t1 - t0) / 60 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hex, version]);

  if (!a) {
    return (
      <aside ref={panel} tabIndex={-1} className="detail" aria-label="Selected aircraft, not in range">
        <header className="detail-head">
          <div>
            <h2 className="callsign">{hex.toUpperCase()}</h2>
            <p className="detail-sub">{GONE[farNote === "lost" || farNote === "refused" ? farNote : "none"]}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseGlyph />
          </button>
        </header>
      </aside>
    );
  }

  const [lon, lat] = store.position(a);
  const homeNm = distanceNm(HOME.lat, HOME.lon, lat, lon);
  const homeBrg = bearing(HOME.lat, HOME.lon, lat, lon);
  const color = ramp ? (a.gnd ? ramp.ground : ramp.at(a.alt)) : "currentColor";
  const airline = ends?.schedule?.airline;
  // The feed sometimes leaves the owner out; the watch list still knows who flies it.
  const owner = watchOwner(a);
  const sub = [airline ?? (a.op ? titleCase(a.op) : (owner ?? undefined)), a.type, a.reg].filter(Boolean).join(" · ");
  const climbingTo = !a.gnd && a.sel !== undefined && a.alt !== null && Math.abs(a.sel - a.alt) > 400 ? a.sel : null;

  return (
    <aside ref={panel} tabIndex={-1} className="detail" aria-label={`Selected aircraft ${labelOf(a)}`}>
      <header className="detail-head">
        <div>
          <h2 className="callsign">
            <PlaneGlyph shape={shapeOf(a)} color={color} size={26} />
            {labelOf(a)}
          </h2>
          <p className="detail-sub">{sub || "No registry details broadcast"}</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <CloseGlyph />
        </button>
      </header>

      {a.emg && (
        <p className="alert" role="alert">
          {fmtEmergency(a.emg)} declared{a.sqk ? ` · squawk ${a.sqk}` : ""}
        </p>
      )}

      {owner && <Spray owner={owner} helicopter={isHelicopter(a)} sunDeg={sunElevation(now, a.lat, a.lon)} />}

      <Route ends={ends} lookup={lookup} gs={a.gnd ? undefined : a.gs} />

      <dl className="readouts">
        <div>
          <dt>Altitude</dt>
          <dd className="num">
            {fmtAlt(a.alt, a.gnd)}
            {climbingTo !== null && <span className="readout-aside"> → {fmtInt(climbingTo)}</span>}
          </dd>
        </div>
        <div>
          <dt>Ground speed</dt>
          <dd className="num">{fmtSpeed(a.gs)}</dd>
        </div>
        <div>
          <dt>Vertical</dt>
          <dd className="num">{fmtVertical(a.vr, a.gnd)}</dd>
        </div>
        <div>
          <dt>Track</dt>
          <dd className="num">{fmtHeading(a.trk)}</dd>
        </div>
        <div>
          <dt>Squawk</dt>
          <dd className="num">{a.sqk ?? "—"}</dd>
        </div>
        <div>
          <dt>From {HOME.short}</dt>
          <dd className="num">
            {fmtDistance(homeNm)} {compassPoint(homeBrg)}
          </dd>
        </div>
      </dl>

      {profile && (
        <figure className="profile">
          <svg viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label="Altitude over the tracked part of the flight">
            {/* The line takes the altitude ramp top to bottom, so the chart and the track on the map agree. */}
            <defs>
              <linearGradient id="profile-ramp" gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="2">
                {profileStops(profile.top, ramp).map(([offset, color]) => (
                  <stop key={offset} offset={offset} stopColor={color} />
                ))}
              </linearGradient>
            </defs>
            <path d="M0 30.5H100" className="profile-base" />
            <path d={profile.d} className="profile-line" stroke="url(#profile-ramp)" />
            {profile.gaps && <path d={profile.gaps} className="profile-line profile-gap" />}
          </svg>
          <figcaption className="num">
            Altitude, last {fmtDuration(profile.minutes)} · peak {fmtInt(profile.top)} ft
            {store.hasEarlier(hex) && (
              <>
                {" · "}earlier track from{" "}
                <a href={CREDITS.history.href} target="_blank" rel="noopener noreferrer">
                  {CREDITS.history.label}
                </a>
              </>
            )}
          </figcaption>
        </figure>
      )}

      <dl className="facts">
        {a.desc && (
          <div>
            <dt>Aircraft</dt>
            <dd>
              {titleCase(a.desc)}
              {a.yr ? `, built ${a.yr}` : ""}
            </dd>
          </div>
        )}
        {a.op && (
          <div>
            <dt>Registered to</dt>
            <dd>{titleCase(a.op)}</dd>
          </div>
        )}
        <div>
          <dt>Identity</dt>
          <dd className="num">
            {[a.reg, a.hex.toUpperCase()].filter(Boolean).join(" · ")}
            {a.mil ? " · military" : ""}
          </dd>
        </div>
        <div>
          <dt>Signal</dt>
          <dd>
            {fmtSource(a.src)}, position {fmtAge(store.age(a))}
            {farNote === "busy" && ". The server is following as many aircraft as it allows; this one waits."}
            {farNote === "lost" && ". Not heard for 30 minutes; the app stopped asking."}
          </dd>
        </div>
      </dl>

      <div className="actions">
        <button type="button" className="btn" aria-pressed={follow} onClick={() => onFollow(!follow)}>
          Follow
        </button>
        <button type="button" className="btn" onClick={onFitRoute}>
          {ends?.from && ends.to ? "Whole route" : "Whole track"}
        </button>
        <button type="button" className="btn" onClick={copyLink}>
          {copied === "yes" ? "Link copied" : copied === "failed" ? "Copy from address bar" : "Copy link"}
        </button>
      </div>
    </aside>
  );
}

/** Gradient stops for a chart whose top edge is `top` feet. */
function profileStops(top: number, ramp: Ramp | null): [number, string][] {
  if (!ramp) return [[0, "currentColor"]];
  const inside = ALT_STOPS.filter((ft) => ft > 0 && ft < top).map((ft): [number, string] => [ft / top, ramp.at(ft)]);
  return [[0, ramp.at(0)], ...inside, [1, ramp.at(top)]];
}


/**
 * For a mosquito control aircraft: what the flight is probably for, what the agency says it
 * applies on such a flight, and where the agency posts the real answer.
 */
function Spray({ owner, helicopter, sunDeg }: { owner: string; helicopter: boolean; sunDeg: number }) {
  const mission = missionOf(helicopter, sunDeg);
  const agency = agencyOf(owner);
  const products = mission === "unclear" ? undefined : agency?.[mission];
  return (
    <section className="spray" aria-labelledby="spray-title">
      <h3 className="section-title" id="spray-title">
        <i className="pip" aria-hidden="true" />
        Likely mission
      </h3>
      <p>
        <b>{MISSIONS[mission].line}.</b> {MISSIONS[mission].why}
      </p>
      {products && <p>{products}</p>}
      {agency?.notice && (
        <p>
          <a href={agency.notice.href} target="_blank" rel="noopener noreferrer">
            {agency.notice.label}
          </a>
        </p>
      )}
      <p className="sky-note">The app cannot see what is on board. This is read from the time of day and the kind of aircraft.</p>
    </section>
  );
}

const clock = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric", minute: "2-digit" });
const SOURCES = { adsbdb: "https://www.adsbdb.com/", "adsb.lol": "https://www.adsb.lol/" } as const;

/** One word above each airport code says how the app knows it. That word is the whole key. */
function how(end: End | null, side: "from" | "to") {
  const lead = side === "from" ? "From" : "To";
  if (!end) return lead;
  switch (end.kind) {
    case "scheduled":
      return `${lead} · scheduled`;
    case "seen":
      return (
        <>
          From · seen <span className="num">{clock.format(end.at * 1000)}</span>
        </>
      );
    case "here":
      return "On the ground";
    case "estimated":
      return "To · estimated";
    case "approach":
      return "To · on approach";
    case "landed":
      return (
        <>
          Landed <span className="num">{clock.format(end.at * 1000)}</span>
        </>
      );
  }
}

const townOf = (end: End) => end.place.city ?? end.place.name;

/**
 * Where the flight came from and where it is going. A fact is drawn solid; a guess is muted
 * and dotted, and is the only thing that carries a caveat.
 */
function Route({ ends, lookup, gs }: { ends: Ends | null; lookup: Lookup; gs: number | undefined }) {
  const from = ends?.from ?? null;
  const to = ends?.to ?? null;
  const flown = ends?.flownNm ?? null;
  const left = ends?.leftNm ?? null;
  const minutes = left !== null && gs !== undefined && gs > 80 ? (left / gs) * 60 : null;

  let note: string;
  if (to?.kind === "landed" || from?.kind === "here") note = `On the ground at ${townOf((to ?? from) as End)}.`;
  else if (ends?.done !== null && ends?.done !== undefined && flown !== null && left !== null)
    note = `${fmtDistance(flown)} flown · ${fmtDistance(left)} to go${minutes !== null ? ` · about ${fmtDuration(minutes)} at this speed` : ""}`;
  else if (to?.kind === "estimated" && left !== null)
    note = `${flown !== null ? `${fmtDistance(flown)} flown · descending` : "Descending"} toward ${townOf(to)}, ${fmtDistance(left)} away. This can change.`;
  else if (to?.kind === "approach" && left !== null)
    note = `On approach to ${townOf(to)} · ${fmtDistance(left)} to go${minutes !== null ? ` · about ${fmtDuration(minutes)}` : ""}`;
  else if (from?.kind === "seen" && flown !== null)
    note = `Took off ${fmtDuration(Math.max(0, (Date.now() / 1000 - from.at) / 60))} ago · ${fmtDistance(flown)} flown`;
  else if (lookup === "loading") note = "Looking up the route…";
  else if (lookup === "error") note = "The route lookup did not answer. Positions are unaffected.";
  else if (ends?.rejected)
    note = `The schedule lists ${ends.rejected.origin.iata ?? ends.rejected.origin.icao} to ${ends.rejected.destination.iata ?? ends.rejected.destination.icao} for this flight number. This aircraft is not on that path, so it is not shown.`;
  else if (lookup === "none") note = "Private and unscheduled flights do not publish a route.";
  else note = "No route on file, and the app was not watching at take-off.";

  const end = (e: End | null, side: "from" | "to") => (
    <div className={side === "to" ? "route-end-to" : undefined}>
      <span className="route-how">{how(e, side)}</span>
      <b className={`route-code${e?.kind === "estimated" ? " is-estimate" : ""}${e ? "" : " is-empty"}`}>{e ? e.place.code : "—"}</b>
      <span>{e ? townOf(e) : side === "from" ? "Not seen taking off" : "Not known yet"}</span>
    </div>
  );

  return (
    <section className="route" aria-label="Route">
      <div className="route-ends">
        {end(from, "from")}
        {end(to, "to")}
      </div>
      {ends?.done !== null && ends?.done !== undefined && (
        <div className="route-bar" role="progressbar" aria-label="Distance flown" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ends.done * 100)}>
          <span className="route-flown" style={{ transform: `scaleX(${ends.done})` }} />
          <span className="route-plane" style={{ left: `${ends.done * 100}%` }} />
        </div>
      )}
      <p className="route-note num">{note}</p>
      {ends?.contradicts && from?.kind === "seen" && (
        <p className="route-note route-aside">
          The schedule lists {ends.contradicts} as the origin. The app saw it leave {from.place.code}.
        </p>
      )}
      {ends?.schedule && (
        <p className="route-note route-aside">
          Schedule from{" "}
          <a href={SOURCES[ends.schedule.source]} target="_blank" rel="noopener noreferrer">
            {ends.schedule.source}
          </a>
        </p>
      )}
    </section>
  );
}
