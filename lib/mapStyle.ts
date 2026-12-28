import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { token } from "@/lib/altitude";
import { HOME, MAP_BOUNDS, RANGE_RINGS_NM } from "@/lib/config";
import { circle, destination } from "@/lib/geo";

/**
 * The base map is drawn from OpenFreeMap vector tiles with a style written for this app:
 * a quiet chart that leaves the colour budget to the aircraft.
 * Every colour comes from tokens.css, resolved at runtime.
 */

const TOKENS = [
  "--map-land",
  "--map-wood",
  "--map-water",
  "--map-water-line",
  "--map-road",
  "--map-road-major",
  "--map-boundary",
  "--map-runway",
  "--map-label",
  "--map-label-minor",
  "--map-label-water",
  "--map-halo",
  "--map-grid",
  "--map-ring",
  "--map-airport",
  "--map-orbit",
  "--color-accent",
  "--color-muted",
] as const;

export type Palette = Record<(typeof TOKENS)[number], string>;

export function readPalette(): Palette {
  const out = {} as Palette;
  for (const name of TOKENS) out[name] = token(name);
  return out;
}

const REGULAR = ["Noto Sans Regular"];
const BOLD = ["Noto Sans Bold"];
const NAME = ["coalesce", ["get", "name_en"], ["get", "name:latin"], ["get", "name"]] as unknown as string;

type FC = GeoJSON.FeatureCollection;

function graticule(): FC {
  const [w, s, e, n] = MAP_BOUNDS;
  const features: GeoJSON.Feature[] = [];
  for (let lon = Math.ceil(w); lon <= e; lon++) {
    features.push({
      type: "Feature",
      properties: { major: lon % 5 === 0 ? 1 : 0 },
      geometry: { type: "LineString", coordinates: [[lon, s], [lon, n]] },
    });
  }
  for (let lat = Math.ceil(s); lat <= n; lat++) {
    features.push({
      type: "Feature",
      properties: { major: lat % 5 === 0 ? 1 : 0 },
      geometry: { type: "LineString", coordinates: [[w, lat], [e, lat]] },
    });
  }
  return { type: "FeatureCollection", features };
}

function rings(): FC {
  const features: GeoJSON.Feature[] = [];
  for (const nm of RANGE_RINGS_NM) {
    features.push({
      type: "Feature",
      properties: { kind: "ring", nm },
      geometry: { type: "LineString", coordinates: circle(HOME.lat, HOME.lon, nm) },
    });
    features.push({
      type: "Feature",
      properties: { kind: "label", label: `${nm} NM` },
      geometry: { type: "Point", coordinates: destination(HOME.lat, HOME.lon, 0, nm) },
    });
  }
  features.push({
    type: "Feature",
    properties: { kind: "home", label: HOME.short },
    geometry: { type: "Point", coordinates: [HOME.lon, HOME.lat] },
  });
  return { type: "FeatureCollection", features };
}

const EMPTY: FC = { type: "FeatureCollection", features: [] };

export const AIRCRAFT_LAYERS = ["ac-ground", "ac-air"] as const;
/** The lowest layer that stays on top of a satellite picture. */
export const COAST = "coast";
/** Roads mean nothing over a cloud field, and labels need a wider halo there. */
export const ROAD_LAYERS = ["road-minor", "road-major"] as const;
export const HALO_LAYERS = ["place-town", "place-city", "place-state", "airport-small-label", "airport-medium-label", "airport-large-label", "ac-air"] as const;
/** Image id of the brackets drawn around a watched aircraft. */
export const WATCH_ICON = "ac-watch";
export const AIRPORT_LAYERS = ["airport-large", "airport-medium", "airport-small"] as const;

export function buildStyle(c: Palette): StyleSpecification {
  const label = (
    id: string,
    extra: Partial<LayerSpecification> & { layout?: Record<string, unknown>; paint?: Record<string, unknown> },
  ): LayerSpecification =>
    ({
      id,
      type: "symbol",
      source: "osm",
      ...extra,
      layout: { "text-font": REGULAR, "text-field": NAME, "text-max-width": 8, ...extra.layout },
      paint: {
        "text-color": c["--map-label"],
        "text-halo-color": c["--map-halo"],
        "text-halo-width": 1.4,
        ...extra.paint,
      },
    }) as LayerSpecification;

  const airport = (id: string, size: number, minzoom: number, radius: number, text: number): LayerSpecification[] => [
    {
      id,
      type: "circle",
      source: "airports",
      minzoom,
      filter: ["==", ["get", "size"], size],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], minzoom, radius * 0.7, 11, radius * 1.5],
        "circle-color": c["--map-halo"],
        "circle-stroke-color": c["--map-airport"],
        "circle-stroke-width": size === 3 ? 1.8 : 1.3,
      },
    },
    {
      id: `${id}-label`,
      type: "symbol",
      source: "airports",
      minzoom: minzoom + (size === 3 ? 0.4 : 0.8),
      filter: ["==", ["get", "size"], size],
      layout: {
        "text-field": ["get", "code"],
        "text-font": BOLD,
        "text-size": text,
        "text-letter-spacing": 0.06,
        "text-anchor": "left",
        "text-offset": [0.75, 0],
        "text-optional": true,
        "symbol-sort-key": ["-", 3, ["get", "size"]],
      },
      paint: {
        "text-color": c["--map-airport"],
        "text-halo-color": c["--map-halo"],
        "text-halo-width": 1.6,
      },
    },
  ];

  const layers: LayerSpecification[] = [
    { id: "land", type: "background", paint: { "background-color": c["--map-land"] } },
    {
      id: "wood",
      type: "fill",
      source: "osm",
      "source-layer": "landcover",
      filter: ["in", ["get", "class"], ["literal", ["wood", "grass", "wetland"]]],
      paint: {
        "fill-color": c["--map-wood"],
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.35, 9, 0.7],
      },
    },
    {
      id: "park",
      type: "fill",
      source: "osm",
      "source-layer": "park",
      paint: { "fill-color": c["--map-wood"], "fill-opacity": 0.4 },
    },
    {
      id: "water",
      type: "fill",
      source: "osm",
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"],
      paint: { "fill-color": c["--map-water"] },
    },
    {
      id: "waterway",
      type: "line",
      source: "osm",
      "source-layer": "waterway",
      minzoom: 8,
      paint: {
        "line-color": c["--map-water-line"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 13, 1.6],
      },
    },
    // The coast: one thin line where the land stops. A satellite picture goes directly under it.
    // It is the outline of an empty fill, not a line layer: the sea is a few enormous polygons,
    // and as lines they overflow the map's vertex limit when zoomed far out.
    {
      id: COAST,
      type: "fill",
      source: "osm",
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"],
      paint: { "fill-color": "rgba(0, 0, 0, 0)", "fill-outline-color": c["--map-water-line"] },
    },
    {
      id: "graticule-minor",
      type: "line",
      source: "graticule",
      minzoom: 6.5,
      filter: ["==", ["get", "major"], 0],
      paint: { "line-color": c["--map-grid"], "line-width": 0.5, "line-opacity": 0.55 },
    },
    {
      id: "graticule-major",
      type: "line",
      source: "graticule",
      filter: ["==", ["get", "major"], 1],
      paint: { "line-color": c["--map-grid"], "line-width": 0.8, "line-opacity": 0.8 },
    },
    {
      id: "road-minor",
      type: "line",
      source: "osm",
      "source-layer": "transportation",
      minzoom: 10,
      filter: ["in", ["get", "class"], ["literal", ["secondary", "tertiary", "minor"]]],
      paint: {
        "line-color": c["--map-road"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 13.5, 1.6],
      },
    },
    {
      id: "road-major",
      type: "line",
      source: "osm",
      "source-layer": "transportation",
      minzoom: 5.5,
      filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": [
          "match",
          ["get", "class"],
          "motorway",
          c["--map-road-major"],
          c["--map-road"],
        ],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          5.5,
          ["match", ["get", "class"], "motorway", 0.5, 0.15],
          13.5,
          ["match", ["get", "class"], "motorway", 3, 1.8],
        ],
      },
    },
    {
      id: "apron",
      type: "fill",
      source: "osm",
      "source-layer": "aeroway",
      minzoom: 10,
      filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "class"], "apron"]],
      paint: { "fill-color": c["--map-road"], "fill-opacity": 0.6 },
    },
    {
      id: "taxiway",
      type: "line",
      source: "osm",
      "source-layer": "aeroway",
      minzoom: 11.5,
      filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "class"], "taxiway"]],
      paint: {
        "line-color": c["--map-runway"],
        "line-opacity": 0.5,
        "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 0.5, 13.5, 1.5],
      },
    },
    {
      id: "runway",
      type: "line",
      source: "osm",
      "source-layer": "aeroway",
      minzoom: 8.5,
      filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "class"], "runway"]],
      paint: {
        "line-color": c["--map-runway"],
        "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 8.5, 0.8, 11, 2.2, 13.5, 8],
      },
    },
    {
      id: "boundary-state",
      type: "line",
      source: "osm",
      "source-layer": "boundary",
      filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: {
        "line-color": c["--map-boundary"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.5, 10, 1.1],
        "line-dasharray": [5, 2, 1, 2],
        "line-opacity": 0.7,
      },
    },
    {
      id: "boundary-country",
      type: "line",
      source: "osm",
      "source-layer": "boundary",
      filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": c["--map-boundary"], "line-width": 1.1 },
    },

    // Home: range rings and a small cross.
    {
      id: "ring",
      type: "line",
      source: "rings",
      filter: ["all", ["==", ["get", "kind"], "ring"], ["!=", ["get", "nm"], RANGE_RINGS_NM[1]]],
      paint: { "line-color": c["--map-ring"], "line-width": 1, "line-dasharray": [1, 4] },
    },
    // One ring is solid: the distance a light aircraft covers in about ten minutes.
    {
      id: "ring-near",
      type: "line",
      source: "rings",
      filter: ["all", ["==", ["get", "kind"], "ring"], ["==", ["get", "nm"], RANGE_RINGS_NM[1]]],
      paint: { "line-color": c["--map-ring"], "line-width": 1 },
    },
    {
      id: "ring-label",
      type: "symbol",
      source: "rings",
      minzoom: 6,
      filter: ["==", ["get", "kind"], "label"],
      layout: {
        "text-field": ["get", "label"],
        "text-font": REGULAR,
        "text-size": 10,
        "text-letter-spacing": 0.1,
        "text-anchor": "bottom",
        "text-offset": [0, -0.2],
      },
      paint: { "text-color": c["--map-ring"], "text-halo-color": c["--map-halo"], "text-halo-width": 1.6 },
    },

    // Place names.
    label("water-name", {
      "source-layer": "water_name",
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 9, 13],
        "text-transform": "uppercase",
        "text-letter-spacing": 0.32,
        "text-max-width": 7,
      },
      paint: { "text-color": c["--map-label-water"], "text-halo-width": 0 },
    }),
    label("place-town", {
      "source-layer": "place",
      minzoom: 8,
      filter: ["in", ["get", "class"], ["literal", ["town", "village"]]],
      layout: {
        "text-size": ["interpolate", ["linear"], ["zoom"], 8, 10.5, 13, 13],
        "symbol-sort-key": ["get", "rank"],
      },
      paint: { "text-color": c["--map-label-minor"] },
    }),
    label("place-city", {
      "source-layer": "place",
      filter: [
        "all",
        ["==", ["get", "class"], "city"],
        ["<=", ["get", "rank"], ["interpolate", ["linear"], ["zoom"], 4, 4, 6, 7, 8, 12]],
      ],
      layout: {
        "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10.5, 10, 15],
        "symbol-sort-key": ["get", "rank"],
        "text-padding": 6,
      },
    }),
    label("place-state", {
      "source-layer": "place",
      maxzoom: 7.5,
      filter: ["==", ["get", "class"], "state"],
      layout: {
        "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 7, 13],
        "text-transform": "uppercase",
        "text-letter-spacing": 0.4,
      },
      paint: { "text-color": c["--map-label-minor"] },
    }),

    // Airports, smallest first so the big ones win the label collisions.
    ...airport("airport-small", 1, 9.2, 2.2, 10),
    ...airport("airport-medium", 2, 6.8, 2.8, 10.5),
    ...airport("airport-large", 3, 4, 3.6, 11.5),

    // The space station: the ground track of one pass, dotted, with a time at its highest point.
    {
      id: "iss-track",
      type: "line",
      source: "iss",
      filter: ["==", ["geometry-type"], "LineString"],
      // Round caps on a dash of almost no length draw a row of dots.
      layout: { "line-cap": "round" },
      paint: { "line-color": c["--map-orbit"], "line-width": 2, "line-dasharray": [0.05, 2.8] },
    },
    // The station itself: a dot in a ring, so it cannot be taken for an airport or an aircraft.
    {
      id: "iss-now-ring",
      type: "circle",
      source: "iss",
      filter: ["==", ["get", "now"], 1],
      paint: {
        "circle-radius": 9,
        "circle-color": c["--map-halo"],
        "circle-opacity": 0.6,
        "circle-stroke-color": c["--map-orbit"],
        "circle-stroke-width": 1.2,
      },
    },
    {
      id: "iss-now",
      type: "circle",
      source: "iss",
      filter: ["==", ["get", "now"], 1],
      paint: { "circle-radius": 3, "circle-color": c["--map-orbit"] },
    },
    {
      id: "iss-label",
      type: "symbol",
      source: "iss",
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["get", "label"],
        "text-font": REGULAR,
        "text-size": 10.5,
        "text-letter-spacing": 0.14,
        "text-transform": "uppercase",
        "text-anchor": "left",
        "text-offset": [1.2, 0],
        "text-allow-overlap": true,
      },
      paint: { "text-color": c["--map-orbit"], "text-halo-color": c["--map-halo"], "text-halo-width": 1.8 },
    },

    // The selected flight. The line back to a scheduled origin sits on a dark hairline, so it holds over pale cloud.
    {
      id: "route-behind-casing",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "behind"],
      paint: { "line-color": c["--map-halo"], "line-width": 3.2, "line-opacity": 0.55 },
    },
    {
      id: "route-behind",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "behind"],
      paint: { "line-color": c["--color-muted"], "line-width": 1.2, "line-dasharray": [1, 3], "line-opacity": 0.8 },
    },
    {
      id: "route-ahead",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "ahead"],
      layout: { "line-cap": "butt" },
      paint: { "line-color": c["--color-accent"], "line-width": 1.4, "line-dasharray": [4, 4] },
    },
    // A guessed destination: dots, not dashes, and fainter. Round caps turn the short dashes into dots.
    {
      id: "route-ahead-est",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "ahead-est"],
      layout: { "line-cap": "round" },
      paint: { "line-color": c["--color-accent"], "line-width": 1.8, "line-dasharray": [0.4, 2.6], "line-opacity": 0.8 },
    },
    // A stretch of the track nobody recorded: pink dots, each on a dark dot so the row holds over pale cloud.
    // Pink and dotted is "where this aircraft probably was or will be", behind it and ahead of it.
    // A dash is measured in line widths, so the two rows get one spacing: 5 × 1.32 = 2.2 × 3.
    {
      id: "trail-gap-casing",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "gap"],
      layout: { "line-cap": "round" },
      paint: { "line-color": c["--map-halo"], "line-width": 5, "line-dasharray": [0.02, 1.3] },
    },
    {
      id: "trail-gap",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "gap"],
      layout: { "line-cap": "round" },
      paint: { "line-color": c["--color-accent"], "line-width": 2.2, "line-dasharray": [0.05, 2.95] },
    },
    {
      id: "trail-casing",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "trail"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": c["--map-halo"], "line-width": 6 },
    },
    {
      id: "trail",
      type: "line",
      source: "route",
      filter: ["==", ["get", "kind"], "trail"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 2.6 },
    },

    {
      id: "home-dot",
      type: "circle",
      source: "rings",
      filter: ["==", ["get", "kind"], "home"],
      paint: {
        "circle-radius": 3.2,
        "circle-color": c["--color-accent"],
        "circle-stroke-color": c["--map-halo"],
        "circle-stroke-width": 1.6,
      },
    },

    // Watched aircraft sit inside pink corner brackets, so one is easy to find among a few hundred others.
    // Two layers, because a parked aircraft only has an icon from zoom 8.5.
    ...(["ground", "air"] as const).map(
      (where): LayerSpecification => ({
        id: `ac-watch-${where}`,
        type: "symbol",
        source: "aircraft",
        ...(where === "ground" ? { minzoom: 8.5 } : {}),
        filter: ["all", ["==", ["get", "w"], 1], ["==", ["get", "g"], where === "ground" ? 1 : 0]],
        layout: {
          "icon-image": WATCH_ICON,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 9, 1],
        },
      }),
    ),

    // Aircraft. Parked aircraft only appear once you are close enough to tell them apart.
    {
      id: "ac-ground",
      type: "symbol",
      source: "aircraft",
      minzoom: 8.5,
      filter: ["==", ["get", "g"], 1],
      layout: {
        "icon-image": ["get", "icon"],
        "icon-rotate": ["get", "rot"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 8.5, 0.36, 13, 0.7],
      },
      paint: { "icon-opacity": 0.85 },
    },
    {
      id: "ac-air",
      type: "symbol",
      source: "aircraft",
      filter: ["==", ["get", "g"], 0],
      layout: {
        "icon-image": ["get", "icon"],
        "icon-rotate": ["get", "rot"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.3, 6.5, 0.46, 9, 0.74, 12, 1],
        "symbol-sort-key": ["get", "alt"],
        // Far out, only watched and military aircraft are named.
        "text-field": ["step", ["zoom"], ["case", ["any", ["==", ["get", "w"], 1], ["==", ["get", "m"], 1]], ["get", "label"], ""], 7.6, ["get", "label"]],
        "text-font": REGULAR,
        "text-size": 10.5,
        "text-letter-spacing": 0.04,
        "text-anchor": "top",
        "text-offset": [0, 1.15],
        "text-optional": true,
      },
      paint: {
        // A position more than a minute old is faint: the aircraft was there, and may not be now.
        "icon-opacity": ["case", ["==", ["get", "o"], 1], 0.4, 1],
        "text-opacity": ["case", ["==", ["get", "o"], 1], 0.6, 1],
        "text-color": ["case", ["==", ["get", "w"], 1], c["--color-accent"], c["--map-label"]],
        "text-halo-color": c["--map-halo"],
        "text-halo-width": 1.5,
      },
    },
  ];

  return {
    version: 8,
    name: "Overhead chart",
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      osm: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution:
          '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> · Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      },
      graticule: { type: "geojson", data: graticule() },
      rings: { type: "geojson", data: rings() },
      airports: { type: "geojson", data: "/data/airports.geojson" },
      iss: { type: "geojson", data: EMPTY },
      route: { type: "geojson", data: EMPTY },
      aircraft: { type: "geojson", data: EMPTY },
    },
    layers,
  };
}
