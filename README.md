# Overhead

A live tactical display of the sky over the US Southeast and around Cuba, centred on Venice, Florida.

**[overhead-pied.vercel.app](https://overhead-pied.vercel.app)**

![Overhead: aircraft over Florida coloured by altitude, with the console on the left](docs/overhead.png)

The aircraft a volunteer receiver network can hear, coloured by altitude and moving in real time. Pick one for its track, its route and the numbers a pilot reads off the panel. On top of that it answers three questions I kept asking:

- **Is that the mosquito control helicopter, and what is it spraying?** A watch list, an alert when one takes off near Sarasota, and what the agency says it applies on that kind of flight.
- **Will today's contrails last?** A forecast of persistent contrails from a 51-member weather ensemble.
- **When is the space station next overhead?** The next pass you can see, and the next pass of any kind. Pick one to draw its ground track on the map; a pass less than three hours away draws itself.

And one way to check the contrail answer: a satellite image under the aircraft, where a contrail that has spread is a thin, straight white line.

No accounts, no API keys, no database, no tracking. It is a personal, non-commercial project; the data licences below allow nothing else. A deployment holds one secret of its own making, to sign the follow links described below.

## What is interesting in here

**It protects the services it depends on.** The position feed is run by volunteers and allows one request a second. Browsers never call it. They ask this app, which sends every upstream call through one queue with a 1.1 second gap, caches each answer for 6 seconds, shares one call between simultaneous viewers and lets the CDN absorb the rest. If the feed fails twice, the server backs off for 30 seconds and up, and bridges the gap from a second source under a budget of 400 requests a day, labelled "Delayed" on screen. A route is looked up only for a callsign the server can see on the air, one lookup at a time, so a visitor cannot make this server send arbitrary requests to someone else's. These limits hold per server instance; the host may run more than one. [`lib/server/feed.ts`](lib/server/feed.ts), [`lib/server/routes.ts`](lib/server/routes.ts)

**Aircraft move between updates.** Positions arrive every few seconds; the map draws several times a second by projecting each aircraft along its last track and speed for at most 25 seconds. The browser and the feed disagree about what time it is, so the offset is the smallest difference seen in the last minute: a cached answer can only make it look larger. [`lib/store.ts`](lib/store.ts)

**One alert per flight, on a signal that drops out.** A spraying helicopter at 200 feet disappears from every receiver for minutes at a time, so a flight is defined by silence: an aircraft is on a new flight when it has not been seen airborne in the area for 20 minutes, or has since sat on the ground for two. "Took off" is claimed only when it was seen on the ground first, or first seen low and climbing; otherwise the alert says "in the air". A gap in coverage longer than 20 minutes will alert twice for one flight. The memory survives a reload, and a background window with alerts on keeps one slow poll going. [`lib/flights.ts`](lib/flights.ts), [`tests/flights.test.ts`](tests/flights.test.ts)

**It says what a spray flight is probably doing, and how it knows.** Nobody publishes which product is on which aircraft. But the two kinds of treatment do not overlap: larvicide goes onto standing water from a helicopter in daylight, and adulticide is sprayed as a mist after sunset, when adult mosquitoes fly. So the app reads the Sun's height where the aircraft is and the kind of aircraft, says "probably", quotes what that agency itself lists for such a flight, and links the agency's own notice for today. A fixed-wing aircraft in daylight gets "purpose not clear". [`lib/mission.ts`](lib/mission.ts), [`lib/agencies.ts`](lib/agencies.ts)

**A contrail forecast that says how sure it is.** A contrail forms when the exhaust mixes through liquid saturation (the Schmidt-Appleman criterion) and lasts when the air is supersaturated over ice. Both tests run on temperature and humidity at three cruise levels for each of the 51 members of the ECMWF ensemble; the share of members that find a lasting contrail at any level is the chance. The model is pinned on purpose: the provider's default blend switches to models that report humidity over liquid water, which reads 30 to 40 points lower at these temperatures and would almost never show a contrail day. A [2025 study of ECMWF forecasts](https://acp.copernicus.org/articles/25/18051/2025/) found that a 97 % humidity threshold catches about 60 % of real cases with about 55 % precision, so the screen says "read this like a chance of rain". The app explains the method in plain words, with a diagram drawn from the same functions, at [/contrails](https://overhead-pied.vercel.app/contrails). [`lib/contrails.ts`](lib/contrails.ts), [`tests/contrails.test.ts`](tests/contrails.test.ts)

**The satellite image says how old it is.** GOES-East pictures reach NASA's open tile service about an hour after they are taken, and the aircraft drawn on top are live. So the app asks the service which pictures it holds, takes the newest one whose tiles around home all exist (the service lists a picture before its tiles are there), names that picture in every tile address (one frame is one image), and keeps a caption on the map: "1 h 3 min behind the aircraft". The service also answers 404 on the first request for some tiles and serves them a moment later, so the map asks once more before it leaves a hole. There were two views at first. The second was an infrared composite that singles out thin ice cloud in false colour; it took a colour key to read, so it went, and the plain cloud image stayed. [`lib/satellite.ts`](lib/satellite.ts), [`lib/server/satellite.ts`](lib/server/satellite.ts)

**The space station is worked out, not looked up.** The server fetches the station's orbital elements a few times a day. The browser propagates them with SGP4 to find every pass over home for five days, the ground track of each, and whether it is visible: for at least 30 seconds of the pass the sky must be past civil twilight and the station still in sunlight. On 2026-11-28 the computed position was within 0.03 degrees of an independent tracker ([wheretheiss.at](https://wheretheiss.at/)). [`lib/iss.ts`](lib/iss.ts), [`lib/sun.ts`](lib/sun.ts)

**One aircraft can be followed off the map's own ground.** Traffic is shown over the Southeast and around Cuba: eight circles, polled in turn. Select an aircraft there and it stays followed when it leaves, to the far coast if that is where it goes. Out there the server looks it up by address, as one small request. That route could become a way to look up any aircraft in the world through this server, so it asks for a token. The server signs one for an aircraft only while it can see that aircraft in a circle, and puts it in the link, so a reload, a phone or a shared link goes on following. A signed token works on any server instance; a memory of "seen before" would not. Three aircraft at a time, each asked at most every ten seconds, primary feed only. The followed aircraft keeps its whole track, and the app stops asking after half an hour of silence and says so. [`lib/server/follow.ts`](lib/server/follow.ts), [`lib/server/feed.ts`](lib/server/feed.ts), [`tests/follow.test.ts`](tests/follow.test.ts)

**Military aircraft are shown past the edge of the map's own ground.** All traffic comes from circles of 250 NM, eight of them now: six over the Southeast and two over Cuba, from the Yucatán Channel to the Windward Passage. Beyond those, the feed has one list of every aircraft it marks as military. The server asks for it at most every ten seconds, only while a viewer has the Military chip on, and keeps what is over the Gulf, the Caribbean and the western Atlantic. The console lists the ones airborne between Tampa Bay and the sea south of Cuba, tankers and patrol aircraft first, each with the water it is over, and one button puts Tampa Bay to Jamaica on the map (so does `?view=cuba` in the link). Receivers are few out there, so a military position is kept for three minutes and drawn faint once it is a minute old. [`lib/military.ts`](lib/military.ts), [`lib/server/feed.ts`](lib/server/feed.ts), [`tests/military.test.ts`](tests/military.test.ts)

**Each end of a flight says how the app knows it.** A route is a flight number looked up in a schedule, and schedules go stale: on a sample of 24 live flights, one volunteer schedule gave a leg the aircraft was actually on for 5, and two schedules together for 17. So the app asks both, takes every leg (one source knows multi-stop flight numbers), and keeps the leg the aircraft is near and pointed along, re-checked on every update. Then it adds what it saw itself. A track that begins on the ground at an airport, or low and climbing beside one, names the origin as *seen*, with the time. An aircraft that is descending and pointed at an airport within reach gets a destination that is *estimated*, drawn dotted and hollow until it is low, close and lined up. An airliner is held to airports with airline service until it is close in: an arrival on a downwind leg points at the small field beyond its airport, and that field is not where it is going. What was seen beats what was scheduled, and a guess never displaces a schedule that fits. [`lib/endpoints.ts`](lib/endpoints.ts), [`tests/endpoints.test.ts`](tests/endpoints.test.ts)

**The design has rules.** One dark theme. Pink means "look here": alerts, home, the line to the destination. Aqua means "this is working": live, focus, switched on. Selection is white brackets, so it never competes with the altitude colours, which run gold to aqua like the sky at dusk. A layer that is switched on (a filter, a station pass, system alerts) carries a small aqua square. A watched aircraft carries a pink diamond, and keeps it in its tag when it is selected. Every colour is an OKLCH token in [`tokens.css`](tokens.css); the map style, the aircraft icons and the charts are all generated from those tokens at runtime. Body text passes WCAG AA. Aircraft, search and every control work from the keyboard (airport cards need a pointer), and the layout is tested from 320 px up. On a phone the alert sits inside the top bar, and the list and the detail sheet take turns, so neither covers the other.

## How it fits together

```
browser                              this app (Next.js on Vercel)              outside
───────                              ────────────────────────────              ───────
poller ── /api/cells/[id] ─────────▶ queue · cache · fallback ───────────────▶ adsb.fi, adsb.lol
       ── /api/mil ────────────────▶ the military list, cut to the Gulf and Caribbean ▶ adsb.fi
store (dead reckoning, trails)       /api/route/[callsign] ── one at a time ─▶ adsbdb, adsb.lol
MapLibre draw loop                   /api/trail/[hex] ── memory; at home ────▶ OpenSky
alerts (one per flight)              /api/contrails ── physics × 51 members ─▶ Open-Meteo (ECMWF)
SGP4 passes ◀── /api/iss ─────────── orbital elements, cached 6 h ───────────▶ CelesTrak
satellite tiles (direct) ◀─ /api/satellite ── which picture is newest ───────▶ NASA GIBS
```

```
app/api/            seven small routes; each validates its input and sets its own cache headers
app/contrails/      the page that explains the contrail outlook
components/         Tracker (state), MapView (MapLibre), Console, DetailPanel, Sky, Alerts, Search
lib/                config, geometry, altitude ramp, icons, map style, store, poller, alerts and
                    the flight rule, contrail physics, space station passes, the watch list
lib/server/         the only server code that calls outside services
                    (the browser itself loads only map tiles and glyphs from OpenFreeMap,
                    and satellite tiles from NASA GIBS)
tests/              contrail physics, flight and mission rules, origins and destinations, tracks, sun, geometry
tokens.css          every colour and face, and the type and spacing scale
```

## Run it

Node 22.18 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:4317.

A deployment needs one environment variable, `FOLLOW_SECRET`: any long random string. It signs the follow links. Without it the app still runs and follows nothing outside the Southeast; the server log says so. On your own machine `npm run dev` and `npm start` make one at start-up.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 4317 |
| `npm run build` then `npm start` | Production build, same port |
| `npm test` | Unit tests: contrail physics, flight and mission rules, origins and destinations, tracks, sun geometry, distances |
| `npm run typecheck` | TypeScript, strict, no emit |
| `npm run airports` | Rebuild `public/data/airports.geojson` from OurAirports |
| `npm run watchlist` | Rebuild `lib/watchFleet.ts` from the open aircraft database |

To make it about somewhere else, start in `lib/config.ts`: the home point and its time zone, the feed circles, the military box, the range rings, the pan limits and the alert area. Then rebuild the airports for your region, and edit the district list in `scripts/build-watchlist.mjs` if you want a watch list of your own.

## Where the data comes from

| What | Source | Terms that matter |
| --- | --- | --- |
| Aircraft positions | [adsb.fi](https://adsb.fi/) open data API | Personal, non-commercial use. Credit and a link. One request per second, shared by the circles, the military list and up to three followed aircraft. |
| Fallback positions | [adsb.lol](https://adsb.lol/) | Used only when adsb.fi fails, under a budget of 400 requests a day per server instance. |
| Scheduled routes | [adsbdb](https://www.adsbdb.com/) and the [adsb.lol route data](https://github.com/adsblol/vrs-standing-data) (CC0) | Looked up only for the aircraft you select, and only for a callsign the server can see on the air. |
| Earlier track of a selected flight | [OpenSky Network](https://opensky-network.org/) live track | Non-commercial use, with credit. Anonymous, about a hundred tracks a day: one request per aircraft per ten minutes, and only for an aircraft the server can see on the air. OpenSky does not answer cloud hosts, so this works on a server at home and not on the public deployment. |
| Upper-air forecast | [Open-Meteo](https://open-meteo.com/) ensemble API, ECMWF IFS | Non-commercial use, CC BY 4.0. One request every three hours per server instance. |
| Space station orbit | [CelesTrak](https://celestrak.org/) | One request every six hours per server instance; a failure is not retried for ten minutes. |
| Satellite images | [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) (GOES-East) | Free and open. Credit on the map while the layer is on. |
| Base map | [OpenFreeMap](https://openfreemap.org/) vector tiles, © OpenMapTiles, © OpenStreetMap contributors | Attribution on the map. |
| Airports | [OurAirports](https://ourairports.com/) | Public domain. Baked into the repo: every recognisable field over the Southeast, and large and medium airports across North America for a followed flight. |
| Watch list owners | FAA registry, by way of [tar1090-db](https://github.com/wiedehopf/tar1090-db) | Public record. Baked into the repo. |
| Spray products and notices | Each mosquito control agency's own pages | Quoted in `lib/agencies.ts`, with a link to each agency's notice page. |

The contrail tests follow Schumann (1996) and Ponater et al. (2002), with saturation pressures from Murphy and Koop (2005). The formulas and constants are the ones [pycontrails](https://github.com/contrailcirrus/pycontrails) uses; the unit tests hold the code to formation thresholds computed independently.

Positions come from hobbyists with antennas. Coverage is good over land and thin over open water, and an aircraft below the horizon of every receiver simply disappears.

## Known limits

- **Traffic is the Southeast and Cuba only.** The map pans across North America, but aircraft show only inside the eight circles, and a note on the map says so. Military aircraft also show across the Gulf and the Caribbean.
- **A military flight that does not broadcast is not here.** Many do not on an operation, and few receivers hear the water around Cuba. What shows is what volunteers' antennas picked up; an empty sea is not an empty sky. The job named beside an aircraft comes from its type alone. Only the selected aircraft is followed beyond them, and only while a tab is open and awake: a phone suspends a hidden tab, and the track then has a dotted stretch.
- **Track history is what someone watched, unless OpenSky can be asked.** The browser and each server instance keep under an hour per aircraft, in memory, and nothing is written to disk. So a track starts when a viewer opens the app. Run on an ordinary connection (`npm start` at home), the server also asks the OpenSky Network for the selected flight's track since take-off, and the origin is then *seen* at the runway. OpenSky drops connections from cloud hosts, Vercel's among them, so the public deployment does not have this. A stretch nobody recorded is drawn as a row of pink dots between the positions on either side, on the map and in the altitude chart, never as a solid line. [`lib/trail.ts`](lib/trail.ts), [`lib/server/history.ts`](lib/server/history.ts), [`tests/trail.test.ts`](tests/trail.test.ts)
- **Alerts need the app open.** A desktop browser window in the background still checks once a minute. There is no push to a closed app, and phone browsers that only allow notifications from a service worker show alerts inside the app only.
- **The watch list is what the registry says, plus what was traced by hand.** It finds aircraft registered to a mosquito control district. Two counties needed more: Hillsborough registers its helicopters to the county commission, and Sarasota hires a contractor, whose three known aircraft were matched to the county's published missions. Another aircraft from that contractor's fleet would be missed.
- **What a flight is spraying is an inference.** It comes from the time of day and the kind of aircraft, with the products each agency listed on 2026-11-28. Only the agency's notice is authoritative.
- **The contrail forecast is one point.** It reads the air over home, not along each flight path, and it cannot tell new contrail cirrus from natural cirrus that is already there.
- **The satellite image is late and coarse.** It is about an hour old and about 1 km a pixel. A new contrail is too thin to show, thick cloud hides the rest, and at night the image is infrared, where thin cloud is faint.
- **Origins and destinations are labelled, not guaranteed.** A scheduled end can still be a stale flight number that happens to fit. A seen origin needs the app or its server to have been watching at take-off. An estimated destination is a guess and says so.
- **Not every aircraft is here.** One that does not broadcast its position, or is out of range of every receiver, does not appear.
- **Times are Venice time**, labelled with the zone, wherever you are.
- **No schedules.** Gates, delays and arrival boards are commercial data.

## Licence

The code is [MIT](LICENSE). The data is not mine to license: each source in the table above has its own terms, and several allow personal, non-commercial use only.

Built with [Claude Code](https://claude.com/claude-code).
