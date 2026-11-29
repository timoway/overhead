import type { RasterLayerSpecification } from "maplibre-gl";

type RasterPaint = NonNullable<RasterLayerSpecification["paint"]>;

/**
 * A satellite picture for the map, from NASA's open tile service (GIBS): GOES-East "GeoColor",
 * which looks like a photograph by day and shows infrared cloud over city lights at night.
 * The satellite takes a new picture every ten minutes; a picture reaches the service about
 * an hour after it was taken, so it always shows the sky as it was, not as it is.
 *
 * There was a second, infrared view that singles out thin ice cloud in false colour. It took
 * a colour key to read, and the point of the layer is to see contrails at a glance: in this
 * picture a contrail is simply a thin, straight white line.
 */
const LAYER = "GOES-East_ABI_GeoColor";
const MATRIX = "GoogleMapsCompatible_Level7";
/** The picture has no detail past this zoom; MapLibre stretches it beyond. */
export const SAT_MAXZOOM = 7;

/** When the newest picture that can be drawn was taken, epoch ms; null when the service has none. */
export type SatPayload = { takenAt: number | null };

export const SAT_ATTRIBUTION =
  '<a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener">NASA GIBS</a>';

/** Where the service lists the pictures it holds between two moments. */
export function satListing(from: string, to: string): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/${LAYER}/default/${MATRIX}/all/${from}--${to}.xml`;
}

/** The tile address for one picture. Naming the time keeps every tile on the map from the same picture. */
export function satTiles(takenAt: number): string {
  const time = new Date(takenAt).toISOString().replace(/\.\d+Z$/, "Z");
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${LAYER}/default/${time}/${MATRIX}/{z}/{y}/{x}.png`;
}

/**
 * How the picture is drawn on the dusk map. It is evidence, not scenery: most of its colour
 * is taken out and its brightness is capped, so the bright colours on the map stay reserved
 * for altitude, pink and aqua, and a periwinkle aircraft still reads over white cloud. At
 * night the city lights are amber, the colour of an aircraft near the ground, which is the
 * other reason the colour goes. Past zoom 8 the picture has no more detail to give, so it
 * fades and the base map returns.
 */
export const SAT_PAINT: RasterPaint = {
  "raster-saturation": -0.6,
  "raster-contrast": 0.2,
  "raster-brightness-min": 0,
  "raster-brightness-max": 0.75,
  "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.9, 11, 0.55] as unknown as number,
  "raster-fade-duration": 300,
};
