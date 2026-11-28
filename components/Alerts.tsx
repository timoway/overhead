"use client";

import { WATCH } from "@/lib/config";
import { alertPlace, alertTitle, type WatchAlert } from "@/lib/alerts";
import { titleCase } from "@/lib/format";
import { CloseGlyph } from "./Glyphs";

type Props = {
  alerts: WatchAlert[];
  onShow: (alert: WatchAlert) => void;
  onDismiss: (id: string) => void;
};

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** Watch alerts, newest on top. Each one stays until it is acted on or dismissed. */
export function Alerts({ alerts, onShow, onDismiss }: Props) {
  if (!alerts.length) return null;
  return (
    <div className="alerts">
      {alerts.map((al) => (
        <section key={al.id} className="watch-alert" role="alert" aria-label={`${WATCH.label} alert`}>
          <p className="watch-alert-kind">
            {alertTitle(al)} · <time dateTime={new Date(al.at).toISOString()}>{clock.format(al.at)}</time>
          </p>
          <button type="button" className="icon-btn" onClick={() => onDismiss(al.id)} aria-label={`Dismiss the alert for ${al.label}`}>
            <CloseGlyph />
          </button>
          <p className="watch-alert-main">
            <b>{al.label}</b>
            {al.desc && <span>{titleCase(al.desc)}</span>}
          </p>
          <p className="watch-alert-sub">
            {al.owner} · {alertPlace(al)}
          </p>
          <button type="button" className="btn" onClick={() => onShow(al)}>
            Show on map
          </button>
        </section>
      ))}
    </div>
  );
}
