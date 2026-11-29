"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ALT_STOPS, type Ramp } from "@/lib/altitude";
import { GROUPS, groupOf, labelOf, shapeOf, type Group } from "@/lib/classify";
import { CREDITS, HOME, WATCH } from "@/lib/config";
import { fmtAltShort, fmtDistance, fmtInt, trendOf } from "@/lib/format";
import { bearing, compassPoint, distanceNm } from "@/lib/geo";
import { useNow } from "@/lib/hooks";
import { store } from "@/lib/store";
import type { ContrailPayload } from "@/lib/contrails";
import type { IssPass } from "@/lib/iss";
import type { SatKey } from "@/lib/satellite";
import type { Iss } from "@/lib/useSky";
import { useStoreVersion } from "@/lib/useStore";
import type { Aircraft } from "@/lib/types";
import { isWatched, watchOwner, watchShort } from "@/lib/watch";
import { ChevronGlyph, PlaneGlyph } from "./Glyphs";
import { Fold } from "./Fold";
import { SAT_NAMES } from "./SatCaption";
import { Search } from "./Search";
import { ContrailOutlook, IssPasses } from "./Sky";

const NEAREST = 7;
const NEAR_LIMIT_NM = 150;

/** Where system notifications stand: the viewer's choice, or why there is no choice to make. */
export type Notify = "off" | "on" | "blocked" | "unsupported";

const NOTIFY_NOTE: Record<Notify, string> = {
  off: `A system alert when one is airborne within ${WATCH.area.radiusNm} NM of ${WATCH.area.code}. Keep the app open.`,
  on: "Keep the app open. A window in the background still checks once a minute.",
  blocked: "Blocked in this browser's site settings. Allow it there, then press again. Alerts still show inside the app.",
  unsupported: "This browser has no system alerts. Alerts still show inside the app.",
};

type Props = {
  ramp: Ramp | null;
  selected: string | null;
  hidden: ReadonlySet<Group>;
  inView: number;
  compact: boolean;
  notify: Notify;
  contrails: ContrailPayload | null;
  iss: Iss | null;
  /** Start time of the pass whose track is on the map. */
  shownPass: number | null;
  /** Watch alerts, which ride inside the top bar on a phone so they never cover the list. */
  banner?: ReactNode;
  /** The satellite picture under the map, if one is on. */
  sat: SatKey | null;
  onSat: (next: SatKey | null) => void;
  onShowAll: () => void;
  onShowPass: (pass: IssPass) => void;
  onPick: (hex: string) => void;
  onToggleGroup: (g: Group) => void;
  onToggleNotify: () => void;
};

type Near = { a: Aircraft; nm: number; brg: number };
type Watched = Near & { owner: string };

export function Console({
  ramp,
  selected,
  hidden,
  inView,
  compact,
  notify,
  contrails,
  iss,
  shownPass,
  banner,
  sat,
  onSat,
  onShowAll,
  onShowPass,
  onPick,
  onToggleGroup,
  onToggleNotify,
}: Props) {
  const version = useStoreVersion();
  const now = useNow(1000);
  const [open, setOpen] = useState(false);

  // Whatever selects an aircraft (a row, an alert, the map) must reveal it: on a phone the open list would cover it.
  useEffect(() => {
    if (selected) setOpen(false);
  }, [selected]);

  // On a phone the open list and the detail sheet take turns; the stylesheet hides the sheet on this class.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("list-open", compact && open);
    return () => root.classList.remove("list-open");
  }, [compact, open]);

  const { nearest, watched, counts, total, filtered } = useMemo(() => {
    const counts: Record<Group, number> = { airline: 0, private: 0, heli: 0, military: 0, watch: 0, ground: 0 };
    const near: Near[] = [];
    const watched: Watched[] = [];
    // Airborne and close, but switched off by a chip: the list must not call that "nothing".
    let filtered = 0;
    const { area } = WATCH;
    for (const a of store.all().values()) {
      const g = groupOf(a);
      counts[g]++;
      const [lon, lat] = store.position(a);
      // The watch list ignores the filter chips: it is the one list that must not miss anything.
      const owner = watchOwner(a);
      if (owner) {
        watched.push({ a, owner, nm: distanceNm(area.lat, area.lon, lat, lon), brg: bearing(area.lat, area.lon, lat, lon) });
      }
      if (a.gnd) continue;
      const nm = distanceNm(HOME.lat, HOME.lon, lat, lon);
      if (nm > NEAR_LIMIT_NM) continue;
      if (hidden.has(g)) filtered++;
      else near.push({ a, nm, brg: bearing(HOME.lat, HOME.lon, lat, lon) });
    }
    near.sort((x, y) => x.nm - y.nm);
    watched.sort((x, y) => x.nm - y.nm);
    return { nearest: near.slice(0, NEAREST), watched: watched.slice(0, NEAREST), counts, total: store.size(), filtered };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, hidden]);

  const status = store.status();
  const sinceOk = status.lastOk ? (now - status.lastOk) / 1000 : Number.POSITIVE_INFINITY;
  let state: "connecting" | "live" | "delayed" | "offline" = "connecting";
  if (status.lastOk) state = sinceOk < 20 && !status.stale ? "live" : sinceOk < 60 ? "delayed" : "offline";
  else if (status.error) state = "offline";
  const stateLabel = { connecting: "Connecting", live: "Live", delayed: "Delayed", offline: "No signal" }[state];

  const feed = status.source === CREDITS.positionsFallback.label ? CREDITS.positionsFallback : CREDITS.positions;
  const showBody = !compact || open;
  // On a phone the list sits on top of the map; picking a row should reveal what you picked.
  // A picture changes the whole map, so on a phone the list gets out of its way.
  const chooseSat = (view: SatKey | null) => {
    if (view) setOpen(false);
    onSat(view);
  };
  const pick = (hex: string) => {
    setOpen(false);
    onPick(hex);
  };

  return (
    <aside className="console" aria-label="Aircraft near home">
      <header className="console-head">
        <h1 className="wordmark">Overhead</h1>
        <p className={`status status-${state}`}>
          <span className="status-dot" aria-hidden="true" />
          {/* Only the state word is a live region; a ticking counter would be read out every second. */}
          <span role="status">{stateLabel}</span>
          {state !== "connecting" && state !== "live" && status.lastOk > 0 && (
            <span aria-hidden="true">
              · {Math.round(sinceOk)} s
            </span>
          )}
        </p>
      </header>
      <div className="horizon" aria-hidden="true" />

      <Search ramp={ramp} onPick={pick} />

      {banner}

      {compact && (
        <button
          type="button"
          className="console-toggle"
          aria-expanded={open}
          aria-controls="console-body"
          onClick={() => setOpen((o) => !o)}
        >
          <span>
            <span className="num">{fmtInt(inView)}</span> in view
          </span>
          <span className="console-toggle-label">
            {open ? "Hide list" : "List, watch and sky"}
            <ChevronGlyph open={open} />
          </span>
        </button>
      )}

      {showBody && (
        <div className="console-body" id="console-body">
          <section aria-labelledby="near-title">
            <h2 className="section-title" id="near-title">
              Nearest to {HOME.short}
            </h2>
            {state === "offline" && !total ? (
              <p className="empty">
                The position feed is not answering. The map retries on its own.
                {status.error ? ` (${status.error})` : ""}
              </p>
            ) : nearest.length === 0 && filtered > 0 ? (
              <p className="empty">
                <span className="num">{fmtInt(filtered)}</span> within <span className="num">{NEAR_LIMIT_NM} NM</span>, all hidden by the
                Show filters.{" "}
                <button type="button" className="link-btn" onClick={onShowAll}>
                  Show all
                </button>
              </p>
            ) : nearest.length === 0 ? (
              <p className="empty">
                {total ? `Nothing airborne within ${NEAR_LIMIT_NM} NM right now.` : "Waiting for the first positions."}
              </p>
            ) : (
              <ol className="near-list">
                {nearest.map(({ a, nm, brg }) => {
                  const trend = trendOf(a.vr);
                  return (
                    <li key={a.hex}>
                      <button
                        type="button"
                        className={`near-row${a.hex === selected ? " is-selected" : ""}`}
                        aria-current={a.hex === selected ? "true" : undefined}
                        onClick={() => pick(a.hex)}
                      >
                        <PlaneGlyph shape={shapeOf(a)} color={ramp ? ramp.at(a.alt) : "currentColor"} track={a.trk} />
                        <span className="near-id">
                          <b>{labelOf(a)}</b>
                          <span>{a.type ?? "—"}</span>
                          {isWatched(a) && <i className="pip" title={WATCH.label} />}
                        </span>
                        <span className="near-where num">
                          {fmtDistance(nm)} <span className="near-brg">{compassPoint(brg)}</span>
                        </span>
                        <span className="near-alt num">
                          {fmtAltShort(a.alt, a.gnd)}
                          <span className={`trend trend-${trend}`} aria-label={trend === "level" ? "level" : trend === "up" ? "climbing" : "descending"}>
                            {trend === "up" ? "↑" : trend === "down" ? "↓" : "·"}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section aria-labelledby="show-title">
            <h2 className="section-title" id="show-title">
              Show
            </h2>
            <div className="chips">
              {GROUPS.map((g) => {
                const on = !hidden.has(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`chip${g.id === "watch" ? " chip-watch" : ""}`}
                    aria-pressed={on}
                    onClick={() => onToggleGroup(g.id)}
                  >
                    {g.label}
                    <span className="num">{fmtInt(counts[g.id])}</span>
                  </button>
                );
              })}
            </div>
            {/* Native radios: one tab stop, arrow keys, and "1 of 3" for a screen reader. */}
            <fieldset className="sat-choice">
              <legend className="section-title">Satellite</legend>
              <div className="chips">
                {([null, "contrails", "photo"] as const).map((view) => (
                  <label key={view ?? "off"} className="chip chip-radio">
                    <input type="radio" name="sat" className="visually-hidden" checked={sat === view} onChange={() => chooseSat(view)} />
                    {view ? SAT_NAMES[view] : "Off"}
                  </label>
                ))}
              </div>
            </fieldset>
            <h3 className="section-title legend-title" id="alt-title">
              Altitude, thousands of feet
            </h3>
            <div className="legend-bar" aria-hidden="true" />
            <ol className="legend-ticks num" aria-hidden="true">
              {ALT_STOPS.map((ft) => (
                <li key={ft} style={{ left: `${(ft / 40000) * 100}%` }}>
                  {ft / 1000}
                  {ft === 40000 ? "+" : ""}
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="watch-title">
            <h2 className="section-title section-title-split" id="watch-title">
              {WATCH.label}
              {watched.length > 0 && <span>from {WATCH.area.code}</span>}
            </h2>
            {watched.length === 0 ? (
              <p className="empty">None in the feed right now, in the air or on the ground.</p>
            ) : (
              <ol className="near-list">
                {watched.map(({ a, owner, nm, brg }) => (
                  <li key={a.hex}>
                    <button
                      type="button"
                      className={`near-row${a.hex === selected ? " is-selected" : ""}`}
                      aria-current={a.hex === selected ? "true" : undefined}
                      onClick={() => pick(a.hex)}
                    >
                      <PlaneGlyph shape={shapeOf(a)} color={ramp ? (a.gnd ? ramp.ground : ramp.at(a.alt)) : "currentColor"} track={a.trk} />
                      <span className="near-id near-id-stack">
                        <b>{labelOf(a)}</b>
                        <span>{watchShort(owner)}</span>
                      </span>
                      <span className="near-where num">
                        {fmtDistance(nm)} <span className="near-brg">{compassPoint(brg)}</span>
                      </span>
                      <span className="near-alt num">{fmtAltShort(a.alt, a.gnd)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="notify">
              <button
                type="button"
                className="btn btn-switch"
                aria-pressed={notify === "on"}
                aria-describedby="notify-note"
                disabled={notify === "unsupported"}
                onClick={onToggleNotify}
              >
                <i className="mark" aria-hidden="true" />
                {notify === "on" ? "Notifying" : "Notify me"}
              </button>
              <p className="notify-note" id="notify-note">
                {NOTIFY_NOTE[notify]}
              </p>
            </div>
          </section>

          {contrails && <ContrailOutlook data={contrails} compact={compact} satOn={sat === "contrails"} onSat={() => chooseSat("contrails")} />}
          {iss && (
            <IssPasses
              iss={iss}
              shown={shownPass}
              onShow={(pass) => {
                setOpen(false);
                onShowPass(pass);
              }}
            />
          )}

          <Fold
            id="sources"
            as="footer"
            className="console-foot"
            title="Sources"
            // The feed asks for credit: its name stays in view even when the links are folded away.
            summary={`Positions from ${feed.label} · ${fmtInt(total)} tracked`}
            defaultOpen={!compact}
          >
            <p className="num">
              {fmtInt(inView)} in view · {fmtInt(total)} tracked
            </p>
            <p>
              Positions from{" "}
              <a href={feed.href} target="_blank" rel="noopener noreferrer">
                {feed.label}
              </a>
              , a volunteer receiver network. Routes from{" "}
              <a href={CREDITS.routes.href} target="_blank" rel="noopener noreferrer">
                {CREDITS.routes.label}
              </a>{" "}
              and{" "}
              <a href={CREDITS.routesToo.href} target="_blank" rel="noopener noreferrer">
                {CREDITS.routesToo.label}
              </a>
              . Airports from{" "}
              <a href={CREDITS.airports.href} target="_blank" rel="noopener noreferrer">
                {CREDITS.airports.label}
              </a>
              .{" "}
              <a href={CREDITS.weather.href} target="_blank" rel="noopener noreferrer">
                Weather data by Open-Meteo.com
              </a>
              . Orbit from{" "}
              <a href={CREDITS.orbits.href} target="_blank" rel="noopener noreferrer">
                {CREDITS.orbits.label}
              </a>
              . Satellite images from{" "}
              <a href={CREDITS.satellite.href} target="_blank" rel="noopener noreferrer">
                {CREDITS.satellite.label}
              </a>{" "}
              (GOES-East).
            </p>
          </Fold>
        </div>
      )}
    </aside>
  );
}
