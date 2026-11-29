import type { Metadata } from "next";
import Link from "next/link";
import { ContrailNow } from "@/components/ContrailNow";
import { HOME } from "@/lib/config";
import { LEVELS, RHI_THRESHOLD, eIce, eLiquid, formationLimit, mixingSlope } from "@/lib/contrails";

export const metadata: Metadata = {
  title: "Lasting contrails · Overhead",
  description: "What the contrail outlook in Overhead means and how it is worked out.",
};

/* ------------------------------------------------------------------ */
/* The diagram: drawn from the same functions the forecast uses.       */
/* ------------------------------------------------------------------ */

const HPA = 200;
const T_MIN = -64;
const T_MAX = -36;
const E_MAX = 24;
const K = 273.15;

/** Three parcels of air a jet might fly through at 200 hPa: temperature, and humidity relative to ice. */
const CASES = [
  { n: 1, name: "no contrail", tC: -41, rhi: 1.0, tone: "none" },
  { n: 2, name: "short", tC: -60, rhi: 0.4, tone: "short" },
  { n: 3, name: "lasting", tC: -56, rhi: 1.1, tone: "lasting" },
] as const;

/**
 * The figure is drawn twice, wide and narrow, and the stylesheet shows one of them. A single
 * drawing scaled down to a phone would print its labels at six pixels.
 */
function Diagram({ narrow }: { narrow: boolean }) {
  const W = narrow ? 360 : 640;
  const H = narrow ? 300 : 340;
  const PAD = narrow ? { left: 30, right: 8, top: 12, bottom: 44 } : { left: 46, right: 14, top: 12, bottom: 50 };
  const id = narrow ? "mix-n" : "mix-w";
  const x = (tC: number) => PAD.left + ((tC - T_MIN) / (T_MAX - T_MIN)) * (W - PAD.left - PAD.right);
  const y = (pa: number) => H - PAD.bottom - (pa / E_MAX) * (H - PAD.top - PAD.bottom);
  const curve = (e: (T: number) => number) => {
    let d = "";
    for (let t = T_MIN; t <= T_MAX + 0.01; t += 0.5) d += `${d ? "L" : "M"}${x(t).toFixed(1)} ${y(e(t + K)).toFixed(1)}`;
    return d;
  };
  // The band between the two curves: air that is wet enough for ice to grow, but holds no cloud yet.
  let band = curve(eLiquid);
  for (let t = T_MAX; t >= T_MIN - 0.01; t -= 0.5) band += `L${x(t).toFixed(1)} ${y(eIce(t + K)).toFixed(1)}`;
  band += "Z";
  const mixingLine = (tC: number, rhi: number) => {
    const e0 = rhi * eIce(tC + K);
    const G = mixingSlope(HPA);
    // Follow the exhaust back towards the engine until it leaves the plot.
    const tEnd = Math.min(T_MAX, tC + (E_MAX - e0) / G);
    return { x1: x(tC), y1: y(e0), x2: x(tEnd), y2: y(e0 + G * (tEnd - tC)) };
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-title ${id}-desc`} className={narrow ? "fig-narrow" : "fig-wide"}>
      <title id={`${id}-title`}>Three parcels of air at FL390 and the contrail each one gives</title>
      <desc id={`${id}-desc`}>
        Water vapour against temperature, with the saturation curves over water and over ice. Exhaust mixing into the
        air follows a straight line. A contrail forms if that line crosses the water curve, and it lasts if the air
        itself lies above the ice curve.
      </desc>
      <clipPath id={`${id}-plot`}>
        <rect x={PAD.left} y={PAD.top} width={W - PAD.left - PAD.right} height={H - PAD.top - PAD.bottom} />
      </clipPath>
      <g clipPath={`url(#${id}-plot)`}>
        <path d={band} className="fig-band" />
        <path d={curve(eLiquid)} className="fig-curve" />
        <path d={curve(eIce)} className="fig-curve fig-curve-ice" />
      </g>
      <path d={`M${PAD.left} ${PAD.top}V${H - PAD.bottom}H${W - PAD.right}`} className="fig-axis" />
      {[-60, -50, -40].map((t) => (
        <text key={t} x={x(t)} y={H - PAD.bottom + 16} className="fig-tick" textAnchor="middle">
          {t} °C
        </text>
      ))}
      <text x={(PAD.left + W - PAD.right) / 2} y={H - 6} className="fig-tick" textAnchor="middle">
        air temperature
      </text>
      {[0, 10].map((e) => (
        <text key={e} x={PAD.left - 8} y={y(e) + 4} className="fig-tick" textAnchor="end">
          {e}
        </text>
      ))}
      <text x={PAD.left - 8} y={PAD.top + 4} className="fig-tick" textAnchor="end">
        Pa
      </text>
      {/* A key in the empty corner, under both curves. */}
      <path d={`M${x(narrow ? -49.5 : -47.5)} ${y(4.4)}H${x(narrow ? -46.5 : -45.5)}`} className="fig-curve" />
      <text x={x(narrow ? -46 : -45)} y={y(4.4) + 4} className="fig-label">
        {narrow ? "over water" : "saturated over water"}
      </text>
      <path d={`M${x(narrow ? -49.5 : -47.5)} ${y(2.2)}H${x(narrow ? -46.5 : -45.5)}`} className="fig-curve fig-curve-ice" />
      <text x={x(narrow ? -46 : -45)} y={y(2.2) + 4} className="fig-label">
        {narrow ? "over ice" : "saturated over ice"}
      </text>
      {CASES.map((c) => {
        const l = mixingLine(c.tC, c.rhi);
        return (
          <g key={c.n} className={`fig-case fig-${c.tone}`}>
            <line {...l} />
            <circle cx={l.x1} cy={l.y1} r="4.5" />
            <text x={l.x1 - 10} y={l.y1 - 9} textAnchor="end">
              {narrow ? c.n : `${c.n} ${c.name}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const limitC = (hPa: number) => (formationLimit(hPa) - K).toFixed(0);

export default function ContrailsPage() {
  return (
    <main className="page">
      <header className="page-head">
        <Link href="/" className="wordmark">
          Overhead
        </Link>
        <Link href="/" className="btn page-back">
          <span aria-hidden="true">←</span> Back to the map
        </Link>
      </header>
      <div className="horizon" aria-hidden="true" />

      <article className="page-body">
        <h1>Lasting contrails</h1>
        <p className="page-lede">
          A contrail is a cloud that an aircraft makes. Most are gone in a minute. On some days they last for hours and
          spread into a thin sheet of cloud. The outlook on the map says which kind of day it is over {HOME.short}. This
          page explains what it means and how it is worked out.
        </p>

        <h2>How to read it</h2>
        <dl className="page-terms">
          <div>
            <dt>Unlikely, possible, likely</dt>
            <dd>
              The chance that a jet at cruise height leaves a contrail that lasts, at the best hour of that day. Under 20
              % is unlikely, 20 to 60 % is possible, more than that is likely.
            </dd>
          </div>
          <div>
            <dt>The hours</dt>
            <dd>The first and last hour of the day that reach that chance. The hours between them can dip below it.</dd>
          </div>
          <div>
            <dt>FL390</dt>
            <dd>
              A flight level: height in hundreds of feet. FL390 is about 39,000 ft. It names the heights where the
              contrails would last. Aircraft above or below leave none, or short ones.
            </dd>
          </div>
          <div>
            <dt>The strip</dt>
            <dd>One bar for each of the next 48 hours. A taller, brighter bar is a higher chance.</dd>
          </div>
          <div>
            <dt>The aircraft count</dt>
            <dd>
              How many aircraft within 100 NM are at those heights now. Humid air makes no contrail until something flies
              through it.
            </dd>
          </div>
        </dl>

        <h2>Two things must be true</h2>
        <h3>1. The contrail must form</h3>
        <p>
          Jet exhaust is hot and wet. Behind the engine it mixes with the cold air and cools. If the mixture passes
          through the point where water condenses, droplets form and freeze at once. That happens only when the air is
          cold enough, and the limit depends on height:
        </p>
        <ul className="page-limits num">
          {LEVELS.map((l) => (
            <li key={l.hPa}>
              FL{l.fl} <span>{limitC(l.hPa)} °C or colder</span>
            </li>
          ))}
        </ul>
        <p>
          Those limits are for humid air. Drier air must be colder still. This rule is the Schmidt-Appleman criterion.
          Over Florida the lower two levels are often too warm, so most of the answer comes from FL390.
        </p>

        <h3>2. The contrail must last</h3>
        <p>
          The new ice crystals survive only if the air around them holds more water vapour than ice can take up. Such
          air looks clear. It has no cloud because the vapour has had nothing to freeze onto. A contrail gives it
          something. The crystals then grow on water from the air, and the wind spreads the line into a sheet. In drier
          air the crystals turn back to vapour, and you see a short white line that follows the aircraft.
        </p>

        <figure className="page-figure">
          <Diagram narrow={false} />
          <Diagram narrow />
          <figcaption>
            Water vapour (pascals) against temperature at FL390. Each dot is the air a jet flies through; each line is
            its exhaust mixing into that air. <b>1</b> is too warm: the line never reaches the water curve, so nothing
            forms. <b>2</b> is cold but dry: a contrail forms, then fades, because the dot lies under the ice curve.{" "}
            <b>3</b> is cold and lies above the ice curve: the contrail forms and lasts. The shaded band is air that is
            clear but ready to grow ice.
          </figcaption>
        </figure>

        <h2>How the chance is made</h2>
        <ol className="page-steps">
          <li>
            The weather comes from the ECMWF ensemble: 51 runs of one forecast model, each started from slightly
            different conditions. Where the runs agree, the forecast is firm. Open-Meteo supplies it, for the point over{" "}
            {HOME.short}, hour by hour for three days.
          </li>
          <li>
            For every hour, every run and three heights (FL300, FL340 and FL390), the app applies both tests to the
            forecast temperature and humidity.
          </li>
          <li>The chance for the hour is the share of the 51 runs in which at least one height passes both tests.</li>
          <li>The word for the day comes from its highest hour.</li>
        </ol>
        <p>
          One detail matters. Forecast models run a little dry in exactly these layers, so the humidity test passes at{" "}
          {Math.round(RHI_THRESHOLD * 100)} % of ice saturation and not at 100 %. That figure comes from a published
          comparison of ECMWF forecasts with measurements.
        </p>

        <h2>The forecast for this hour</h2>
        <ContrailNow />

        <h2>Check it against the sky</h2>
        <p>
          The map can show a satellite image under the aircraft. In the list, under Show, switch on <b>Cloud image</b>.
        </p>
        <ul className="page-list">
          <li>
            <b>In daylight, a contrail is a thin, straight white line.</b> Nothing else in the sky is ruled like
            that. Where several cross, aircraft are flying through a layer that makes them last.
          </li>
          <li>
            <b>The image is about an hour behind the aircraft drawn on it.</b> The aircraft that made a line has gone,
            and the wind has moved the line.
          </li>
          <li>
            <b>A new contrail is narrower than one pixel.</b> Only contrails that have lasted half an hour or more
            show. So “likely” in the forecast and nothing in the image can both be right.
          </li>
          <li>
            <b>Thick cloud hides them.</b> On an overcast day there is nothing to see, whatever the forecast says.
          </li>
          <li>
            <b>At night the image is infrared.</b> Thin cloud is faint in it, and the bright points are city lights.
          </li>
        </ul>

        <h2>What it cannot tell you</h2>
        <ul className="page-list">
          <li>
            <b>It is right about half the time at one spot.</b> A{" "}
            <a href="https://acp.copernicus.org/articles/25/18051/2025/">2025 study</a> found that this kind of test
            catches about 60 % of real cases, and about 55 % of its alarms are real. Read it like a chance of rain.
          </li>
          <li>
            <b>It reads one point.</b> The air 100 miles away can be different, and aircraft there are counted in the
            traffic line all the same.
          </li>
          <li>
            <b>It cannot say how thick.</b> The forecast humidity stops at 100 %, so slightly and strongly humid air
            look the same.
          </li>
          <li>
            <b>The satellite image is a check on the forecast, not a part of it.</b> The chance comes from the weather
            model alone.
          </li>
          <li>
            <b>It cannot see cloud that is already there.</b> A layer humid enough for lasting contrails may already
            hold natural cirrus.
          </li>
          <li>
            <b>The heights are coarse.</b> The three levels are about 4,000 ft apart, and a humid layer can be thinner
            than that.
          </li>
        </ul>

        <h2>Sources</h2>
        <ul className="page-list page-sources">
          <li>Schumann, U. (1996). On conditions for contrail formation from aircraft exhausts. Meteorologische Zeitschrift.</li>
          <li>Ponater, M., Marquart, S. and Sausen, R. (2002). Contrails in a comprehensive global climate model. Journal of Geophysical Research.</li>
          <li>Murphy, D. M. and Koop, T. (2005). Review of the vapour pressures of ice and supercooled water for atmospheric applications. Quarterly Journal of the Royal Meteorological Society.</li>
          <li>
            <a href="https://github.com/contrailcirrus/pycontrails">pycontrails</a>, the open-source library whose
            formulas and constants this follows.
          </li>
          <li>
            <a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>, from the ECMWF IFS ensemble.
          </li>
          <li>
            Satellite images from <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api">NASA GIBS</a>,
            taken by GOES-East.
          </li>
          <li>
            The code: <a href="https://github.com/timoway/overhead/blob/main/lib/contrails.ts">lib/contrails.ts</a> and
            its <a href="https://github.com/timoway/overhead/blob/main/tests/contrails.test.ts">tests</a>.
          </li>
        </ul>

        <p className="page-end">
          <Link href="/" className="btn page-back">
            <span aria-hidden="true">←</span> Back to the map
          </Link>
        </p>
      </article>
    </main>
  );
}
