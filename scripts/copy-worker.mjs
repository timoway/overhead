// MapLibre 6 runs its tile parsing in a separate module worker file.
// Serving it from /public sidesteps any bundler guessing about worker URLs.
import { copyFile, mkdir } from "node:fs/promises";

const from = new URL("../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url);
const to = new URL("../public/maplibre-gl-worker.mjs", import.meta.url);
await mkdir(new URL("../public/", import.meta.url), { recursive: true });
await copyFile(from, to);
