"use client";

import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";
import { MOTION } from "@/design/motion";

// The mark: a K made of a shelf and an open book (DESIGN.md §3).
// Geometry is the reference artifact's `kmInner`, viewBox 0 0 120 120.

export type MarkVariant = "default" | "gilt" | "mono" | "dark";

interface Palette {
  spine: string;
  cover: string;
  band: string;
  page: string;
  ribbon: string;
}

const PALETTES: Record<Exclude<MarkVariant, "gilt" | "mono">, Palette> = {
  // Follows the theme: globals.css swaps --km-* under the reading-lamp dark mode.
  default: {
    spine: "var(--km-spine)",
    cover: "var(--km-cover)",
    band: "#B8913A",
    page: "var(--km-page)",
    ribbon: "#F2A33A",
  },
  dark: {
    spine: "#E9DFC9",
    cover: "#E7CF8A",
    band: "#B8913A",
    page: "#1C1A17",
    ribbon: "#F2A33A",
  },
};

export interface KoshaMarkProps {
  variant?: MarkVariant;
  /** Ink colour for the one-colour variant (stamps, receipts, print). */
  monoColor?: string;
  /**
   * "session" builds once per browser session, "always" builds on every mount
   * (used by the lab's replay), "never" renders the finished mark.
   */
  build?: "session" | "always" | "never";
  size?: number | string;
  className?: string;
  /** Accessible name; omit when the mark sits next to the wordmark. */
  title?: string;
}

export function KoshaMark({
  variant = "default",
  monoColor = "#8E2F2A",
  build = "never",
  size = 48,
  className,
  title,
}: KoshaMarkProps) {
  const gradientId = useId();
  const [play, setPlay] = useState(false);

  useEffect(() => {
    if (build === "never") return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (build === "session") {
      if (sessionStorage.getItem(MOTION.mark.sessionKey)) return;
      sessionStorage.setItem(MOTION.mark.sessionKey, "1");
    }
    setPlay(true);
  }, [build]);

  let p: Palette;
  if (variant === "gilt") {
    const g = `url(#${gradientId})`;
    p = {
      spine: g,
      cover: g,
      band: "#5a4416",
      page: "#123F3D",
      ribbon: "#F2A33A",
    };
  } else if (variant === "mono") {
    p = {
      spine: monoColor,
      cover: monoColor,
      band: monoColor,
      page: "#F4EDE0",
      ribbon: monoColor,
    };
  } else {
    p = PALETTES[variant];
  }

  return (
    <svg
      viewBox="0 0 120 120"
      width={typeof size === "number" ? size : undefined}
      height={typeof size === "number" ? size : undefined}
      style={
        typeof size === "string" ? { width: size, height: size } : undefined
      }
      className={`kosha-mark ${className ?? ""}`}
      data-build={play ? "play" : undefined}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {variant === "gilt" && (
        <defs>
          <linearGradient id={gradientId} x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#7d5d1f" />
            <stop offset=".42" stopColor="#f3e0a2" />
            <stop offset=".58" stopColor="#c9a24a" />
            <stop offset="1" stopColor="#7a5b1e" />
          </linearGradient>
        </defs>
      )}
      <g className="km-spine">
        <rect x="18" y="14" width="26" height="94" rx="2.5" fill={p.spine} />
        <rect x="18" y="24" width="26" height="3.2" fill={p.band} />
        <rect x="18" y="95" width="26" height="3.2" fill={p.band} />
      </g>
      <path d="M47 57 L99 104 L92 111 L43 66 Z" fill={p.cover} />
      <g className="km-pages">
        <path
          d="M51 61.5 L95 42 M51 61.5 L98 61.5 M51 61.5 L95 81"
          stroke={p.page}
          strokeWidth="2.4"
          fill="none"
          strokeLinecap="round"
        />
      </g>
      <g className="km-upper">
        <path d="M47 66 L99 19 L92 12 L43 57 Z" fill={p.cover} />
      </g>
      <path
        className="km-ribbon"
        d="M51 63 L59 63 L61 117 L56 112 L51 117 Z"
        fill={p.ribbon}
      />
    </svg>
  );
}

/**
 * Mark + wordmark lockup: "Kosha" in Caslon Display, कोश beneath.
 * `markSize` is a number (px) or any CSS length, e.g. "clamp(72px, 18vw, 150px)";
 * the wordmark and Hindi line scale from it.
 */
export function KoshaLockup({
  variant = "default",
  build = "never",
  markSize = 40,
  sub = "Library",
  subClassName,
  wordClassName,
  className,
}: {
  variant?: MarkVariant;
  build?: KoshaMarkProps["build"];
  markSize?: number | string;
  sub?: ReactNode;
  /** Extra classes for the sub-line, e.g. "max-sm:hidden" to drop it on phones. */
  subClassName?: string;
  /** Extra classes for the word "Kosha", e.g. "max-sm:sr-only" where only the mark fits. */
  wordClassName?: string;
  className?: string;
}) {
  const giltText = variant === "gilt" ? "gilt" : "";
  const mark = typeof markSize === "number" ? `${markSize}px` : markSize;
  return (
    <span
      className={`inline-flex items-center gap-[calc(var(--mark)*0.08+4px)] ${className ?? ""}`}
      style={{ "--mark": mark } as CSSProperties}
    >
      <KoshaMark variant={variant} build={build} size="var(--mark)" />
      <span className="leading-none">
        <span
          className={`block font-display text-[calc(var(--mark)*0.9)] ${giltText} ${wordClassName ?? ""}`}
        >
          Kosha
        </span>
        <span
          lang="hi"
          // Devanagari matras rise above the em box; gilt (background-clip:text)
          // only paints inside the line box, so give it room.
          className={`block py-[0.12em] text-[max(12px,calc(var(--mark)*0.32))] leading-[1.45] ${giltText} ${subClassName ?? ""}`}
        >
          कोश · {sub}
        </span>
      </span>
    </span>
  );
}
