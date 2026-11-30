"use client";

import { HOME, WATCH } from "@/lib/config";
import { MISSIONS } from "@/lib/agencies";
import { alertPlace, type WatchAlert } from "@/lib/alerts";
import { titleCase } from "@/lib/format";
import { watchShort } from "@/lib/watch";
import { CloseGlyph } from "./Glyphs";

type Props = {
  alerts: WatchAlert[];
  onShow: (alert: WatchAlert) => void;
  onDismiss: (id: string) => void;
  /** On a phone the alerts sit in the top bar, where there is room for one: the newest, and a count of the rest. */
  single?: boolean;
};

/** Venice time, like every other clock in the app. */
const clock = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric", minute: "2-digit" });

/** Watch alerts, newest on top. Each one stays until it is acted on or dismissed. */
export function Alerts({ alerts, onShow, onDismiss, single = false }: Props) {
  if (!alerts.length) return null;
  return (
    <div className="alerts">
      {(single ? alerts.slice(0, 1) : alerts).map((al) => (
        <section key={al.id} className="banner" role="alert" aria-label={`${WATCH.label} alert`}>
          <i className="pip" aria-hidden="true" />
          <div className="banner-text">
            <p className="banner-title">
              {WATCH.label} · <span>{al.kind === "takeoff" ? "took off" : "in the air"}</span>
            </p>
            <p className="banner-sub num">
              {[al.label, al.desc && titleCase(al.desc), watchShort(al.owner), MISSIONS[al.mission].short, alertPlace(al), clock.format(al.at)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <button type="button" className="btn" onClick={() => onShow(al)}>
            Show
          </button>
          <button type="button" className="icon-btn" onClick={() => onDismiss(al.id)} aria-label={`Dismiss the alert for ${al.label}`}>
            <CloseGlyph />
          </button>
        </section>
      ))}
      {single && alerts.length > 1 && (
        <p className="alerts-more">
          <span className="num">+{alerts.length - 1}</span> more. Each one is in the {WATCH.label} list.
        </p>
      )}
    </div>
  );
}
