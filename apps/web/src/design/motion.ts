// The single motion config required by docs/DESIGN.md §0.3.
// Every value is taken from docs/design/motion-catalogue.md (lifted from the
// reference artifact). Change motion here, nowhere else: CSS reads the same
// numbers through the custom properties produced by `motionCssVars()`.

export const EASE = {
  /** Arrivals, riffle, slip-up, spine hover, spine → cover. */
  arrive: "cubic-bezier(.16,1,.3,1)",
  /** Stamps, ribbons, drops, pinned notices, stand-up. Overshoots. */
  stamp: "cubic-bezier(.34,1.56,.64,1)",
  /** Page turns, slip into pocket, card filed, sheet dismiss, scan sweep. */
  turn: "cubic-bezier(.65,0,.35,1)",
  /** Stamp-wheel digits. */
  wheel: "cubic-bezier(.2,.7,.2,1)",
} as const;

export const DURATION = {
  micro: 150,
  ui: 400,
  pageTurn: 1000,
} as const;

/** Scroll-scrubbed curves use this instead of a CSS easing. */
export const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Fraction of the way `raw` is between a and b, clamped to [0, 1]. */
export const seg = (raw: number, a: number, b: number): number =>
  clamp01((raw - a) / (b - a));

export const MOTION = {
  mark: {
    // Plays once per session.
    spine: {
      from: "translateY(40px)",
      duration: 600,
      delay: 0,
      ease: EASE.arrive,
    },
    upperCover: { fromDeg: 84, duration: 900, delay: 450, ease: EASE.stamp },
    pages: { duration: 400, delay: 1000 },
    ribbon: { duration: 700, delay: 1100, ease: EASE.stamp },
    sessionKey: "kosha:mark-built",
  },

  scrollRibbon: { width: 16, bottomGap: 40, tail: 10 },

  gilt: { band: 6 /* % either side of the cursor highlight */ },

  coverOpen: {
    sectionVh: 420,
    book: {
      width: 1000,
      height: 640,
      perspective: 2600,
      fitWidth: 0.94,
      fitPad: 80,
    },
    rawScale: 3,
    cover: { from: 0.3, to: 1.1 },
    flyleaf: { from: 1.6, to: 2.4 },
    reduced: { cover: 0.7, flyleaf: 2 },
    zSwapAt: 0.5,
    shade: { max: 0.9, coverAlpha: 0.45, flyleafAlpha: 0.3 },
    closedShiftX: -250,
    captions: [0.95, 2.1],
    readyRibbonAt: 2.2,
    personaScrollTo: 0.92,
    // Spec wins over the artifact's 1.5°: "Cover lifts 2° as if picked up".
    lift: { y: -10, deg: -2, duration: 1400, delay: 300, ease: "ease-in-out" },
  },

  spine: {
    tilt: { y: -18, rotateX: -8, z: 30, duration: 350, ease: EASE.arrive },
    shelfPerspective: 1400,
    shelfPerspectiveOrigin: "50% 30%",
    width: { base: 30, perChar: 0.9, maxExtra: 26 },
  },

  lean: {
    velocitySmoothing: 0.12,
    minDt: 16,
    divisor: 260,
    maxDeg: 9,
    staggerGain: 0.04,
    follow: 0.1,
    followDecay: 0.004,
  },

  spineToCover: {
    duration: 620,
    ease: EASE.arrive,
    fromRotateY: 70,
    toRotateY: -14,
    perspective: 700,
    overlay: { alpha: 0.55, duration: 400 },
    panel: { y: 30, opacityMs: 350, transformMs: 450 },
    coverTiltMax: 4,
  },

  /** The book page (spec §4, §6). Bars and the "you" row from the artifact; sizes from MK.book / .bp. */
  book: {
    bars: { duration: 800, stagger: 100, ease: EASE.arrive },
    youBar: { y: 10, duration: 400 },
    spread: { width: 980, maxVw: 94, maxVh: 90 },
    cover: { w: 200, h: 300, phoneW: 140, phoneH: 210 },
  },

  stamp: {
    keyframes: [
      { scale: 1.6, opacity: 0 },
      { scale: 0.94, opacity: 0.9, offset: 0.6 },
      { scale: 1, opacity: 0.9 },
    ],
    duration: 480,
    ease: "ease-out",
    rotate: { default: -6, pocket: -3 },
  },

  holdSlip: {
    arrive: { y: 16, opacityMs: 400, transformMs: 500, afterStreamMs: 250 },
    toPocket: {
      delay: 700,
      y: 70,
      scale: 0.55,
      duration: 600,
      ease: EASE.turn,
    },
    dismiss: { duration: 350, ease: "ease-in" },
  },

  enquiry: {
    typeMsPerChar: 24,
    /** Search as you type: wait this long after the last keystroke. */
    searchDebounce: 150,
    /** Cards lift on hover and focus (DESIGN.md §4 Cursor). Not in the artifact: new values. */
    lift: { y: -6, duration: 300, ease: EASE.arrive },
    /** Result reorder (DESIGN.md §4 Build: FLIP). Not in the artifact: new values. */
    flip: { duration: 400, ease: EASE.arrive },
    riffle: {
      y: 26,
      rotate: -1,
      duration: 500,
      stagger: 90,
      max: 8,
      ease: EASE.arrive,
    },
    voice: {
      startDelay: 400,
      msPerWord: 55,
      secondDelay: 200,
      secondMsPerWord: 40,
    },
  },

  pocket: {
    hoverLift: { y: -14, duration: 500, ease: EASE.arrive },
    renewStagger: 350,
    renewStampScale: 1.7,
  },

  ribbonDrop: {
    height: 70,
    duration: 1100,
    ease: EASE.stamp,
    // Spec wins over the artifact's infinite loop: "swings once and settles".
    swing: { deg: 3, duration: 3000, ease: "ease-in-out", iterations: 1 },
  },

  stampWheel: {
    digitHeight: 52,
    spinValues: 8,
    startOffset: 3,
    duration: 900,
    perDigit: 160,
    staggerPerKpi: 150,
    ease: EASE.wheel,
  },

  // Room enter vocabulary (playRoom). `step` is added to the running delay.
  enter: {
    start: 120,
    rise: { y: 18, duration: 600, step: 55, ease: EASE.arrive },
    drop: { y: -46, duration: 700, step: 90, ease: EASE.stamp },
    riffle: {
      y: 30,
      rotate: -2,
      extraDelay: 500,
      duration: 520,
      step: 90,
      ease: EASE.arrive,
    },
    lift: {
      y: -10,
      rotate: -2,
      delay: 300,
      duration: 1400,
      ease: "ease-in-out",
    },
    ribbon: {
      overshoot: 1.08,
      extraDelay: 500,
      duration: 800,
      step: 100,
      ease: EASE.stamp,
    },
    slipup: { y: 120, duration: 800, step: 140, ease: EASE.arrive },
    standup: { rotateX: 80, duration: 800, step: 130, ease: EASE.stamp },
    spin: { from: -200, duration: 1400, ease: EASE.arrive },
    type: { msPerChar: 22 },
    stream: { msPerWord: 60, extraDelay: 600 },
    grow: { extraDelay: 400, duration: 800, step: 100, ease: EASE.arrive },
    wheel: { step: 150 },
    sweep: { duration: 1200, ease: EASE.turn },
    scanv: { duration: 1100, iterations: 3, ease: "ease-in-out" },
    sheet: { delay: 1400, duration: 700, ease: EASE.arrive },
    swing: { fromRotateY: -70, duration: 900, step: 200, ease: EASE.arrive },
    peel: { duration: 900, step: 200, ease: EASE.arrive },
    pinned: { y: -30, scale: 1.06, duration: 650, step: 140, ease: EASE.stamp },
    threshold: 0.45,
  },

  interactions: {
    fileCard: {
      delay: 600,
      x: -300,
      y: 320,
      scale: 0.5,
      duration: 800,
      ease: EASE.turn,
    },
    sheetAway: { delay: 700, duration: 700, ease: EASE.turn },
    /** Phone scan sheet: how far a drag must go before it snaps open or shut. */
    sheetDrag: { snapPx: 48 },
    queueRow: { y: 10, duration: 400 },
    shred: {
      strips: 14,
      baseY: 160,
      yStep: 30,
      rotate: 8,
      duration: 900,
      delay: 500,
      stagger: 30,
      ease: "ease-in",
    },
    scanBeam: {
      duration: 600,
      flashAt: 550,
      flash: "rgba(242,163,58,.35)",
      flashMs: 500,
    },
    nextMember: { rotateX: -100, duration: 450, ease: "ease-in" },
    collect: { y: -60, duration: 600, ease: "ease-in" },
    tearReceipt: { y: -20, rotate: -3, duration: 700, ease: "ease-in" },
  },

  stacks: {
    sectionVh: 460,
    perspective: 620,
    perspectiveOrigin: "50% 45%",
    follow: 0.1,
    walkUntil: 0.8,
    turnFrom: 0.72,
    turnDeg: -24,
    depth: 1720,
    offset: 620,
    glow: { base: 0.15, from: 0.35, span: 0.3 },
    captions: [0.35, 0.72],
    /** Walk the shelves: lights come on bay by bay on entry. */
    lights: { step: 160, duration: 700 },
    /** Looking around with the cursor, at the edges of the stage. */
    look: { yawDeg: 9, pitchDeg: 5 },
  },

  skylight: { drift: 360, duration: 18000 },
} as const;

/** CSS custom properties so stylesheets share these exact values. */
export function motionCssVars(): Record<string, string> {
  return {
    "--ease-arrive": EASE.arrive,
    "--ease-stamp": EASE.stamp,
    "--ease-turn": EASE.turn,
    "--ease-wheel": EASE.wheel,
    "--dur-micro": `${DURATION.micro}ms`,
    "--dur-ui": `${DURATION.ui}ms`,
    "--dur-page": `${DURATION.pageTurn}ms`,
    "--mark-spine-ms": `${MOTION.mark.spine.duration}ms`,
    "--mark-cover-ms": `${MOTION.mark.upperCover.duration}ms`,
    "--mark-cover-delay": `${MOTION.mark.upperCover.delay}ms`,
    "--mark-cover-from": `${MOTION.mark.upperCover.fromDeg}deg`,
    "--mark-pages-ms": `${MOTION.mark.pages.duration}ms`,
    "--mark-pages-delay": `${MOTION.mark.pages.delay}ms`,
    "--mark-ribbon-ms": `${MOTION.mark.ribbon.duration}ms`,
    "--mark-ribbon-delay": `${MOTION.mark.ribbon.delay}ms`,
    "--scanv-ms": `${MOTION.enter.scanv.duration}ms`,
    "--card-lift": `${MOTION.enquiry.lift.y}px`,
    "--card-lift-ms": `${MOTION.enquiry.lift.duration}ms`,
    "--spine-tilt-ms": `${MOTION.spine.tilt.duration}ms`,
    "--ribbon-drop-ms": `${MOTION.ribbonDrop.duration}ms`,
    "--ribbon-drop-h": `${MOTION.ribbonDrop.height}px`,
    "--ribbon-swing-deg": `${MOTION.ribbonDrop.swing.deg}deg`,
    "--ribbon-swing-ms": `${MOTION.ribbonDrop.swing.duration}ms`,
    "--skylight-drift": `${MOTION.skylight.drift}px`,
    "--skylight-ms": `${MOTION.skylight.duration}ms`,
    "--book-spread-w": `${MOTION.book.spread.width}px`,
    "--book-spread-maxvw": `${MOTION.book.spread.maxVw}vw`,
    "--book-spread-maxvh": `${MOTION.book.spread.maxVh}vh`,
    "--book-cover-w": `${MOTION.book.cover.w}px`,
    "--book-cover-h": `${MOTION.book.cover.h}px`,
    "--book-cover-phone-w": `${MOTION.book.cover.phoneW}px`,
    "--book-cover-phone-h": `${MOTION.book.cover.phoneH}px`,
    "--book-cover-rest": `${MOTION.spineToCover.toRotateY}deg`,
    "--book-bars-ms": `${MOTION.book.bars.duration}ms`,
    "--book-bars-stagger": `${MOTION.book.bars.stagger}ms`,
    "--book-you-y": `${MOTION.book.youBar.y}px`,
    "--book-you-ms": `${MOTION.book.youBar.duration}ms`,
    "--book-overlay-alpha": `${MOTION.spineToCover.overlay.alpha}`,
    "--book-overlay-ms": `${MOTION.spineToCover.overlay.duration}ms`,
    "--book-panel-y": `${MOTION.spineToCover.panel.y}px`,
    "--book-panel-fade-ms": `${MOTION.spineToCover.panel.opacityMs}ms`,
    "--book-panel-ms": `${MOTION.spineToCover.panel.transformMs}ms`,
    "--pocket-lift": `${MOTION.pocket.hoverLift.y}px`,
    "--pocket-lift-ms": `${MOTION.pocket.hoverLift.duration}ms`,
  };
}
