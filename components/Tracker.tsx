"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { alertBody, alertTitle, scanWatch, systemNotify, type WatchAlert } from "@/lib/alerts";
import { readRamp, type Ramp } from "@/lib/altitude";
import { routableCallsign, shapeOf, type Group } from "@/lib/classify";
import { likelyDestination, resolveEnds, seenLanding, seenOrigin, type Ends, type Field } from "@/lib/endpoints";
import { loadFields } from "@/lib/fields";
import { HOME, OPS, WATCH, inBox } from "@/lib/config";
import { bearing, distanceNm } from "@/lib/geo";
import { useMediaQuery } from "@/lib/hooks";
import { cellOf, startMilitary, startPolling, wellInside, type Box } from "@/lib/poller";
import { store } from "@/lib/store";
import type { IssPass } from "@/lib/iss";
import { useContrails, useIss, useSatellite } from "@/lib/useSky";
import { PASS_SOON_MS } from "./Sky";
import { useStoreVersion } from "@/lib/useStore";
import type { Aircraft, CellPayload, FlightRoute, RoutePayload, TrailPayload } from "@/lib/types";
import { Alerts } from "./Alerts";
import { Console, type Notify } from "./Console";
import { SatCaption } from "./SatCaption";
import { DetailPanel, type FarNote, type Lookup } from "./DetailPanel";
import { HomeGlyph, MinusGlyph, PlusGlyph } from "./Glyphs";
import type { MapHandle } from "./MapView";

const MapView = dynamic(() => import("./MapView"), { ssr: false });

const HIDDEN_KEY = "overhead-hidden";
const NOTIFY_KEY = "overhead-notify";
const SAT_KEY = "overhead-sat";
const MAX_ALERTS = 3;
const HISTORY_EVERY_MS = 10 * 60_000;
/** An aircraft followed outside the cells is asked for this often; a hidden tab gets one timer a minute anyway. */
const FAR_EVERY_MS = 8000;
const FAR_HIDDEN_MS = 60_000;
/** Not heard for this long, the aircraft has landed or left coverage: stop asking. */
const FAR_LOST_MS = 30 * 60_000;

export default function Tracker() {
  const map = useRef<MapHandle>(null);
  const box = useRef<Box | null>(null);
  const version = useStoreVersion();
  const compact = useMediaQuery("(max-width: 900px)");

  const [ramp, setRamp] = useState<Ramp | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<Group>>(() => new Set());
  const [inView, setInView] = useState(0);
  /** The middle of the map is outside every cell, where no traffic is shown. */
  const [away, setAway] = useState<false | "ops" | "far">(false);
  const hiddenNow = useRef(hidden);
  hiddenNow.current = hidden;
  /** `?view=cuba` in the link opens on the waters around Cuba. */
  const pendingOps = useRef(false);
  const [lookup, setLookup] = useState<{ callsign: string; state: "loading" | "error" | "done"; routes: FlightRoute[] } | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  /** A weak estimate is held back until it has named the same airport for a while. */
  const estimate = useRef<{ code: string; since: number } | null>(null);
  const contrails = useContrails();
  const iss = useIss();
  /** Is the satellite picture under the map? */
  const [sat, setSat] = useState(false);
  const [zoom, setZoom] = useState(0);
  const satTime = useSatellite(sat);
  // undefined while the time is being looked up; null when the service has no picture.
  const satTaken = sat ? satTime?.takenAt : undefined;
  const chooseSat = (on: boolean) => {
    setSat(on);
    try {
      if (on) localStorage.setItem(SAT_KEY, "1");
      else localStorage.removeItem(SAT_KEY);
    } catch {
      /* private mode */
    }
  };
  /**
   * The pass whose ground track is drawn. Until the viewer chooses, that is the next pass, and only
   * when it is close: a dotted line across the state for something hours away is noise.
   */
  const [pickedPass, setPickedPass] = useState<number | "none" | null>(null);
  const soon = iss?.passes[0] && iss.passes[0].start - Date.now() < PASS_SOON_MS ? iss.passes[0] : null;
  // A picked pass that has ended is no longer in the list; the default then applies again.
  const pass = pickedPass === "none" ? null : (iss?.passes.find((p) => p.start === pickedPass) ?? soon);
  const [alerts, setAlerts] = useState<WatchAlert[]>([]);
  const [notify, setNotify] = useState<Notify>("off");
  const notifyOn = useRef(false);
  notifyOn.current = notify === "on";
  const pendingFly = useRef<string | null>(null);
  /** The server's leave to follow one aircraft outside the cells: given while it was in a cell, or carried in the link. */
  const [far, setFar] = useState<{ hex: string; token: string } | null>(null);
  const farNow = useRef(far);
  farNow.current = far;
  /** Why a followed aircraft has no fresh position, when the reason is ours to give. */
  const [farNote, setFarNote] = useState<FarNote>(null);
  /** Last known position of the selected aircraft, so its cell stays polled when the map is elsewhere. */
  const focus = useRef<{ lat: number; lon: number } | null>(null);
  /** What had focus when the detail panel opened, to hand focus back when it closes. */
  const opener = useRef<HTMLElement | null>(null);

  /* Restore what the viewer chose last time, and any aircraft named in the link. */
  useEffect(() => {
    setRamp(readRamp());
    try {
      const raw = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as Group[];
      if (Array.isArray(raw)) setHidden(new Set(raw));
    } catch {
      /* first visit */
    }
    try {
      // Any saved value counts, including the names of the two views this once had.
      if (localStorage.getItem(SAT_KEY)) setSat(true);
    } catch {
      /* private mode */
    }
    if (!("Notification" in window)) setNotify("unsupported");
    else if (Notification.permission === "denied") setNotify("blocked");
    else if (Notification.permission === "granted") {
      try {
        if (localStorage.getItem(NOTIFY_KEY) === "1") setNotify("on");
      } catch {
        /* storage blocked: alerts stay off, and the rest of the start-up still runs */
      }
    }
    const link = new URLSearchParams(window.location.search);
    if (link.get("view") === "cuba") pendingOps.current = true;
    const ac = link.get("ac");
    if (ac && /^~?[0-9a-f]{6}$/i.test(ac)) {
      setSelected(ac.toLowerCase());
      pendingFly.current = ac.toLowerCase();
      const token = link.get("f");
      if (token) setFar({ hex: ac.toLowerCase(), token });
    }
  }, []);

  useEffect(() => startPolling(() => box.current, () => focus.current, () => notifyOn.current), []);
  /* Military aircraft beyond the cells, while their chip is on. */
  useEffect(() => startMilitary(() => !hiddenNow.current.has("military")), []);

  const toggleNotify = async () => {
    if (notify === "unsupported") return;
    const remember = (on: boolean) => {
      try {
        if (on) localStorage.setItem(NOTIFY_KEY, "1");
        else localStorage.removeItem(NOTIFY_KEY);
      } catch {
        /* private mode */
      }
    };
    if (notify === "on") {
      remember(false);
      setNotify("off");
      return;
    }
    // The browser only asks once; after a refusal this reads back "denied" without a prompt.
    const answer = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (answer !== "granted") {
      remember(false);
      // A prompt closed without an answer is not a block: the next press may ask again.
      setNotify(answer === "denied" ? "blocked" : "off");
      return;
    }
    // Say so with a real notification. If the browser refuses that, the switch must not claim to be on.
    const works = systemNotify("Overhead alerts are on", `${WATCH.label} flights within ${WATCH.area.radiusNm} NM of ${WATCH.area.code}.`, "on");
    remember(works);
    setNotify(works ? "on" : "unsupported");
  };

  const select = useCallback((hex: string | null, fly = false) => {
    const active = document.activeElement;
    if (hex) {
      if (active instanceof HTMLElement && active !== document.body && !active.closest(".detail")) opener.current = active;
    } else {
      // Closing: give focus back to whatever opened the panel, or to the map if that is gone.
      const back = opener.current;
      opener.current = null;
      focus.current = null;
      requestAnimationFrame(() => {
        // Not back into the search box: on a phone that would raise the keyboard over the map.
        if (back?.isConnected && back.tagName !== "INPUT") back.focus({ preventScroll: true });
        else document.querySelector<HTMLElement>(".maplibregl-canvas")?.focus({ preventScroll: true });
      });
    }
    setSelected(hex);
    setFollow(false);
    const url = new URL(window.location.href);
    if (hex) url.searchParams.set("ac", hex);
    else url.searchParams.delete("ac");
    // The follow token belongs to one aircraft.
    if (farNow.current?.hex !== hex) url.searchParams.delete("f");
    window.history.replaceState(null, "", url);
    if (hex && fly) {
      const a = store.get(hex);
      if (a) {
        const [lon, lat] = store.position(a);
        map.current?.flyTo(lon, lat);
      }
    }
  }, []);

  /* Watch alerts: checked on every poll, including the slow ones a hidden tab makes. */
  const selectLatest = useRef(select);
  selectLatest.current = select;
  useEffect(
    () =>
      store.subscribe(() => {
        const due = scanWatch();
        if (!due.length) return;
        setAlerts((prev) => [...due, ...prev].slice(0, MAX_ALERTS));
        if (!notifyOn.current) return;
        for (const al of due) systemNotify(alertTitle(al), alertBody(al), al.hex, () => selectLatest.current(al.hex, true));
      }),
    [],
  );

  /* Escape closes the selection. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected) {
        const el = e.target as HTMLElement | null;
        if (el?.tagName === "INPUT") return;
        select(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, select]);

  /* An aircraft opened from a shared link: go to it once it shows up. */
  useEffect(() => {
    // The first positions have arrived, so the map has had time to load.
    if (pendingOps.current && map.current && !pendingFly.current) {
      pendingOps.current = false;
      map.current.fitBox(OPS.view);
    }
    const hex = pendingFly.current;
    if (!hex) return;
    const a = store.get(hex);
    // The map loads in its own chunk; wait for it rather than drop the request.
    if (!a || !map.current) return;
    pendingFly.current = null;
    const [lon, lat] = store.position(a);
    map.current.flyTo(lon, lat);
  }, [version]);

  const sel = selected ? store.get(selected) : undefined;
  const present = Boolean(sel);
  if (sel) focus.current = { lat: sel.lat, lon: sel.lon };

  /* The flight so far, from the server: from before this tab opened, or from a gap while it was away.
     Asked again now and then, because this tab's own record only reaches back under an hour. */
  useEffect(() => {
    if (!selected || !present) return;
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      // The server asks for the earlier part only for an aircraft it can see in the cell we name.
      const cell = focus.current && cellOf(focus.current);
      fetch(`/api/trail/${selected}?cell=${cell?.id ?? ""}`)
        .then((r) => (r.ok ? (r.json() as Promise<TrailPayload>) : null))
        .then((body) => {
          if (cancelled || !body) return;
          store.backfill(selected, body.pts, body.history);
          const token = body.follow;
          if (!token || (farNow.current?.hex === selected && farNow.current.token === token)) return;
          setFar({ hex: selected, token });
          // In the link too, so a reload, a phone or a shared link can go on following.
          const url = new URL(window.location.href);
          url.searchParams.set("f", token);
          window.history.replaceState(null, "", url);
        })
        .catch(() => {
          /* The browser's own trail still draws. */
        });
    };
    load();
    const timer = setInterval(load, HISTORY_EVERY_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [selected, present]);

  /* The selected aircraft keeps its whole track, however long the flight. */
  useEffect(() => {
    store.select(selected);
    return () => store.select(null);
  }, [selected]);

  /* Following one aircraft outside the cells. The cell polls cover it over the Southeast; out there the
     server looks it up by address, for as long as it is heard. */
  const farToken = far && far.hex === selected ? far.token : null;
  useEffect(() => {
    setFarNote(null);
    if (!selected || !farToken) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    // Where it was last, for an aircraft the store has let go: one that vanished over the Southeast has landed, not left.
    let last: { lat: number; lon: number } | null = null;
    const tick = async () => {
      const a = store.get(selected);
      if (a) last = { lat: a.lat, lon: a.lon };
      if (last && wellInside(last)) {
        store.hold(null);
        setFarNote(null);
      } else {
        if ((a ? store.age(a) * 1000 : Date.now() - started) > FAR_LOST_MS) {
          store.hold(null);
          setFarNote("lost");
          return;
        }
        store.hold(selected);
        try {
          const res = await fetch(`/api/aircraft/${selected}?t=${encodeURIComponent(farToken)}`);
          if (stopped) return;
          if (res.status === 403) {
            store.hold(null);
            setFarNote("refused");
            return;
          }
          if (res.ok) store.ingest((await res.json()) as CellPayload, true);
          setFarNote(res.ok ? null : "busy");
        } catch {
          /* The network: the next turn asks again, and the position's age is on the panel. */
        }
      }
      if (!stopped) timer = setTimeout(tick, document.hidden ? FAR_HIDDEN_MS : FAR_EVERY_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      store.hold(null);
    };
  }, [selected, farToken]);

  /* Scheduled route for the selected callsign. */
  const callsign = sel ? routableCallsign(sel) : null;
  useEffect(() => {
    if (!callsign) {
      setLookup(null);
      return;
    }
    let cancelled = false;
    setLookup({ callsign, state: "loading", routes: [] });
    // The server answers only for a callsign it can see: in the cell we name, or on the aircraft we may follow.
    const cell = focus.current && cellOf(focus.current);
    const followed = farNow.current && farNow.current.hex === selected ? farNow.current : null;
    const where = cell || !followed ? `cell=${cell?.id ?? ""}` : `hex=${followed.hex}&t=${encodeURIComponent(followed.token)}`;
    fetch(`/api/route/${callsign}?${where}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as RoutePayload;
      })
      .then((body) => {
        if (!cancelled) setLookup({ callsign, state: "done", routes: body.routes });
      })
      .catch(() => {
        if (!cancelled) setLookup({ callsign, state: "error", routes: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [callsign]);

  /* The airports, once someone selects an aircraft; the map has usually fetched the file already. */
  useEffect(() => {
    if (!selected || fields.length) return;
    let cancelled = false;
    loadFields().then(
      (list) => {
        if (!cancelled) setFields(list);
      },
      () => {
        /* Without airports the panel shows schedules only. */
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selected, fields.length]);

  const lookupState: Lookup = !callsign ? "none" : !lookup || lookup.callsign !== callsign ? "loading" : lookup.state;

  /* Where it came from and where it is going: the schedules, and what the app saw itself. */
  const ends: Ends | null = useMemo(() => {
    if (!sel) return null;
    const trail = store.trail(sel.hex);
    const legs = lookup && lookup.callsign === callsign && lookup.state === "done" ? lookup.routes : [];
    const shape = shapeOf(sel);
    const out = resolveEnds(
      sel,
      legs,
      fields.length ? seenOrigin(trail, fields) : null,
      fields.length ? likelyDestination(sel, fields, shape === "airliner" || shape === "heavy") : null,
      seenLanding(trail),
    );
    // Near a cluster of airports a guess can hop from one to the next. Show it only once it has held for 20 seconds.
    if (out.to?.kind === "estimated") {
      // Keyed by aircraft too: a second aircraft guessed to the same airport gets its own wait.
      const code = `${sel.hex}:${out.to.place.code}`;
      if (estimate.current?.code !== code) estimate.current = { code, since: Date.now() };
      if (Date.now() - (estimate.current?.since ?? 0) < 20_000) return { ...out, to: null, leftNm: null };
    } else estimate.current = null;
    return out;
    // `sel` is a live, mutable object: work it out again on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.hex, callsign, lookup, version, fields]);

  const toggleGroup = (g: Group) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      } catch {
        /* private mode */
      }
      return next;
    });
  };

  /* "Show all" in the Nearest list: that list never holds parked aircraft, so their chip stays as it was. */
  const showAll = () => {
    setHidden((prev) => {
      const next = new Set<Group>(prev.has("ground") ? ["ground"] : []);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      } catch {
        /* private mode */
      }
      return next;
    });
  };

  const padding = useMemo(
    () =>
      compact
        ? // The closed top bar is about 150 px tall; what you pick should land in the map that is left.
          { top: 150, left: 0, right: 0, bottom: selected ? Math.round(window.innerHeight * 0.46) : 0 }
        : { top: 0, left: 328, right: selected ? 368 : 0, bottom: 0 },
    [compact, selected],
  );

  const banner = (
    <Alerts
      single={compact}
          alerts={alerts}
          onShow={(al) => {
            setAlerts((prev) => prev.filter((x) => x.id !== al.id));
            select(al.hex, true);
          }}
          onDismiss={(id) => setAlerts((prev) => prev.filter((x) => x.id !== id))}
        />
  );

  return (
    <main className={`app${selected ? " has-detail" : ""}`}>
      <Console
        ramp={ramp}
        selected={selected}
        hidden={hidden}
        inView={inView}
        compact={compact}
        notify={notify}
        contrails={contrails}
        iss={iss}
        shownPass={pass?.start ?? null}
        banner={compact ? banner : null}
        onShowAll={showAll}
        onShowOps={() => {
          setFollow(false);
          map.current?.fitBox(OPS.view);
        }}
        onShowPass={(p: IssPass) => {
          // A second press on the pass that is drawn takes its track off the map.
          if (p.start === pass?.start) {
            setPickedPass("none");
            return;
          }
          setPickedPass(p.start);
          setFollow(false);
          map.current?.overview(p.peakAt[0], p.peakAt[1]);
        }}
        sat={sat}
        onSat={chooseSat}
        onPick={(hex) => select(hex, true)}
        onToggleGroup={toggleGroup}
        onToggleNotify={toggleNotify}
      />

      {!compact && banner}

      <div className="map-tools" role="group" aria-label="Map controls">
        <button type="button" className="icon-btn" onClick={() => map.current?.zoomIn()} aria-label="Zoom in">
          <PlusGlyph />
        </button>
        <button type="button" className="icon-btn" onClick={() => map.current?.zoomOut()} aria-label="Zoom out">
          <MinusGlyph />
        </button>
        <button type="button" className="icon-btn" onClick={() => {
            setFollow(false);
            map.current?.goHome();
          }}
          aria-label={`Centre on ${HOME.short}`}>
          <HomeGlyph />
        </button>
      </div>

      <MapView
        ref={map}
        selected={selected}
        follow={follow}
        hidden={hidden}
        ends={ends}
        pass={pass}
        station={iss?.now ?? null}
        satellite={sat && satTaken ? satTaken : null}
        padding={padding}
        onSelect={(hex) => select(hex)}
        onBounds={(b) => {
          box.current = b;
          const mid = { lat: (b.north + b.south) / 2, lon: (b.east + b.west) / 2 };
          setAway(cellOf(mid) ? false : inBox(OPS.bounds, mid.lat, mid.lon) ? "ops" : "far");
        }}
        onInView={setInView}
        onZoom={setZoom}
        onUserMove={() => setFollow(false)}
      />

      {sat && <SatCaption takenAt={satTaken} zoom={zoom} onOff={() => chooseSat(false)} />}

      {/* An empty map out west is not a fault: say where the traffic is. */}
      {away && !selected && alerts.length === 0 && (
        <p className="map-note" role="status">
          {away === "ops"
            ? "Out here only military aircraft are shown. All traffic is shown over the Southeast and around Cuba."
            : "Traffic is shown over the Southeast and around Cuba only. Select an aircraft there and the map follows it anywhere."}
        </p>
      )}

      {selected && (
        <DetailPanel
          key={selected}
          hex={selected}
          ramp={ramp}
          ends={ends}
          lookup={lookupState}
          follow={follow}
          farNote={farNote}
          onFollow={setFollow}
          onFitRoute={() => {
            setFollow(false);
            map.current?.fitRoute();
          }}
          onClose={() => select(null)}
        />
      )}
    </main>
  );
}
