"use client";

import { type RefObject, useLayoutEffect } from "react";

/**
 * Align a `.ruled` element's lines to the baseline of its `[data-first]` child,
 * so every line of text sits on a rule at any size (DESIGN.md §7).
 * Port of `alignRules` from the reference artifact.
 */
export function alignRuled(el: HTMLElement): void {
  const pitch =
    Number.parseFloat(getComputedStyle(el).getPropertyValue("--L")) || 24;
  const first = el.querySelector<HTMLElement>("[data-first]");
  if (!first) return;

  // A zero-size inline probe sits on the first line's baseline. In a flex or
  // grid row the probe would become an item, so descend to the first child
  // that lays out inline text.
  let host: HTMLElement = first;
  while (
    /flex|grid/.test(getComputedStyle(host).display) &&
    host.firstElementChild
  ) {
    host = host.firstElementChild as HTMLElement;
  }
  const probe = document.createElement("i");
  probe.style.cssText =
    "display:inline-block;width:0;height:0;vertical-align:baseline";
  host.insertBefore(probe, host.firstChild);
  const box = el.getBoundingClientRect();
  const scale = box.height / (el.offsetHeight || 1) || 1;
  const baseline =
    (probe.getBoundingClientRect().top - box.top) / scale - el.clientTop;
  probe.remove();

  const line = baseline + 3;
  const offset = (((line - (pitch - 1)) % pitch) + pitch) % pitch;
  el.style.setProperty("--ry", `${offset}px`);
  for (const head of el.querySelectorAll<HTMLElement>(":scope > .rule-head")) {
    const n = Number(head.dataset.off ?? 0);
    head.style.top = `${line - 1 + pitch * n}px`;
  }
}

/** Keep a ruled element aligned through font loading and resizes. */
export function useRuledAlign(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => alignRuled(el));
    };
    run();
    document.fonts?.ready.then(run);
    const ro = new ResizeObserver(run);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [ref]);
}
