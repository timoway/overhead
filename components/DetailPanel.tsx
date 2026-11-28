"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Ramp } from "@/lib/altitude";
import { labelOf, shapeOf } from "@/lib/classify";
import { HOME } from "@/lib/config";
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
import { store } from "@/lib/store";
import { useStoreVersion } from "@/lib/useStore";
import type { FlightRoute } from "@/lib/types";
import { CloseGlyph, PlaneGlyph } from "./Glyphs";

export type RouteState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ok"; route: FlightRoute }
  | { status: "mismatch"; route: FlightRoute }
  | { status: "unknown" }
  | { status: "error" };

type Props = {
  hex: string;
  ramp: Ramp | null;
  route: RouteState;
  follow: boolean;
  onFollow: (on: boolean) => void;
  onFitRoute: () => void;
  onClose: () => void;
};

export function DetailPanel({ hex, ramp, route, follow, onFollow, onFitRoute, onClose }: Props) {
  const version = useStoreVersion();
  useNow(1000);
  const a = store.get(hex);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(id);
  }, [copied]);

  const profile = useMemo(() => {
    const pts = store.trail(hex).filter((p) => p[3] >= -1);
    if (pts.length < 4) return null;
    const t0 = pts[0]?.[0] ?? 0;
    const t1 = pts[pts.length - 1]?.[0] ?? 0;
    if (t1 - t0 < 180) return null;
    const top = Math.max(2000, ...pts.map((p) => p[3]));
    const d = pts
      .map((p, i) => {
        const x = ((p[0] - t0) / (t1 - t0)) * 100;
        const y = 30 - (Math.max(0, p[3]) / top) * 28;
        return `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join("");
    return { d, top, minutes: (t1 - t0) / 60 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hex, version]);

  if (!a) {
    return (
      <aside className="detail" aria-label="Selected aircraft">
        <header className="detail-head">
          <div>
            <h2 className="callsign">{hex.toUpperCase()}</h2>
            <p className="detail-sub">Not in range right now. It may have landed or left coverage.</p>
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
  const airline = route.status === "ok" || route.status === "mismatch" ? route.route.airline : undefined;
  const sub = [airline ?? (a.op ? titleCase(a.op) : undefined), a.type, a.reg].filter(Boolean).join(" · ");
  const climbingTo = !a.gnd && a.sel !== undefined && a.alt !== null && Math.abs(a.sel - a.alt) > 400 ? a.sel : null;

  let leg: { flown: number; left: number; fraction: number; eta: number | null } | null = null;
  if (route.status === "ok") {
    const { origin: o, destination: d } = route.route;
    const flown = distanceNm(o.lat, o.lon, lat, lon);
    const left = distanceNm(lat, lon, d.lat, d.lon);
    leg = {
      flown,
      left,
      fraction: flown + left > 0 ? flown / (flown + left) : 0,
      eta: !a.gnd && a.gs !== undefined && a.gs > 80 ? (left / a.gs) * 60 : null,
    };
  }

  return (
    <aside className="detail" aria-label={`Selected aircraft ${labelOf(a)}`}>
      <header className="detail-head">
        <div>
          <h2 className="callsign">
            <PlaneGlyph shape={shapeOf(a)} color={color} size={26} />
            {labelOf(a)}
          </h2>
          <p className="detail-sub">{sub || "No registry details broadcast"}</p>
        </div>
        <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <CloseGlyph />
        </button>
      </header>

      {a.emg && (
        <p className="alert" role="alert">
          {fmtEmergency(a.emg)} declared{a.sqk ? ` · squawk ${a.sqk}` : ""}
        </p>
      )}

      <section className="route" aria-label="Route">
        {route.status === "ok" && leg && (
          <>
            <div className="route-ends">
              <div>
                <b className="route-code">{route.route.origin.iata ?? route.route.origin.icao ?? "—"}</b>
                <span>{route.route.origin.city ?? route.route.origin.name}</span>
              </div>
              <div className="route-end-to">
                <b className="route-code">{route.route.destination.iata ?? route.route.destination.icao ?? "—"}</b>
                <span>{route.route.destination.city ?? route.route.destination.name}</span>
              </div>
            </div>
            <div
              className="route-bar"
              role="progressbar"
              aria-label="Distance flown"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(leg.fraction * 100)}
            >
              <span className="route-flown" style={{ transform: `scaleX(${leg.fraction})` }} />
              <span className="route-plane" style={{ left: `${leg.fraction * 100}%` }} />
            </div>
            <p className="route-note num">
              {fmtDistance(leg.flown)} flown · {fmtDistance(leg.left)} to go
              {leg.eta !== null && ` · about ${fmtDuration(leg.eta)} at this speed`}
            </p>
          </>
        )}
        {route.status === "loading" && <p className="route-note">Looking up the scheduled route…</p>}
        {route.status === "mismatch" && (
          <p className="route-note">
            The schedule lists {route.route.origin.iata ?? route.route.origin.icao} to{" "}
            {route.route.destination.iata ?? route.route.destination.icao} for this callsign, but the aircraft is nowhere
            near that path. Not drawn.
          </p>
        )}
        {route.status === "unknown" && <p className="route-note">No scheduled route on file for this callsign.</p>}
        {route.status === "none" && (
          <p className="route-note">Private and unscheduled flights do not publish a route. The line on the map is where it has flown.</p>
        )}
        {route.status === "error" && <p className="route-note">The route lookup did not answer. Positions are unaffected.</p>}
      </section>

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
            <path d="M0 30.5H100" className="profile-base" />
            <path d={profile.d} className="profile-line" />
          </svg>
          <figcaption className="num">
            Altitude, last {fmtDuration(profile.minutes)} · peak {fmtInt(profile.top)} ft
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
          </dd>
        </div>
      </dl>

      <div className="actions">
        <button type="button" className="btn" aria-pressed={follow} onClick={() => onFollow(!follow)}>
          {follow ? "Following" : "Follow"}
        </button>
        <button type="button" className="btn" onClick={onFitRoute}>
          {route.status === "ok" ? "Whole route" : "Whole track"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            navigator.clipboard?.writeText(window.location.href).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
    </aside>
  );
}
