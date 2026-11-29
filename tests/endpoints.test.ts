import assert from "node:assert/strict";
import { test } from "node:test";
import { fit, likelyDestination, resolveEnds, seenLanding, seenOrigin, type Field } from "../lib/endpoints.ts";
import type { FlightRoute, TrailPoint } from "../lib/types.ts";

const SRQ: Field = { code: "SRQ", name: "Sarasota Bradenton", lat: 27.3954, lon: -82.5544, elev: 30, size: 3, airline: true };
const TPA: Field = { code: "TPA", name: "Tampa", lat: 27.9755, lon: -82.5332, elev: 26, size: 3, airline: true };
const VNC: Field = { code: "VNC", name: "Venice Municipal", lat: 27.0716, lon: -82.4403, elev: 18, size: 1 };
const FIELDS = [SRQ, TPA, VNC];
const GROUND = -1;

/** A track point `min` minutes in, `nm` north of a field, at `alt` feet. */
const at = (field: Field, min: number, nm: number, alt: number): TrailPoint => [min * 60, field.lat + nm / 60, field.lon, alt];

test("a track that starts on the ground at an airport names the origin and the time it left", () => {
  const trail = [at(SRQ, 0, 0, GROUND), at(SRQ, 1, 0.2, GROUND), at(SRQ, 2, 1.5, 600), at(SRQ, 4, 6, 3000)];
  assert.deepEqual(seenOrigin(trail, FIELDS), { field: SRQ, at: 120, how: "ground" });
});

test("first seen low and climbing beside an airport also counts, and says how it knows", () => {
  const trail = Array.from({ length: 8 }, (_, i) => at(VNC, i, 1 + i * 1.5, 700 + i * 500));
  assert.equal(seenOrigin(trail, FIELDS)?.field.code, "VNC");
  assert.equal(seenOrigin(trail, FIELDS)?.how, "climb");
});

test("first seen in cruise, or low but far from any airport, gives no origin", () => {
  assert.equal(seenOrigin(Array.from({ length: 8 }, (_, i) => at(SRQ, i, 5 + i * 6, 34000)), FIELDS), null);
  assert.equal(seenOrigin(Array.from({ length: 8 }, (_, i) => at(SRQ, i, 14 + i, 900 + i * 300)), FIELDS), null);
});

test("an earlier flight in the same track is not this flight's origin", () => {
  const morning = [at(TPA, 0, 0, GROUND), at(TPA, 2, 2, 1500)];
  const now = Array.from({ length: 8 }, (_, i) => at(SRQ, 90 + i, 1 + i * 2, 800 + i * 600));
  assert.equal(seenOrigin([...morning, ...now], FIELDS)?.field.code, "SRQ");
});

test("descending and pointed at an airport within reach: probably going there", () => {
  // 20 NM north of Tampa at 6,000 ft, heading south, coming down.
  const d = likelyDestination({ lat: TPA.lat + 20 / 60, lon: TPA.lon, alt: 6000, gnd: false, trk: 180, vr: -900 }, FIELDS, true);
  assert.equal(d?.field.code, "TPA");
  assert.equal(d?.phase, "descent");
});

test("low, close and lined up is an approach", () => {
  const d = likelyDestination({ lat: SRQ.lat + 6 / 60, lon: SRQ.lon, alt: 1900, gnd: false, trk: 182, vr: -650 }, FIELDS, true);
  assert.deepEqual([d?.field.code, d?.phase], ["SRQ", "approach"]);
});

test("cruising, climbing, or descending toward nothing: the app says nothing", () => {
  const over = { lat: SRQ.lat + 10 / 60, lon: SRQ.lon, gnd: false, trk: 180 };
  assert.equal(likelyDestination({ ...over, alt: 34000, vr: 0 }, FIELDS, true), null);
  assert.equal(likelyDestination({ ...over, alt: 4000, vr: 1200 }, FIELDS, true), null);
  // Coming down, but headed out over the Gulf.
  assert.equal(likelyDestination({ ...over, alt: 4000, vr: -800, trk: 270 }, FIELDS, true), null);
  // Too high to reach a field 10 NM away at any normal rate.
  assert.equal(likelyDestination({ ...over, alt: 13000, vr: -800 }, FIELDS, true), null);
});

test("an airliner is not sent to a small field, a light aircraft can be", () => {
  const nearVenice = { lat: VNC.lat + 5 / 60, lon: VNC.lon, alt: 1500, gnd: false, trk: 180, vr: -500 };
  assert.equal(likelyDestination(nearVenice, [VNC], true), null);
  assert.equal(likelyDestination(nearVenice, [VNC], false)?.field.code, "VNC");
});

test("on the ground at an airport: it has landed there", () => {
  assert.equal(likelyDestination({ lat: TPA.lat, lon: TPA.lon, alt: 0, gnd: true }, FIELDS, true)?.phase, "landed");
});

/* ---- schedules, and putting the two kinds of knowledge together ---- */

const port = (f: Field) => ({ iata: f.code, name: f.name, lat: f.lat, lon: f.lon });
const ATL = { iata: "ATL", name: "Atlanta", lat: 33.6367, lon: -84.4281 };
const SAN = { iata: "SAN", name: "San Diego", lat: 32.7336, lon: -117.1897 };
const EWR = { iata: "EWR", name: "Newark", lat: 40.6925, lon: -74.1687 };
const leg = (origin: typeof ATL, destination: typeof ATL, source: FlightRoute["source"] = "adsbdb"): FlightRoute => ({ callsign: "TST1", origin, destination, source });

// 60 NM north of Tampa at cruise, heading south.
const inbound = { lat: TPA.lat + 1, lon: TPA.lon, alt: 30000, gnd: false, trk: 175, vr: -200 };

test("a leg fits when the aircraft is near its line and pointed along it", () => {
  assert.ok(fit(leg(ATL, port(TPA)), inbound) !== null);
  assert.equal(fit(leg(SAN, EWR), inbound), null);
  // Near the line but flying the other way.
  assert.equal(fit(leg(port(TPA), ATL), { ...inbound, lat: TPA.lat + 3, trk: 175 }), null);
});

test("of two schedules, the one that fits is used and credited", () => {
  const ends = resolveEnds(inbound, [leg(SAN, EWR, "adsbdb"), leg(ATL, port(TPA), "adsb.lol")], null, null, null);
  assert.deepEqual([ends.from?.kind, ends.from?.place.code, ends.to?.kind, ends.to?.place.code], ["scheduled", "ATL", "scheduled", "TPA"]);
  assert.equal(ends.schedule?.source, "adsb.lol");
  assert.ok(ends.done !== null && ends.done > 0.7);
});

test("a schedule that does not fit is mentioned only when nothing else is known", () => {
  const nothing = resolveEnds(inbound, [leg(SAN, EWR)], null, null, null);
  assert.deepEqual([nothing.from, nothing.to, nothing.rejected?.origin.iata], [null, null, "SAN"]);
  const seen = { field: SRQ, at: 100, how: "ground" as const };
  assert.equal(resolveEnds(inbound, [leg(SAN, EWR)], seen, null, null).rejected, null);
});

test("what the app saw beats the schedule, and the difference is reported", () => {
  const seen = { field: SRQ, at: 100, how: "ground" as const };
  const ends = resolveEnds({ ...inbound, lat: SRQ.lat + 0.6, trk: 0, vr: 1500 }, [leg(port(TPA), ATL)], seen, null, null);
  assert.deepEqual([ends.from?.kind, ends.from?.place.code, ends.to?.place.code, ends.contradicts], ["seen", "SRQ", "ATL", "TPA"]);
});

test("a weak estimate stands alone, draws no bar, and gives way to a schedule that fits", () => {
  const going = { field: TPA, nm: 20, phase: "descent" as const };
  const alone = resolveEnds(inbound, [], null, going, null);
  assert.deepEqual([alone.from, alone.to?.kind, alone.done], [null, "estimated", null]);
  assert.equal(resolveEnds(inbound, [leg(ATL, port(SRQ))], null, going, null).to?.kind, "scheduled");
});

test("an approach to another airport overrules the schedule", () => {
  const low = { lat: SRQ.lat + 0.1, lon: SRQ.lon, alt: 1900, gnd: false, trk: 180, vr: -600 };
  const ends = resolveEnds(low, [leg(ATL, port(TPA))], null, { field: SRQ, nm: 6, phase: "approach" }, null);
  assert.deepEqual([ends.to?.kind, ends.to?.place.code], ["approach", "SRQ"]);
});

test("a landing needs a flight before it; an aircraft that only sat there is just on the ground", () => {
  const flew = [at(TPA, 0, 8, 2500), at(TPA, 3, 2, 600), at(TPA, 5, 0, GROUND), at(TPA, 6, 0, GROUND)];
  assert.equal(seenLanding(flew), 300);
  assert.equal(seenLanding([at(TPA, 0, 0, GROUND), at(TPA, 5, 0, GROUND)]), null);
  const parked = { lat: TPA.lat, lon: TPA.lon, alt: 0, gnd: true };
  const there = { field: TPA, nm: 0, phase: "landed" as const };
  assert.deepEqual([resolveEnds(parked, [], null, there, null).from?.kind, resolveEnds(parked, [], null, there, null).to], ["here", null]);
  const landed = resolveEnds(parked, [], { field: SRQ, at: 1, how: "ground" }, there, 300);
  assert.deepEqual([landed.to?.kind, landed.done], ["landed", 1]);
});

test("out and back under the same aircraft: the leg it is pointed along is the one", () => {
  // 20 NM north of Tampa, heading north, on a flight number that lists both directions.
  const leaving = { lat: TPA.lat + 20 / 60, lon: TPA.lon, alt: 9000, gnd: false, trk: 355, vr: 1500 };
  const ends = resolveEnds(leaving, [leg(ATL, port(TPA)), leg(port(TPA), ATL)], null, null, null);
  assert.deepEqual([ends.from?.place.code, ends.to?.place.code], ["TPA", "ATL"]);
});

test("a civil aircraft is not sent to an air force base that lies on the way", () => {
  const MCF: Field = { code: "MCF", name: "MacDill Air Force Base", lat: 27.8493, lon: -82.5212, elev: 14, size: 2 };
  const north = { lat: TPA.lat - 20 / 60, lon: TPA.lon, alt: 6000, gnd: false, trk: 2, vr: -900 };
  assert.equal(likelyDestination(north, [MCF, TPA], false)?.field.code, "TPA");
  assert.equal(likelyDestination({ ...north, mil: true }, [MCF, TPA], false)?.field.code, "MCF");
});

test("an airliner on a downwind leg is going to the airline airport it is passing, not the field beyond", () => {
  const RSW: Field = { code: "RSW", name: "Southwest Florida International", lat: 26.5362, lon: -81.7552, elev: 30, size: 3, airline: true };
  const APF: Field = { code: "APF", name: "Naples Municipal", lat: 26.1526, lon: -81.7753, elev: 8, size: 2 };
  // AAL1248 on Sunday 2026-11-29: 11 NM south-south-east of Venice, down the coast, 37 NM from Fort Myers.
  const down = { lat: 26.87, lon: -82.33, alt: 11475, gnd: false, trk: 152, vr: -1792 };
  assert.equal(likelyDestination(down, [RSW, APF], true)?.field.code, "RSW");
  // A light aircraft on the same line is still read as going where it points.
  assert.equal(likelyDestination(down, [RSW, APF], false)?.field.code, "APF");
  // Close in and lined up, an airliner is going to that field whatever its timetable.
  const final = { lat: APF.lat + 5 / 60, lon: APF.lon, alt: 1600, gnd: false, trk: 180, vr: -700 };
  assert.equal(likelyDestination(final, [RSW, APF], true)?.field.code, "APF");
});
