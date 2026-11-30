// Builds public/data/airports.geojson from the public-domain OurAirports list.
// Run with `npm run airports`. The output is committed, so the app never depends on this at runtime.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const SOURCE = "https://davidmegginson.github.io/ourairports-data/airports.csv";
const CACHE = new URL("./.cache/airports.csv", import.meta.url);
const OUT = new URL("../public/data/airports.geojson", import.meta.url);

// Where traffic is shown, a little wider than the cells: every airport a pilot would recognise.
const BOX = { south: 16, north: 43, west: -100, east: -66 };
// Where a followed aircraft can go, a little wider than the map's pan limits: large and medium airports only.
// That is enough to name where an airliner or a jet came from or is going, without the weight of every small field.
const FAR = { south: 4, north: 75, west: -173, east: -47 };
const within = (b, lat, lon) => lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function load() {
  if (existsSync(CACHE)) return readFile(CACHE, "utf8");
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`OurAirports answered ${res.status}`);
  const text = await res.text();
  await mkdir(new URL("./.cache/", import.meta.url), { recursive: true });
  await writeFile(CACHE, text);
  return text;
}

const SIZE = { large_airport: 3, medium_airport: 2, small_airport: 1 };

const [header, ...rows] = parseCsv(await load());
const col = Object.fromEntries(header.map((name, i) => [name, i]));
const features = [];

for (const r of rows) {
  const size = SIZE[r[col.type]];
  if (!size) continue;
  const lat = Number(r[col.latitude_deg]);
  const lon = Number(r[col.longitude_deg]);
  if (!within(BOX, lat, lon) && !(size >= 2 && within(FAR, lat, lon))) continue;

  const iata = r[col.iata_code] || "";
  const icao = r[col.icao_code] || "";
  const gps = r[col.gps_code] || "";
  // Small fields are only useful on this map if a pilot would recognise the identifier.
  if (size === 1 && !iata && !/^[A-Z]{4}$/.test(icao) && !/^K[A-Z0-9]{3}$/.test(gps)) continue;

  const elevation = Number(r[col.elevation_ft]);
  features.push({
    type: "Feature",
    geometry: { type: "Point", coordinates: [Number(lon.toFixed(4)), Number(lat.toFixed(4))] },
    properties: {
      code: iata || (icao.startsWith("K") ? icao.slice(1) : icao) || (gps.startsWith("K") ? gps.slice(1) : gps) || r[col.ident],
      icao: icao || gps || r[col.ident],
      name: r[col.name],
      city: r[col.municipality] || "",
      elev: Number.isFinite(elevation) ? elevation : null,
      size,
      // Airlines fly here on a timetable. An airliner on its way down is most likely going to one of these.
      ...(r[col.scheduled_service] === "yes" ? { airline: 1 } : {}),
    },
  });
}

features.sort((a, b) => b.properties.size - a.properties.size);
await mkdir(new URL("../public/data/", import.meta.url), { recursive: true });
await writeFile(OUT, JSON.stringify({ type: "FeatureCollection", features }));

const count = (n) => features.filter((f) => f.properties.size === n).length;
console.log(`airports.geojson: ${count(3)} large, ${count(2)} medium, ${count(1)} small`);
