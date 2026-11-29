import type { Shape } from "@/lib/classify";

/**
 * Top-down aircraft silhouettes, drawn for this project on a 32 × 32 grid, nose up.
 * Each is rendered to a small bitmap per altitude band and handed to MapLibre as an image.
 */

const PATHS: Record<Shape, string> = {
  // Twin-engine narrowbody: swept wing, two pods, conventional tail.
  airliner:
    "M16 2.4c1 0 1.7 1.7 1.7 4.2v5.2l10.9 6.9v2.2l-10.9-3.3-.2 6.5 3.7 2.9v1.7l-5.2-1.5-5.2 1.5v-1.7l3.7-2.9-.2-6.5-10.9 3.3v-2.2l10.9-6.9V6.6c0-2.5.7-4.2 1.7-4.2z" +
    "M9.9 12.9h1.7v2.9H9.9zM20.4 12.9h1.7v2.9h-1.7z",
  // Widebody: longer span, four pods, broader fuselage.
  heavy:
    "M16 1.6c1.2 0 2 1.8 2 4.4v5l12.4 7.6v2.4L18 17.6l-.2 7 4.4 3.2v1.8L16 28l-6.2 1.6v-1.8l4.4-3.2-.2-7L1.6 21v-2.4L14 11V6c0-2.6.8-4.4 2-4.4z" +
    "M10.7 11.2h1.7v3h-1.7zM19.6 11.2h1.7v3h-1.7zM6.3 14h1.7v3H6.3zM24 14h1.7v3H24z",
  // Business jet: wing set aft, engines on the rear fuselage, T-tail.
  bizjet:
    "M16 2.6c.9 0 1.4 1.9 1.4 4.3v7.3l9.2 6.6v1.9l-9.2-3v1.4h1.9v4.2h-1.6l3 2.2v1.5L16 27.9 11.3 29v-1.5l3-2.2h-1.6v-4.2h1.9v-1.4l-9.2 3v-1.9l9.2-6.6V6.9c0-2.4.5-4.3 1.4-4.3z",
  // Light piston single: straight wing well forward, slim tail.
  light:
    "M16 3c.9 0 1.3 1 1.3 2.3l.1 4.5 11.6.7v3.2l-11.6.9-.4 9 4 1.1v2.4l-5-.6-5 .6v-2.4l4-1.1-.4-9L3 13.7v-3.2l11.6-.7.1-4.5C14.7 4 15.1 3 16 3z",
  // Helicopter: cabin, tail boom, a rotor drawn as a cross.
  heli:
    "M16 6.6c2.4 0 3.9 2.6 3.9 6.2 0 3-1.1 5.3-3 6l-.2 7.5h2.7v1.7h-6.8v-1.7h2.7l-.2-7.5c-1.9-.7-3-3-3-6 0-3.6 1.5-6.2 3.9-6.2z" +
    "M5.3 3.5l1.2-1.2 20.2 20.2-1.2 1.2zM25.5 2.3l1.2 1.2L6.5 23.7l-1.2-1.2z",
  // Anything else: a plain dart.
  dart: "M16 4l8 23.2-8-4.6-8 4.6z",
};

const SIZE = 32;
const PAD = 3;
const RATIO = 2;

export const ICON_PIXEL_RATIO = RATIO;

export function iconId(shape: Shape, band: number): string {
  return `ac-${shape}-${band}`;
}

/** Draw one icon. `fill` and `outline` may be any CSS colour, including oklch(). */
export function renderIcon(shape: Shape, fill: string, outline: string): ImageData {
  const px = (SIZE + PAD * 2) * RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return new ImageData(px, px);
  ctx.scale(RATIO, RATIO);
  ctx.translate(PAD, PAD);
  const path = new Path2D(PATHS[shape]);
  ctx.lineJoin = "round";
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2.2;
  ctx.stroke(path);
  ctx.fillStyle = fill;
  ctx.fill(path, "nonzero");
  return ctx.getImageData(0, 0, px, px);
}

/** Four corner brackets on a 40 × 40 box. Shared by the map image and the selection marker. */
export const BRACKETS = "M1 10V1h9M30 1h9v9M39 30v9h-9M10 39H1v-9";

/** The brackets as a bitmap, for watched aircraft. The dark casing keeps them readable over a satellite picture. */
export function renderBrackets(color: string, outline: string): ImageData {
  // Two points of margin, so the casing is not cut off at the edge of the bitmap.
  const px = 44 * RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return new ImageData(px, px);
  ctx.scale(RATIO, RATIO);
  ctx.translate(2, 2);
  const path = new Path2D(BRACKETS);
  ctx.lineCap = "square";
  ctx.strokeStyle = outline;
  ctx.lineWidth = 3.6;
  ctx.stroke(path);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke(path);
  return ctx.getImageData(0, 0, px, px);
}

/** The same silhouettes as inline SVG, for the legend and list rows. */
export function iconPath(shape: Shape): string {
  return PATHS[shape];
}
