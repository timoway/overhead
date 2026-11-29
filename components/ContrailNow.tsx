"use client";

import { HOME } from "@/lib/config";
import { LEVELS, bandOf } from "@/lib/contrails";
import { useNow } from "@/lib/hooks";
import { useContrails } from "@/lib/useSky";

const clock = new Intl.DateTimeFormat("en-US", { timeZone: HOME.tz, hour: "numeric", timeZoneName: "short" });
const WORD = { unlikely: "unlikely", possible: "possible", likely: "likely" } as const;

/** The current hour of the forecast, spelled out: how many runs say yes, level by level. */
export function ContrailNow() {
  const data = useContrails();
  const now = useNow(60_000);
  const hour = data?.hours.find((h) => h.t + 3600_000 > now);
  if (!data || !hour) return <p className="page-note">The forecast is loading, or cannot be reached right now.</p>;
  const runs = (share: number) => Math.round(share * data.members);
  return (
    <table className="page-table">
      <caption>
        Over {HOME.short}, <span className="num">{clock.format(hour.t)}</span>: lasting contrails are <b>{WORD[bandOf(hour.any)]}</b>.
      </caption>
      <thead>
        <tr>
          <th scope="col">Height</th>
          <th scope="col">Runs that say “lasting”</th>
        </tr>
      </thead>
      <tbody>
        {LEVELS.map((level, i) => (
          <tr key={level.hPa}>
            <th scope="row">
              FL{level.fl} <span>about {(level.fl * 100).toLocaleString("en-US")} ft</span>
            </th>
            <td className="num">
              {runs(hour.p[i] ?? 0)} of {data.members}
            </td>
          </tr>
        ))}
        <tr>
          <th scope="row">At any of the three</th>
          <td className="num">
            {runs(hour.any)} of {data.members}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
