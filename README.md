# Overhead

A live chart of the aircraft over the US Southeast, centred on Venice, Florida.

Open it and you see every aircraft the volunteer receiver network can hear: where it is, how high, which way it is pointed. Pick one and you get its track, its scheduled route when there is one, and the numbers a pilot would read off the panel.

This is a personal, non-commercial project. The data licences below do not allow anything else.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:4317.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 4317 |
| `npm run build` then `npm start` | Production build, same port |
| `npm run typecheck` | TypeScript, no emit |
| `npm run airports` | Rebuild `public/data/airports.geojson` from OurAirports |

No accounts, keys or environment variables are needed.

## Live copy

https://overhead-pied.vercel.app (Vercel project `overhead`, team `timoways-projects`). adsb.fi answers from Vercel's network; checked Saturday 2026-11-28.

The project is not connected to GitHub, so a push does not deploy. To publish the current folder:

```bash
vercel deploy --prod --yes --scope timoways-projects
```

## What you can do

- **Watch.** Aircraft are coloured by altitude and move between updates, using their last reported speed and track.
- **Pick an aircraft.** Click one on the map, in the "Nearest to Venice" list, or search by callsign, tail number or type (press `/`).
- **See where it has been.** The solid line is the track actually observed, coloured by altitude.
- **See where it is going.** Airline flights get their scheduled origin and destination: a dotted line back to the origin, a dashed line on to the destination, and distance flown and to go.
- **Follow it.** "Follow" keeps the map on the aircraft. Drag the map to stop.
- **Share it.** The address bar always holds the current view and selection. "Copy link" copies it.
- **Filter.** Airliners, private, helicopters, military, on the ground.
- **Day and night.** The button with the moon switches the chart. Your choice is remembered.

## Where the data comes from

| What | Source | Terms that matter |
| --- | --- | --- |
| Aircraft positions | [adsb.fi](https://adsb.fi/) open data API | Personal, non-commercial use. Credit and a link are required. One request per second. |
| Fallback positions | [adsb.lol](https://adsb.lol/) | Used only when adsb.fi fails. A few hundred requests a day. |
| Scheduled routes | [adsbdb](https://www.adsbdb.com/) | Looked up only for the aircraft you select. |
| Base map | [OpenFreeMap](https://openfreemap.org/) vector tiles, OpenMapTiles schema, © OpenStreetMap contributors | Attribution shown on the map. |
| Airports | [OurAirports](https://ourairports.com/) | Public domain. Baked into the repo by `npm run airports`. |

Positions come from hobbyists with antennas. Coverage is good over land and thin over open water, and an aircraft that descends below the horizon of every receiver simply disappears.

## How it stays inside the rate limit

The feed answers one question: "which aircraft are within 250 NM of this point?" Six overlapping circles cover the Southeast (`lib/config.ts`).

- The browser asks this app, never the feed. It asks only for the circles that touch the visible map, plus the home circle and the circle holding the selected aircraft, in rotation.
- The server (`lib/server/feed.ts`) puts every upstream call through one queue with a 1.1 second gap, caches each circle for 6 seconds, and shares one upstream call between simultaneous requests.
- Responses carry `s-maxage`, so a CDN in front absorbs extra viewers.

What that costs the feed, per server:

| Situation | Upstream requests |
| --- | --- |
| One viewer, default view (four circles) | One every 2 seconds |
| The same tab, no input for three minutes | One every 6 seconds |
| Tab hidden or laptop asleep | None |
| Many viewers | Never more than one every 1.1 seconds, in practice about one every 1.5 |

If adsb.fi fails twice in a row, the server leaves it alone for 30 seconds, then longer, and bridges the gap with adsb.lol. The bridge is capped at 400 requests a day and its answers are held for 30 seconds, so the page says "Delayed" rather than "Live" while it lasts.

## Routes are a best guess

A route is a lookup of the callsign in a schedule database. Flight numbers get reused, aircraft fly several legs a day, and flights divert. Overhead draws the route only when the aircraft is near the line between the two airports and not pointed away from the destination, and it re-checks on every update. Otherwise it says so and draws nothing. Private flights have no published route; you get the observed track only.

## Make it about somewhere else

Everything local is in `lib/config.ts`: the home point, the six circles, the range rings and the pan limits. Change those and run `npm run airports` if you move outside the Southeast (the bounding box is at the top of `scripts/build-airports.mjs`).

## Layout

```
app/                 page shell, styles, three API routes
  api/cells/[id]     aircraft in one circle
  api/route/[cs]     scheduled route for a callsign
  api/trail/[hex]    recent track the server has seen
components/          Tracker (state), MapView (MapLibre), Console, DetailPanel, Search
lib/                 config, geometry, altitude ramp, icons, map style, browser store, poller
lib/server/          the only code that talks to outside services
tokens.css           every colour, size and face, for both charts
```

## Known limits

- **Track history is short.** The browser and the server each remember about 45 minutes of what they have seen while someone is watching. A track survives a gap in coverage. Nothing is written to disk.
- **Airports are pointer-only.** Aircraft can be reached by keyboard through search and the nearest list; airport details need a click or tap.
- **No schedules.** There are no gates, delays or arrival boards. That data is commercial.
- **Hosting keeps little memory.** On Vercel the server-side track memory is per instance and is lost when an instance is recycled. The browser's own track is unaffected.
- **Some aircraft are not shown by anyone.** Operators can ask to be hidden, and the feed already filters some.
