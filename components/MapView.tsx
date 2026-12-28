"use client";

import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap, MapGeoJSONFeature, RasterTileSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { BANDS, bandOf, readRamp, toRgb, type Ramp } from "@/lib/altitude";
import { groupOf, labelOf, shapeOf, type Group, type Shape } from "@/lib/classify";
import { HOME, INITIAL_VIEW, MAP_BOUNDS } from "@/lib/config";
import type { IssPass } from "@/lib/iss";
import { SAT_ATTRIBUTION, SAT_MAXZOOM, SAT_PAINT, satTiles } from "@/lib/satellite";
import { isWatched } from "@/lib/watch";
import { fmtAltShort, trendOf } from "@/lib/format";
import { greatCircle } from "@/lib/geo";
import { BRACKETS, ICON_PIXEL_RATIO, iconId, renderBrackets, renderIcon } from "@/lib/icons";
import { AIRCRAFT_LAYERS, AIRPORT_LAYERS, COAST, HALO_LAYERS, ROAD_LAYERS, WATCH_ICON, buildStyle, readPalette } from "@/lib/mapStyle";
import { OLD_AFTER_S, store } from "@/lib/store";
import { trailPieces } from "@/lib/trail";
import type { Ends } from "@/lib/endpoints";

maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");

/* NASA's tile service sometimes answers 404 on the first request for a tile and serves it a moment later.
   MapLibre does not ask twice, so that tile would stay a hole until the next picture. Ask once more. */
maplibregl.addProtocol("gibs", async ({ url }, { signal }) => {
  const address = url.replace("gibs://", "https://");
  let answer = await fetch(address, { signal });
  if (answer.status === 404) {
    await new Promise((done) => setTimeout(done, 4000));
    answer = await fetch(address, { signal });
  }
  if (!answer.ok) throw new maplibregl.AJAXError(answer.status, answer.statusText, address, new Blob());
  return { data: await answer.arrayBuffer() };
});

// The saved view in the URL (#map=zoom/lat/lon) as the page was opened. MapLibre clears it when a
// map is removed, which React's development double-mount does once, so keep our own copy.
const bootHash = typeof window !== "undefined" ? window.location.hash : "";

export type Bounds = { west: number; south: number; east: number; north: number };

export type MapHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  goHome: () => void;
  flyTo: (lon: number, lat: number, minZoom?: number) => void;
  /** Pull back far enough to see a line that crosses the whole region. */
  overview: (lon: number, lat: number) => void;
  fitRoute: () => void;
  /** Put a box on the map: [west, south, east, north]. */
  fitBox: (box: readonly [number, number, number, number]) => void;
};

type Props = {
  selected: string | null;
  follow: boolean;
  hidden: ReadonlySet<Group>;
  /** Where the selected flight came from and is going, as far as the schedules and the app know. */
  ends: Ends | null;
  /** The space station pass whose ground track is drawn, and the station itself while it is over the map. */
  pass: IssPass | null;
  station: [number, number] | null;
  /** When the satellite picture under the map was taken, if the picture is switched on and one exists. */
  satellite: number | null;
  /** Space taken by the docked panels, so "centre" means the centre of the visible map. */
  padding: { top: number; left: number; right: number; bottom: number };
  onSelect: (hex: string | null) => void;
  onBounds: (b: Bounds) => void;
  onInView: (count: number) => void;
  onZoom: (zoom: number) => void;
  onUserMove: () => void;
};

const SHAPES: Shape[] = ["airliner", "heavy", "bizjet", "light", "heli", "dart"];

const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const tip = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const live = useRef(props);
  live.current = props;

  const ramp = useRef<Ramp | null>(null);
  const trailColors = useRef(new Map<number, string>());
  const markers = useRef<{
    selected?: maplibregl.Marker;
    origin?: maplibregl.Marker;
    destination?: maplibregl.Marker;
    popup?: maplibregl.Popup;
  }>({});
  const routeBounds = useRef<maplibregl.LngLatBounds | null>(null);
  const forceRoute = useRef(true);

  useImperativeHandle(ref, () => ({
    zoomIn: () => mapRef.current?.zoomIn({ duration: 220 }),
    zoomOut: () => mapRef.current?.zoomOut({ duration: 220 }),
    goHome: () => mapRef.current?.flyTo({ ...INITIAL_VIEW, padding: paddingOf(live.current), duration: 900 }),
    flyTo: (lon, lat, minZoom = 8) => {
      const map = mapRef.current;
      if (!map) return;
      map.flyTo({
        center: [lon, lat],
        zoom: Math.max(map.getZoom(), minZoom),
        padding: paddingOf(live.current),
        duration: 900,
      });
    },
    overview: (lon, lat) =>
      mapRef.current?.flyTo({ center: [lon, lat], zoom: 5.2, padding: paddingOf(live.current), duration: 900 }),
    fitBox: ([west, south, east, north]) => {
      const map = mapRef.current;
      if (!map) return;
      const p = paddingOf(live.current);
      // The same guard as fitRoute: padding taller than a short screen makes the map refuse to move.
      const tall = p.top + p.bottom + 80 > map.getContainer().clientHeight;
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: tall ? { top: 40, bottom: 40, left: p.left, right: p.right } : p, absolutePadding: true, duration: 900 },
      );
    },
    fitRoute: () => {
      const map = mapRef.current;
      if (!map || !routeBounds.current) return;
      const p = paddingOf(live.current);
      // On a short screen (a phone on its side) the panels' padding can exceed the canvas, and the map then refuses to move.
      const room = map.getContainer().clientHeight - 120;
      let top = p.top + 72;
      let bottom = p.bottom + 56;
      if (top + bottom > room) {
        top = 72;
        bottom = Math.max(56, Math.min(bottom, room - top));
      }
      map.fitBounds(routeBounds.current, {
        padding: { top, bottom, left: p.left + 56, right: p.right + 56 },
        // Without this the padding is added to what an earlier move left on the map, and the fit can be refused.
        absolutePadding: true,
        duration: 900,
        maxZoom: 9,
      });
    },
  }));

  /* ---------------------------------------------------------------- */
  /* Create the map once.                                              */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    if (!container.current) return;
    const [w, s, e, n] = MAP_BOUNDS;
    if (bootHash.includes("map=") && !window.location.hash.includes("map=")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search + bootHash);
    }
    let map: MlMap;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: buildStyle(readPalette()),
        center: INITIAL_VIEW.center,
        zoom: INITIAL_VIEW.zoom,
        // Low enough for a coast-to-coast track to fit beside the panels, on a phone too.
        minZoom: 2.4,
        maxZoom: 13.5,
        maxBounds: [
          [w, s],
          [e, n],
        ],
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        hash: "map",
        fadeDuration: 120,
      });
    } catch {
      // No WebGL (an old browser, or graphics switched off). The lists still work; say why the map does not.
      setFailed(true);
      return;
    }
    mapRef.current = map;
    // Opened without a saved view: put home in the middle of the part of the map the panels leave free.
    if (!window.location.hash.includes("map=")) {
      map.jumpTo({ ...INITIAL_VIEW, padding: paddingOf(live.current) });
    }
    map.on("error", (ev) => console.error("[map]", ev.error?.message ?? ev));
    if (process.env.NODE_ENV !== "production") (window as unknown as { __map?: MlMap }).__map = map;
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    // On a phone the credit starts folded to its button: opened, it lies across the map and the selection.
    if (window.matchMedia("(max-width: 900px)").matches) {
      // The control opens itself again while sources load, so wait until the map has settled.
      map.once("idle", () => container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));
    }
    map.addControl(new maplibregl.ScaleControl({ unit: "nautical", maxWidth: 110 }), "bottom-right");

    // Icons are bitmaps, one per shape and altitude band, drawn from the tokens once the style is in.
    map.on("style.load", () => {
      ramp.current = readRamp();
      const css = getComputedStyle(document.documentElement);
      const outline = css.getPropertyValue("--map-icon-outline").trim();
      for (const shape of SHAPES) {
        for (let band = 0; band <= BANDS; band++) {
          map.addImage(iconId(shape, band), renderIcon(shape, ramp.current.band(band), outline), { pixelRatio: ICON_PIXEL_RATIO });
        }
      }
      map.addImage(WATCH_ICON, renderBrackets(css.getPropertyValue("--color-accent").trim(), outline), { pixelRatio: ICON_PIXEL_RATIO });
    });

    const reportBounds = () => {
      const b = map.getBounds();
      live.current.onBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };
    map.on("moveend", reportBounds);
    map.on("zoomend", () => live.current.onZoom(map.getZoom()));
    map.on("load", reportBounds);
    map.on("dragstart", () => live.current.onUserMove());

    /* Pointer: hover chip, click to select. */
    const hit = (point: maplibregl.Point): MapGeoJSONFeature | undefined => {
      const pad = 7;
      const layers = [...AIRCRAFT_LAYERS, ...AIRPORT_LAYERS].filter((id) => map.getLayer(id));
      if (!layers.length) return undefined;
      const found = map.queryRenderedFeatures(
        [
          [point.x - pad, point.y - pad],
          [point.x + pad, point.y + pad],
        ],
        { layers },
      );
      // Aircraft win over the airport underneath them.
      return found.find((f) => f.source === "aircraft") ?? found[0];
    };

    map.on("mousemove", (ev) => {
      const el = tip.current;
      if (!el) return;
      const f = hit(ev.point);
      map.getCanvas().style.cursor = f ? "pointer" : "";
      if (!f) {
        el.hidden = true;
        return;
      }
      const p = f.properties as Record<string, unknown>;
      if (f.source === "aircraft") {
        const a = store.get(String(p.hex));
        if (!a) {
          el.hidden = true;
          return;
        }
        el.textContent = [labelOf(a), a.type, fmtAltShort(a.alt, a.gnd)].filter(Boolean).join(" · ");
      } else {
        el.textContent = `${String(p.code)} · ${String(p.name)}`;
      }
      el.hidden = false;
      el.style.transform = `translate(${Math.round(ev.point.x + 14)}px, ${Math.round(ev.point.y + 14)}px)`;
    });
    map.on("mouseout", () => {
      if (tip.current) tip.current.hidden = true;
    });

    map.on("click", (ev) => {
      markers.current.popup?.remove();
      const f = hit(ev.point);
      if (!f) {
        live.current.onSelect(null);
        return;
      }
      const p = f.properties as Record<string, unknown>;
      if (f.source === "aircraft") {
        live.current.onSelect(String(p.hex));
        return;
      }
      const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number];
      markers.current.popup = new maplibregl.Popup({ closeButton: false, offset: 10, className: "airport-pop", maxWidth: "260px" })
        .setLngLat([lon, lat])
        .setDOMContent(airportCard(p))
        .addTo(map);
    });

    /* The draw loop: move every aircraft to where it is now. */
    let raf = 0;
    let lastDraw = 0;
    let lastRoute = 0;
    let lastCount = -1;
    let lastCountAt = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      const zoom = map.getZoom();
      const every = zoom >= 10 ? 90 : zoom >= 8 ? 220 : 450;
      if (now - lastDraw < every) return;
      const source = map.getSource("aircraft") as GeoJSONSource | undefined;
      if (!source) return;
      lastDraw = now;

      const { hidden, selected, follow } = live.current;
      const b = map.getBounds();
      const padLon = (b.getEast() - b.getWest()) * 0.15;
      const padLat = (b.getNorth() - b.getSouth()) * 0.15;
      const west = b.getWest() - padLon;
      const east = b.getEast() + padLon;
      const south = b.getSouth() - padLat;
      const north = b.getNorth() + padLat;

      const features: GeoJSON.Feature[] = [];
      let inView = 0;
      for (const a of store.all().values()) {
        if (hidden.has(groupOf(a)) && a.hex !== selected) continue;
        const [lon, lat] = store.position(a);
        if (lon < west || lon > east || lat < south || lat > north) continue;
        if (lon >= b.getWest() && lon <= b.getEast() && lat >= b.getSouth() && lat <= b.getNorth()) inView++;
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [lon, lat] },
          properties: {
            hex: a.hex,
            icon: iconId(shapeOf(a), bandOf(a.alt, a.gnd)),
            rot: a.trk ?? 0,
            // The selected aircraft is named by its tag instead.
            label: a.hex === selected ? "" : labelOf(a),
            g: a.gnd ? 1 : 0,
            // Selected, it sits in the white brackets alone; its tag carries the watch mark instead.
            w: isWatched(a) && a.hex !== selected ? 1 : 0,
            alt: a.alt ?? 0,
            m: a.mil ? 1 : 0,
            o: store.age(a) > OLD_AFTER_S ? 1 : 0,
          },
        });
      }
      source.setData({ type: "FeatureCollection", features });

      if (inView !== lastCount && now - lastCountAt > 600) {
        lastCount = inView;
        lastCountAt = now;
        live.current.onInView(inView);
      }

      /* The selected aircraft: brackets with a tag, trail, route. */
      const sel = selected ? store.get(selected) : undefined;
      const m = markers.current;
      if (sel) {
        const pos = store.position(sel);
        if (!m.selected) m.selected = new maplibregl.Marker({ element: reticle() }).setLngLat(pos).addTo(map);
        else m.selected.setLngLat(pos);
        const [name, state] = m.selected.getElement().querySelectorAll<HTMLElement>(".reticle-tag > *");
        const trend = trendOf(sel.vr);
        const line = `${fmtAltShort(sel.alt, sel.gnd)}${trend === "up" ? " ↑" : trend === "down" ? " ↓" : ""}`;
        if (name && name.textContent !== labelOf(sel)) name.textContent = labelOf(sel);
        if (state && state.textContent !== line) state.textContent = line;
        m.selected.getElement().classList.toggle("is-watched", isWatched(sel));
        if (follow && !map.isMoving()) {
          map.easeTo({ center: pos, duration: every, easing: (t) => t, padding: paddingOf(live.current) });
        }
      } else if (m.selected) {
        m.selected.remove();
        m.selected = undefined;
      }

      if (forceRoute.current || now - lastRoute > 1000) {
        lastRoute = now;
        forceRoute.current = false;
        drawRoute(map, selected);
      }
    };

    const drawRoute = (map: MlMap, hex: string | null) => {
      const source = map.getSource("route") as GeoJSONSource | undefined;
      if (!source) return;
      const m = markers.current;
      const a = hex ? store.get(hex) : undefined;
      const ends = live.current.ends;

      if (!hex) {
        source.setData({ type: "FeatureCollection", features: [] });
        m.origin?.remove();
        m.destination?.remove();
        m.origin = m.destination = undefined;
        routeBounds.current = null;
        return;
      }

      const features: GeoJSON.Feature[] = [];
      // What we actually saw it fly, coloured by altitude. This stays even while the aircraft
      // itself is out of range, so a coverage gap does not erase the track.
      const pts = store.trail(hex);
      const lastPt = pts[pts.length - 1];
      const here: [number, number] | null = a ? store.position(a) : lastPt ? [lastPt[2], lastPt[1]] : null;
      if (!here) {
        source.setData({ type: "FeatureCollection", features: [] });
        routeBounds.current = null;
        return;
      }
      const bounds = new maplibregl.LngLatBounds(here, here);

      // A stretch nobody recorded is joined by a dotted line, so the path has no hole and claims no more than it knows.
      for (const piece of trailPieces(pts, a ? here : undefined)) {
        for (const p of piece.line) bounds.extend(p);
        features.push({
          type: "Feature",
          properties: piece.kind === "gap" ? { kind: "gap" } : { kind: "trail", color: trailColor(piece.band) },
          geometry: { type: "LineString", coordinates: piece.line },
        });
      }

      // Great circles to far airports can wrap; keep them on the aircraft's side of the map.
      const shift = (line: [number, number][], anchorLon: number, anchorIndex: number) => {
        const ref = line[anchorIndex]?.[0] ?? anchorLon;
        const delta = Math.round((anchorLon - ref) / 360) * 360;
        return delta ? line.map(([x, y]) => [x + delta, y] as [number, number]) : line;
      };
      const from = a ? ends?.from : null;
      const to = a ? ends?.to : null;

      // The origin: a tag at the airport. A line back to it only when the schedule is all we have;
      // when the app saw the take-off, the trail is the line, and it is real.
      if (from && from.kind !== "here") {
        const first = pts[0];
        const start: [number, number] = first ? [first[2], first[1]] : here;
        const line = greatCircle(from.place.lat, from.place.lon, start[1], start[0]);
        const back = shift(line, start[0], line.length - 1);
        if (from.kind === "scheduled" && back.length > 1) {
          features.push({ type: "Feature", properties: { kind: "behind" }, geometry: { type: "LineString", coordinates: back } });
        }
        const pos = back[0] ?? [from.place.lon, from.place.lat];
        bounds.extend(pos);
        m.origin = placeEndpoint(map, m.origin, pos, from.place.code, "from", false);
      } else {
        m.origin?.remove();
        m.origin = undefined;
      }

      // The destination: dashes and a filled tag when it is firm, dots and a hollow tag when it is a guess.
      if (to && to.kind !== "landed") {
        const ahead = shift(greatCircle(here[1], here[0], to.place.lat, to.place.lon), here[0], 0);
        const guess = to.kind === "estimated";
        if (ahead.length > 1) {
          features.push({ type: "Feature", properties: { kind: guess ? "ahead-est" : "ahead" }, geometry: { type: "LineString", coordinates: ahead } });
        }
        const pos = ahead[ahead.length - 1] ?? [to.place.lon, to.place.lat];
        bounds.extend(pos);
        m.destination = placeEndpoint(map, m.destination, pos, to.place.code, "to", guess);
      } else {
        m.destination?.remove();
        m.destination = undefined;
      }

      routeBounds.current = bounds;
      source.setData({ type: "FeatureCollection", features });
    };

    const trailColor = (band: number): string => {
      let c = trailColors.current.get(band);
      if (!c) {
        c = toRgb(ramp.current?.band(band) ?? "rgb(120,120,120)");
        trailColors.current.set(band, c);
      }
      return c;
    };

    raf = requestAnimationFrame(draw);

    const resize = new ResizeObserver(() => map.resize());
    resize.observe(container.current);

    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      map.remove();
      mapRef.current = null;
      markers.current = {};
    };
  }, []);

  /* The space station: the track of one pass, its highest point, and the station when it is here. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const { pass, station } = props;
    const features: GeoJSON.Feature[] = [];
    if (pass) {
      features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pass.track } });
      const at = issClock.format(pass.peak);
      features.push({ type: "Feature", properties: { label: `ISS ${at}` }, geometry: { type: "Point", coordinates: pass.peakAt } });
    }
    if (station) features.push({ type: "Feature", properties: { label: "ISS", now: 1 }, geometry: { type: "Point", coordinates: station } });
    const apply = () => (map.getSource("iss") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    // The first pass can be worked out before the style has loaded.
    if (map.getSource("iss")) apply();
    else map.once("load", apply);
  }, [props.pass, props.station]);

  /* The satellite picture: a raster layer over land and water, under every line, label and aircraft. */
  const satHalos = useRef(new Map<string, number>());
  const satTime = props.satellite;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const halos = satHalos.current;
    const apply = () => {
      const source = map.getSource("sat") as RasterTileSource | undefined;
      const on = satTime !== null;
      // The map's own dressing changes with the picture: no roads, wider halos.
      for (const id of ROAD_LAYERS) map.setLayoutProperty(id, "visibility", on ? "none" : "visible");
      for (const id of HALO_LAYERS) {
        if (!halos.has(id)) halos.set(id, map.getPaintProperty(id, "text-halo-width") as number);
        map.setPaintProperty(id, "text-halo-width", on ? 2 : halos.get(id));
      }
      if (satTime === null) {
        if (map.getLayer("sat")) map.removeLayer("sat");
        if (source) map.removeSource("sat");
        return;
      }
      const tiles = [satTiles(satTime).replace("https://", "gibs://")];
      if (source) source.setTiles(tiles);
      else {
        map.addSource("sat", { type: "raster", tiles, tileSize: 256, maxzoom: SAT_MAXZOOM, attribution: SAT_ATTRIBUTION });
        map.addLayer({ id: "sat", type: "raster", source: "sat", paint: SAT_PAINT }, COAST);
      }
      // A new credit makes the control open itself; on a phone that puts it under the caption.
      if (window.matchMedia("(max-width: 900px)").matches) {
        map.once("idle", () => container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));
      }
    };
    // The viewer's choice is restored before the style has loaded.
    if (map.getLayer(COAST)) apply();
    else map.once("load", apply);
  }, [satTime]);

  /* Anything that changes what the route overlay should show. */
  useEffect(() => {
    forceRoute.current = true;
  }, [props.selected, props.ends]);

  return (
    <div className="map-wrap">
      <div ref={container} className="map" role="application" aria-label={`Live aircraft map centred on ${HOME.name}`} />
      <div ref={tip} className="map-tip" hidden />
      {failed && <p className="map-fail">This browser cannot draw the map: WebGL is switched off or not supported.</p>}
    </div>
  );
});

export default MapView;

const issClock = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric", minute: "2-digit" });

function paddingOf(p: Props) {
  return { top: p.padding.top, bottom: p.padding.bottom, left: p.padding.left, right: p.padding.right };
}

/** The selection marker: white corner brackets and a tag that names what is inside them. */
function reticle(): HTMLElement {
  const NS = "http://www.w3.org/2000/svg";
  const el = document.createElement("div");
  el.className = "reticle";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 40 40");
  // Two strokes of one path: a dark casing, then the white line, so the brackets hold over pale cloud.
  for (const name of ["reticle-casing", "reticle-line"]) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", BRACKETS);
    path.setAttribute("class", name);
    svg.append(path);
  }
  const tag = document.createElement("div");
  tag.className = "reticle-tag";
  tag.append(document.createElement("b"), document.createElement("span"));
  el.append(svg, tag);
  return el;
}

function placeEndpoint(
  map: MlMap,
  existing: maplibregl.Marker | undefined,
  pos: [number, number] | number[],
  code: string,
  kind: "from" | "to",
  guess: boolean,
): maplibregl.Marker {
  const lngLat: [number, number] = [pos[0] ?? 0, pos[1] ?? 0];
  if (existing) {
    const el = existing.getElement();
    if (el.textContent !== code) el.textContent = code;
    // MapLibre adds its own classes to a marker; change only ours.
    el.classList.toggle("is-estimate", guess);
    return existing.setLngLat(lngLat);
  }
  const el = document.createElement("div");
  el.className = `endpoint endpoint-${kind}${guess ? " is-estimate" : ""}`;
  el.textContent = code;
  return new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -6] }).setLngLat(lngLat).addTo(map);
}

function airportCard(p: Record<string, unknown>): HTMLElement {
  const root = document.createElement("div");
  const code = document.createElement("p");
  code.className = "airport-code";
  code.textContent = String(p.code ?? "");
  const icao = document.createElement("span");
  icao.textContent = String(p.icao ?? "");
  code.append(" ", icao);
  const name = document.createElement("p");
  name.textContent = String(p.name ?? "");
  const meta = document.createElement("p");
  meta.className = "airport-meta";
  const elev = typeof p.elev === "number" ? `${p.elev.toLocaleString("en-US")} ft elevation` : "";
  meta.textContent = [p.city, elev].filter(Boolean).join(" · ");
  root.append(code, name, meta);
  return root;
}
