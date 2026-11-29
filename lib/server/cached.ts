/**
 * Remember one slow upstream answer per key. Concurrent callers share a single request.
 * When the upstream fails, an old answer is better than none, up to `keepMs`, and the
 * failure itself is remembered for ten minutes so a struggling source is left alone.
 */

const FAILURE_MS = 10 * 60_000;

type Entry = { at: number; value: unknown };
type Failure = { at: number; error: unknown };
const g = globalThis as typeof globalThis & { __overheadCached?: Map<string, Entry> };
const store = (g.__overheadCached ??= new Map<string, Entry>());
const failures = new Map<string, Failure>();
const inflight = new Map<string, Promise<unknown>>();

export const USER_AGENT = "overhead-flight-tracker/0.1 (personal, non-commercial)";

export async function cached<T>(key: string, freshMs: number, keepMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < freshMs) return hit.value as T;
  const stale = () => {
    const old = store.get(key);
    return old && Date.now() - old.at < keepMs ? (old.value as T) : undefined;
  };
  const failed = failures.get(key);
  if (failed && Date.now() - failed.at < FAILURE_MS) {
    const old = stale();
    if (old !== undefined) return old;
    throw failed.error;
  }
  let pending = inflight.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = load()
      .then((value) => {
        store.set(key, { at: Date.now(), value });
        failures.delete(key);
        return value;
      })
      .catch((error: unknown) => {
        failures.set(key, { at: Date.now(), error });
        throw error;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  try {
    return await pending;
  } catch (err) {
    const old = stale();
    if (old !== undefined) return old;
    throw err;
  }
}
