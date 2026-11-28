import type { SVGProps } from "react";
import type { Shape } from "@/lib/classify";
import { iconPath } from "@/lib/icons";

/** UI glyphs, one stroke weight, drawn on a 16 px grid. */
function Glyph({ children, ...rest }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const PlusGlyph = () => (
  <Glyph>
    <path d="M8 3v10M3 8h10" />
  </Glyph>
);
export const MinusGlyph = () => (
  <Glyph>
    <path d="M3 8h10" />
  </Glyph>
);
export const HomeGlyph = () => (
  <Glyph>
    <circle cx="8" cy="8" r="3.2" />
    <path d="M8 1.5v2.6M8 11.9v2.6M1.5 8h2.6M11.9 8h2.6" />
  </Glyph>
);
export const SunGlyph = () => (
  <Glyph>
    <circle cx="8" cy="8" r="2.8" />
    <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
  </Glyph>
);
export const MoonGlyph = () => (
  <Glyph>
    <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z" />
  </Glyph>
);
export const CloseGlyph = () => (
  <Glyph>
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </Glyph>
);
export const SearchGlyph = () => (
  <Glyph>
    <circle cx="7" cy="7" r="4.2" />
    <path d="M10.2 10.2l3.3 3.3" />
  </Glyph>
);
export const ChevronGlyph = ({ open }: { open: boolean }) => (
  <Glyph style={{ transform: open ? "rotate(180deg)" : undefined }}>
    <path d="M3.5 6l4.5 4.5L12.5 6" />
  </Glyph>
);

/** A small aircraft silhouette, pointed along its track and filled with its altitude colour. */
export function PlaneGlyph({ shape, color, track, size = 18 }: { shape: Shape; color: string; track?: number; size?: number }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      style={{ transform: `rotate(${track ?? 0}deg)`, flex: "none" }}
    >
      <path d={iconPath(shape)} fill={color} stroke="var(--map-icon-outline)" strokeWidth="1.4" strokeLinejoin="round" paintOrder="stroke" />
    </svg>
  );
}
