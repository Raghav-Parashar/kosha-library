// Copies the ZXing-C++ reader wasm (used by the barcode-detector ponyfill when the browser has no
// native BarcodeDetector) into public/zxing/, so it is served from our own origin, not a CDN.
import { copyFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// pnpm keeps zxing-wasm beside barcode-detector in its store, not in our node_modules.
const detector = realpathSync(
  join(here, "..", "node_modules", "barcode-detector"),
);
const zxing = join(dirname(detector), "zxing-wasm");
const reader = join(zxing, "dist", "reader");
if (!existsSync(join(reader, "zxing_reader.wasm")))
  throw new Error(`zxing_reader.wasm not found under ${reader}`);
const out = join(here, "..", "public", "zxing");
mkdirSync(out, { recursive: true });
copyFileSync(join(reader, "zxing_reader.wasm"), join(out, "zxing_reader.wasm"));
