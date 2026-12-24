"use client";

// The phone camera and a barcode reader for it. The browser's own BarcodeDetector is used when it
// reads the wanted formats (Chrome on Android, Safari 17+ on some devices); otherwise the barcode-detector
// ponyfill (ZXing-C++ in WebAssembly) is loaded on demand. Its wasm is served from /zxing/ on our
// own origin (scripts/copy-zxing.mjs), never from a CDN.

export interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

type NativeCtor = {
  new (opts: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

/** A reader for these formats: "ean_13" for ISBNs, Code 128 and Code 39 for library labels. */
export async function makeDetector(formats: string[]): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: NativeCtor })
    .BarcodeDetector;
  if (Native) {
    try {
      const can = await Native.getSupportedFormats();
      if (formats.every((f) => can.includes(f))) return new Native({ formats });
    } catch {
      // fall through to ZXing
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import(
    "barcode-detector/ponyfill"
  );
  prepareZXingModule({
    overrides: {
      locateFile: (path, prefix) =>
        path.endsWith(".wasm") ? `/zxing/${path}` : prefix + path,
    },
  });
  return new BarcodeDetector({
    formats: formats as NonNullable<
      ConstructorParameters<typeof BarcodeDetector>[0]
    >["formats"],
  });
}

export type CameraProblem = "denied" | "missing" | "unsupported" | "failed";

/** The back camera, or why there isn't one. */
export async function openCamera(): Promise<
  { ok: true; stream: MediaStream } | { ok: false; problem: CameraProblem }
> {
  if (!navigator.mediaDevices?.getUserMedia)
    return { ok: false, problem: "unsupported" };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    return { ok: true, stream };
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    if (name === "NotAllowedError" || name === "SecurityError")
      return { ok: false, problem: "denied" };
    if (name === "NotFoundError" || name === "OverconstrainedError")
      return { ok: false, problem: "missing" };
    return { ok: false, problem: "failed" };
  }
}

export const CAMERA_PROBLEM: Record<CameraProblem, string> = {
  denied:
    "The camera is blocked for this site. Allow it in the browser’s site settings, or type the number.",
  missing: "No camera found. Type the number, or use a USB scanner.",
  unsupported:
    "This browser can’t open the camera here (it needs https). Type the number instead.",
  failed: "The camera didn’t start. Type the number, or try again.",
};

export function stopStream(stream: MediaStream | null) {
  for (const t of stream?.getTracks() ?? []) t.stop();
}
