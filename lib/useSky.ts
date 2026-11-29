"use client";

import { useEffect, useState } from "react";
import { REGION_BOUNDS } from "@/lib/config";
import type { ContrailPayload } from "@/lib/contrails";
import type { IssPass, Orbit } from "@/lib/iss";
import type { SatPayload } from "@/lib/satellite";
import type { IssPayload } from "@/lib/server/iss";

const RETRY_MS = 60_000;

/**
 * Run `load` now and again every `everyMs`. A failure is tried again after a minute,
 * because both sources here are slow now and then and neither is worth an error on screen.
 */
function useRefresh(load: () => Promise<void>, everyMs: number) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const run = () =>
      load().then(
        () => everyMs,
        () => RETRY_MS,
      ).then((wait) => {
        if (!stopped) timer = setTimeout(run, wait);
      });
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // `load` is created once per mount by the hooks below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The contrail forecast, refreshed every half hour. Null until it arrives. */
export function useContrails(): ContrailPayload | null {
  const [data, setData] = useState<ContrailPayload | null>(null);
  useRefresh(async () => {
    const res = await fetch("/api/contrails");
    if (!res.ok) throw new Error(`Forecast: ${res.status}`);
    setData((await res.json()) as ContrailPayload);
  }, 30 * 60_000);
  return data;
}

export type Iss = {
  /** Passes over home in the next five days. */
  passes: IssPass[];
  /** Where the station is, only while it is over the mapped region. [lon, lat] */
  now: [number, number] | null;
};

const REFETCH_MS = 6 * 3600_000;

/** The space station: its passes over home, and its position while it crosses the map. */
export function useIss(): Iss | null {
  const [iss, setIss] = useState<Iss | null>(null);
  const [orbit, setOrbit] = useState<{ lib: typeof import("@/lib/iss"); orbit: Orbit } | null>(null);

  useRefresh(async () => {
    const [res, lib] = await Promise.all([fetch("/api/iss"), import("@/lib/iss")]);
    if (!res.ok) throw new Error(`Orbit: ${res.status}`);
    const body = (await res.json()) as IssPayload;
    setOrbit({ lib, orbit: lib.readOrbit(body.line1, body.line2) });
  }, REFETCH_MS);

  useEffect(() => {
    if (!orbit) return;
    const { lib } = orbit;
    const [w, s, e, n] = REGION_BOUNDS;
    let list = lib.passes(orbit.orbit, Date.now());
    let searched = Date.now();
    const tick = () => {
      const at = Date.now();
      // A pass that has ended drops off the front. Search again every hour, so the list
      // always reaches five days ahead; the search is about 14,000 propagations, some 30 ms.
      if (list[0] && list[0].end < at) list = list.slice(1);
      if (at - searched > 3600_000) {
        list = lib.passes(orbit.orbit, at);
        searched = at;
      }
      const p = lib.groundPoint(orbit.orbit, at);
      const over = p && p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n ? ([p.lon, p.lat] as [number, number]) : null;
      setIss((prev) => (prev && prev.passes === list && prev.now === null && over === null ? prev : { passes: list, now: over }));
    };
    tick();
    const timer = setInterval(tick, 2000);
    return () => clearInterval(timer);
  }, [orbit]);

  return iss;
}

/** When the newest satellite pictures were taken. Asked only while a picture is on the map. */
export function useSatellite(on: boolean): SatPayload | null {
  const [times, setTimes] = useState<SatPayload | null>(null);
  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try {
        const res = await fetch("/api/satellite");
        if (res.ok && !stopped) setTimes((await res.json()) as SatPayload);
      } catch {
        /* Keep the picture already on the map. */
      }
      if (!stopped) timer = setTimeout(run, 5 * 60_000);
    };
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [on]);
  return times;
}
