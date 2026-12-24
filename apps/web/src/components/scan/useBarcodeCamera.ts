"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type CameraProblem,
  type Detector,
  makeDetector,
  openCamera,
  stopStream,
} from "./camera";
import { makeLock } from "./isbn";

export type CameraState = "off" | "starting" | "live" | CameraProblem;

const READ_EVERY_MS = 150;
/** A barcode just read is ignored until nothing readable has been in view for this long. */
const AWAY_MS = 900;

/**
 * The phone camera as a barcode scanner. `pick` chooses the wanted value among the codes in a
 * frame; two reads in a row must agree before `onRead` runs, and the same barcode left in view is
 * not read again. While `paused` the camera stays on but nothing is read. The camera stops when
 * the page is hidden or left, even if it was still opening.
 */
export function useBarcodeCamera({
  video,
  formats,
  pick,
  onRead,
  paused,
}: {
  video: RefObject<HTMLVideoElement | null>;
  formats: string[];
  pick: (codes: string[]) => string | null;
  onRead: (value: string) => void;
  paused: boolean;
}) {
  const [camera, setCamera] = useState<CameraState>("off");
  const stream = useRef<MediaStream | null>(null);
  const detector = useRef<Detector | null>(null);
  /** Bumped by every start and stop: a camera that opens after a stop is closed again. */
  const session = useRef(0);
  const now = useRef({ pick, onRead, paused });
  useLayoutEffect(() => {
    now.current = { pick, onRead, paused };
  });

  const release = useCallback(() => {
    session.current++;
    stopStream(stream.current);
    stream.current = null;
  }, []);

  const stop = useCallback(() => {
    release();
    if (video.current) video.current.srcObject = null;
    setCamera("off");
  }, [release, video]);

  useEffect(() => {
    const onHide = () => {
      // Only a camera in use is stopped: a "blocked" message stays readable.
      if (document.visibilityState === "hidden" && stream.current) stop();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      release();
    };
  }, [stop, release]);

  useEffect(() => {
    if (camera !== "live") return;
    let ended = false;
    let timer: ReturnType<typeof setTimeout>;
    const lock = makeLock();
    let handled: string | null = null;
    let emptyFor = 0;
    const tick = async () => {
      const v = video.current;
      const d = detector.current;
      if (!now.current.paused && v && d && v.readyState >= 2) {
        try {
          const codes = await d.detect(v);
          if (ended) return;
          const value = now.current.pick(codes.map((c) => c.rawValue));
          emptyFor = value ? 0 : emptyFor + READ_EVERY_MS;
          if (emptyFor >= AWAY_MS) handled = null;
          const got = lock(value === handled ? null : value);
          if (got && !now.current.paused) {
            handled = got;
            navigator.vibrate?.(30);
            now.current.onRead(got);
          }
        } catch {
          // a frame that can't be read is skipped
        }
      }
      if (!ended) timer = setTimeout(() => void tick(), READ_EVERY_MS);
    };
    void tick();
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, [camera, video]);

  /** Opens the camera; true once it is looking. */
  async function start(): Promise<boolean> {
    if (camera === "starting" || camera === "live") return false;
    const mine = ++session.current;
    setCamera("starting");
    const [cam, det] = await Promise.all([
      openCamera(),
      makeDetector(formats).catch(() => null),
    ]);
    if (mine !== session.current) {
      if (cam.ok) stopStream(cam.stream);
      return false;
    }
    if (!cam.ok) {
      setCamera(cam.problem);
      return false;
    }
    if (!det) {
      stopStream(cam.stream);
      setCamera("failed");
      return false;
    }
    detector.current = det;
    stream.current = cam.stream;
    if (video.current) {
      video.current.srcObject = cam.stream;
      await video.current.play().catch(() => undefined);
    }
    if (mine !== session.current) return false;
    setCamera("live");
    return true;
  }

  return { camera, start, stop };
}
