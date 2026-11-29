"use client";

import { HOME } from "@/lib/config";
import { fmtDuration } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import type { SatKey } from "@/lib/satellite";
import { sunElevation } from "@/lib/sun";
import { CloseGlyph } from "./Glyphs";

export const SAT_NAMES: Record<SatKey, string> = { contrails: "Contrail view", photo: "Cloud view" };

const clock = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const OLD_MIN = 180;
const GONE_MIN = 240;
/** Past this zoom one pixel of the picture is wider than a small town. */
const SOFT_ZOOM = 9.5;

type Props = {
  view: SatKey;
  /** When the picture was taken; undefined while that is being looked up, null when the service has none. */
  takenAt: number | null | undefined;
  zoom: number;
  onOff: () => void;
};

/**
 * Says what the satellite picture is and, above all, how old it is: the aircraft drawn on
 * top of it are live, and the picture is an hour or two behind them.
 */
export function SatCaption({ view, takenAt, zoom, onOff }: Props) {
  const now = useNow(30_000);
  const minutes = takenAt ? Math.max(0, (now - takenAt) / 60_000) : null;
  const missing = takenAt === null || (minutes !== null && minutes > GONE_MIN);
  const old = minutes !== null && minutes > OLD_MIN;

  let key = view === "contrails" ? "Thin ice cloud is the darkest, near black." : "Cloud as the satellite sees it.";
  if (view === "photo" && sunElevation(now, HOME.lat, HOME.lon) < 0) key += " City lights at night.";
  if (zoom > SOFT_ZOOM) key = "Zoom out: one pixel of this image is about 1 km.";

  return (
    <aside
      className="sat-caption"
      aria-label={takenAt && !missing ? `Satellite image from ${clock.format(takenAt)}, about ${fmtDuration(minutes ?? 0)} old` : "Satellite image"}
    >
      <p className="sat-caption-title">
        <span role="status">{SAT_NAMES[view]}</span>
        {takenAt === undefined && " · loading the image"}
        {takenAt && !missing && (
          <>
            {" "}
            · image from <span className="num">{clock.format(takenAt)}</span>
          </>
        )}
      </p>
      <button type="button" className="icon-btn" onClick={onOff} aria-label="Turn the satellite image off">
        <CloseGlyph />
      </button>
      {missing ? (
        <p className="sat-caption-note">No satellite image right now. The layer stays on and retries.</p>
      ) : (
        minutes !== null && (
          <p className={`sat-caption-note${old ? " is-old" : ""}`} aria-hidden="true">
            <b className="num">{fmtDuration(minutes)}</b> behind the aircraft.{" "}
            <span className="sat-caption-key">{old ? "This image is old." : key}</span>
          </p>
        )
      )}
    </aside>
  );
}
