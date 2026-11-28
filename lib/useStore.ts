"use client";

import { useSyncExternalStore } from "react";
import { store } from "@/lib/store";

/** Re-render whenever a poll lands. Returns a counter that changes on every update. */
export function useStoreVersion(): number {
  return useSyncExternalStore(store.subscribe, store.version, () => 0);
}
