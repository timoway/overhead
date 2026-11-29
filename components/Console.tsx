"use client";

import { useMemo, useState } from "react";
import { ALT_STOPS, type Ramp } from "@/lib/altitude";
import { GROUPS, groupOf, labelOf, shapeOf, type Group } from "@/lib/classify";
import { CREDITS, HOME, WATCH } from "@/lib/config";
import { fmtAltShort, fmtDistance, fmtInt, trendOf } from "@/lib/format";
import { bearing, compassPoint, distanceNm } from "@/lib/geo";
import { useNow } from "@/lib/hooks";
import { store } from "@/lib/store";
import type { ContrailPayload } from "@/lib/contrails";
import type { IssPass } from "@/lib/iss";
import type { Iss } from "@/lib/useSky";
import { useStoreVersion } from "@/lib/useStore";
import type { Aircraft } from "@/lib/types";
import { isWatched, watchOwner, watchShort } from "@/lib/watch";
import { ChevronGlyph, PlaneGlyph } from "./Glyphs";
import { Search } from "./Search";
import { ContrailOutlook, IssPasses } from "./Sky";

const NEAREST = 7;
const NEAR_LIMIT_NM = 150;

/** Where system notifications stand: the viewer's choice, or why there is no choice to make. */
export type Notify = "off" | "on" | "blocked" | "unsupported";

const NOTIFY_NOTE: Record<Notify, string> = {
  off: `A system alert when one is airborne within ${WATCH.area.radiusNm} NM of ${WATCH.area.code}. The app must stay open.`,
  on: "On. Keep the app open; a window in the background still checks once a minute.",
  blocked: "Notifications are blocked for this site. Allow them in the browser's site settings, then try again.",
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
  onShowPass,
  onPick,
  onToggleGroup,
  onToggleNotify,
}: Props) {
  const version = useStoreVersion();
  const now = useNow(1000);
  const [open, setOpen] = useState(false);

  const { nearest, watched, counts, total } = useMemo(() => {
    const counts: Record<Group, number> = { airline: 0, private: 0, heli: 0, military: 0, watch: 0, ground: 0 };
    const near: Near[] = [];
    const watched: Watched[] = [];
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
      if (a.gnd || hidden.has(g)) continue;
      const nm = distanceNm(HOME.lat, HOME.lon, lat, lon);
      if (nm <= NEAR_LIMIT_NM) near.push({ a, nm, brg: bearing(HOME.lat, HOME.lon, lat, lon) });
    }
    near.sort((x, y) => x.nm - y.nm);
    watched.sort((x, y) => x.nm - y.nm);
    return { nearest: near.slice(0, NEAREST), watched: watched.slice(0, NEAREST), counts, total: store.size() };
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
            {open ? "Hide list" : `Nearest to ${HOME.short}`}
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

          <section aria-labelledby="watch-title">
            <h2 className="section-title section-title-split" id="watch-title">
              {WATCH.label}
              {watched.length > 0 && <span>from {WATCH.area.code}</span>}
            </h2>
            {watched.length === 0 ? (
              <p className="empty">None in the air or on the ground right now.</p>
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
                className="btn"
                aria-pressed={notify === "on"}
                aria-describedby="notify-note"
                disabled={notify === "unsupported"}
                onClick={onToggleNotify}
              >
                Notify me
              </button>
              <p className="notify-note" id="notify-note">
                {NOTIFY_NOTE[notify]}
              </p>
            </div>
          </section>

          {contrails && <ContrailOutlook data={contrails} />}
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
          </section>

          <section aria-labelledby="alt-title" className="legend">
            <h2 className="section-title" id="alt-title">
              Altitude, thousands of feet
            </h2>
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

          <footer className="console-foot">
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
              .
            </p>
          </footer>
        </div>
      )}
    </aside>
  );
}
