"use client";

import {
  type CSSProperties,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from "react";
import { playStamp } from "@/design/animate";

export interface StampProps {
  children: ReactNode;
  /** Play the landing (scale 1.6 → .94 → 1) when this stamp mounts. */
  land?: boolean;
  /** Overshoot start scale; pockets use a heavier 1.7 (MOTION.pocket). */
  from?: number;
  rotate?: number;
  /** Ink colour; madder by default. */
  ink?: string;
  className?: string;
}

/** An inked rubber stamp: Plex Mono in a bordered box, multiplied onto paper. */
export function Stamp({
  children,
  land,
  from,
  rotate,
  ink,
  className,
}: StampProps) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (land) playStamp(ref.current, from);
  }, [land, from]);
  const style: CSSProperties = {};
  if (rotate !== undefined)
    (style as Record<string, string>)["--stamp-rotate"] = `${rotate}deg`;
  if (ink) (style as Record<string, string>)["--stamp-ink"] = ink;
  return (
    <span ref={ref} className={`stamp ${className ?? ""}`} style={style}>
      {children}
    </span>
  );
}
