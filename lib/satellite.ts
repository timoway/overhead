import type { RasterLayerSpecification } from "maplibre-gl";

type RasterPaint = NonNullable<RasterLayerSpecification["paint"]>;

/**
 * Satellite pictures for the map, from NASA's open tile service (GIBS). Both come from
 * GOES-East, which takes a new picture every ten minutes; a picture reaches the service
 * one to two hours after it was taken, so it always shows the sky as it was, not as it is.
 */

export const SAT_LAYERS = {
  /** An infrared composite, day and night. Thin ice cloud, which is what a spread contrail is, shows dark. */
  contrails: { id: "GOES-East_ABI_Dust", matrix: "GoogleMapsCompatible_Level7", maxzoom: 7 },
  /** Looks like a photograph by day; at night, infrared cloud over city lights. */
  photo: { id: "GOES-East_ABI_GeoColor", matrix: "GoogleMapsCompatible_Level7", maxzoom: 7 },
} as const;

export type SatKey = keyof typeof SAT_LAYERS;
export const SAT_KEYS = Object.keys(SAT_LAYERS) as SatKey[];

/** When the newest picture of each kind was taken, epoch ms; null when the service has none. */
export type SatPayload = Record<SatKey, number | null>;

export const SAT_ATTRIBUTION =
  '<a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener">NASA GIBS</a>';

/** The tile address for one picture. Naming the time keeps every tile on the map from the same picture. */
export function satTiles(key: SatKey, takenAt: number): string {
  const { id, matrix } = SAT_LAYERS[key];
  const time = new Date(takenAt).toISOString().replace(/\.\d+Z$/, "Z");
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${id}/default/${time}/${matrix}/{z}/{y}/{x}.png`;
}

/**
 * How each picture is drawn on the dusk map. The picture is evidence, not scenery, so it
 * is dimmed and most of its colour is taken out; the bright colours on the map stay
 * reserved for altitude, pink and aqua.
 *
 * The contrail picture keeps some of its colour on purpose. In full grey, thick cloud
 * (red in the original) and thin ice cloud (near black) both come out dark, and the one
 * thing the picture is for can no longer be told apart. At this strength thick cloud is a
 * dull maroon and clear sky a pale lavender, both in the map's own family, and thin ice
 * cloud stays the darkest thing in the frame. The cap on brightness is what keeps the
 * periwinkle and aqua aircraft readable over the palest sky.
 * Past zoom 8 the picture has no more detail to give, so it fades and the base map returns.
 */
const FADE = ["interpolate", ["linear"], ["zoom"], 8, 0.9, 11, 0.55] as unknown as number;

export const SAT_PAINT: Record<SatKey, RasterPaint> = {
  contrails: {
    "raster-saturation": -0.6,
    "raster-contrast": 0.3,
    "raster-brightness-min": 0,
    "raster-brightness-max": 0.55,
    "raster-opacity": FADE,
    "raster-fade-duration": 300,
  },
  photo: {
    // At night the city lights are amber, the colour of an aircraft near the ground; most of it has to go.
    "raster-saturation": -0.6,
    "raster-contrast": 0.1,
    "raster-brightness-min": 0,
    "raster-brightness-max": 0.75,
    "raster-opacity": FADE,
    "raster-fade-duration": 300,
  },
};
