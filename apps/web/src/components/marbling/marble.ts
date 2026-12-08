// Closed-form paper marbling (Jaffer, "Mathematical Marbling"), ported from the
// reference artifact's `Marble` class. No fluid solver: ink drops and tine
// strokes are exact transforms of every existing outline.
// https://people.csail.mit.edu/jaffer/Marbling/Dropping-Paint

export const ENDPAPER_PALETTE = [
  "#123F3D",
  "#F3EBDD",
  "#8E2F2A",
  "#B8913A",
  "#2C4A7A",
  "#EADFCB",
  "#1D5C58",
  "#C9A779",
];
export const ENDPAPER_GROUND = "#EADFCB";

interface Drop {
  p: Float32Array;
  color: string;
  bb?: [number, number, number, number];
}

/** Park–Miller minimal standard RNG, as in the artifact. */
export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Stable 31-bit seed from any string (e.g. a member id), computed on the client. */
export function seedFrom(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 1 || 1;
}

export class Marble {
  private ctx: CanvasRenderingContext2D;
  private drops: Drop[] = [];
  private colorIndex = 0;
  private dirty = true;
  private rnd: () => number = Math.random;

  constructor(
    private canvas: HTMLCanvasElement,
    readonly W: number,
    readonly H: number,
    private palette: string[] = ENDPAPER_PALETTE,
    private ground: string = ENDPAPER_GROUND,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    this.ctx = ctx;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Drop ink: every existing point p moves to c + (p − c)·√(1 + r²/|p − c|²). */
  drop(x: number, y: number, r: number, color?: string, points = 160): void {
    const r2 = r * r;
    for (const D of this.drops) {
      const p = D.p;
      for (let i = 0; i < p.length; i += 2) {
        const dx = (p[i] as number) - x;
        const dy = (p[i + 1] as number) - y;
        const k = Math.sqrt(1 + r2 / (dx * dx + dy * dy || 1e-6));
        p[i] = x + dx * k;
        p[i + 1] = y + dy * k;
      }
    }
    const p = new Float32Array(points * 2);
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2;
      p[2 * i] = x + Math.cos(a) * r;
      p[2 * i + 1] = y + Math.sin(a) * r;
    }
    const c =
      color ??
      (this.palette[this.colorIndex++ % this.palette.length] as string);
    this.drops.push({ p, color: c });
    this.dirty = true;
  }

  /**
   * Comb a tine through the ink along unit vector (mx, my) from (bx, by):
   * displacement z·0.5^(d/c), d = distance from the stroke line. With `along`,
   * the stroke is local (Gaussian falloff along its direction).
   */
  tine(
    bx: number,
    by: number,
    mx: number,
    my: number,
    z: number,
    c: number,
    along = 0,
  ): void {
    const nx = -my;
    const ny = mx;
    const reach = along ? along * 3.2 : 0;
    for (const D of this.drops) {
      const p = D.p;
      if (along && D.bb) {
        const [x0, y0, x1, y1] = D.bb;
        if (
          bx < x0 - reach ||
          bx > x1 + reach ||
          by < y0 - reach ||
          by > y1 + reach
        )
          continue;
      }
      let x0 = 1e9;
      let y0 = 1e9;
      let x1 = -1e9;
      let y1 = -1e9;
      for (let i = 0; i < p.length; i += 2) {
        const vx = (p[i] as number) - bx;
        const vy = (p[i + 1] as number) - by;
        const d = Math.abs(vx * nx + vy * ny);
        let f = z * 0.5 ** (d / c);
        if (along) {
          const t = vx * mx + vy * my;
          f *= Math.exp((-t * t) / (2 * along * along));
        }
        const px = (p[i] as number) + mx * f;
        const py = (p[i + 1] as number) + my * f;
        p[i] = px;
        p[i + 1] = py;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }
      D.bb = [x0, y0, x1, y1];
    }
    this.dirty = true;
  }

  /** Subdivide stretched outlines (edges over √12 px) so curves stay smooth. */
  refine(): void {
    for (const D of this.drops) {
      const p = D.p;
      if (p.length > 1100) continue;
      const out: number[] = [];
      const n = p.length / 2;
      let grew = false;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x = p[2 * i] as number;
        const y = p[2 * i + 1] as number;
        const x2 = p[2 * j] as number;
        const y2 = p[2 * j + 1] as number;
        out.push(x, y);
        const dx = x2 - x;
        const dy = y2 - y;
        if (dx * dx + dy * dy > 12) {
          out.push((x + x2) / 2, (y + y2) / 2);
          grew = true;
        }
      }
      if (grew) D.p = new Float32Array(out);
    }
  }

  /** Paint if anything changed. Call from one rAF loop. */
  render(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const c = this.ctx;
    c.fillStyle = this.ground;
    c.fillRect(0, 0, this.W, this.H);
    for (const D of this.drops) {
      const p = D.p;
      c.beginPath();
      c.moveTo(p[0] as number, p[1] as number);
      for (let i = 2; i < p.length; i += 2)
        c.lineTo(p[i] as number, p[i + 1] as number);
      c.closePath();
      c.fillStyle = D.color;
      c.fill();
    }
  }

  /**
   * The classic combed pattern: a hex grid of drops, horizontal then vertical
   * tines. With `vary`, the seed also rotates the palette so each member's
   * endpaper differs; without it the pattern matches the reference artifact.
   * A generator so callers can spread the ~130 ms of work over idle time.
   */
  *classicSteps(seed: number, vary = false): Generator<void, void, void> {
    this.rnd = seededRandom(seed);
    const { W, H } = this;
    const s = Math.min(W, H) / 4.2;
    const cols = Math.ceil(W / s) + 1;
    const rows = Math.ceil(H / s) + 1;
    const shift = vary ? Math.floor(this.rnd() * this.palette.length) : 0;
    for (let ring = 0; ring < 12; ring++) {
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const x = i * s + ((j % 2) * s) / 2 - s / 4;
          const y = j * s * 0.9;
          this.drop(
            x,
            y,
            s * 0.16,
            this.palette[(ring + i + j + shift) % this.palette.length],
            48,
          );
        }
      yield;
    }
    this.refine();
    yield;
    let k = 0;
    for (let y = 0; y < H; y += s * 0.18, k++) {
      this.tine(0, y, 1, 0, (k % 2 ? 1 : -1) * s * 0.38, s * 0.07);
      if (k % 4 === 3) yield;
    }
    this.refine();
    yield;
    this.refine();
    yield;
    k = 0;
    for (let x = 0; x < W; x += s * 0.11, k++) {
      this.tine(x, 0, 0, 1, (k % 2 ? 1 : -1) * s * 0.12, s * 0.035);
      if (k % 4 === 3) yield;
    }
    this.refine();
  }

  /** Build the classic pattern in one go (tests, small canvases). */
  classic(seed: number, vary = false): void {
    for (const _ of this.classicSteps(seed, vary)) {
      /* run to completion */
    }
  }

  /** Drag combs, click drops ink. Returns an unbind function. */
  bind(): () => void {
    const cv = this.canvas;
    let last: [number, number] | null = null;
    let moved = false;
    const pos = (e: PointerEvent): [number, number] => {
      const r = cv.getBoundingClientRect();
      return [
        ((e.clientX - r.left) / r.width) * this.W,
        ((e.clientY - r.top) / r.height) * this.H,
      ];
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      cv.setPointerCapture(e.pointerId);
      last = pos(e);
      moved = false;
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      const p = pos(e);
      const dx = p[0] - last[0];
      const dy = p[1] - last[1];
      const L = Math.hypot(dx, dy);
      if (L < 2) return;
      moved = true;
      this.tine(p[0], p[1], dx / L, dy / L, Math.min(L * 1.6, 26), 7, 60);
      last = p;
      if (Math.random() < 0.2) this.refine();
    };
    const up = () => {
      if (!moved && last) this.drop(last[0], last[1], 18 + Math.random() * 22);
      this.refine();
      last = null;
    };
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    return () => {
      cv.removeEventListener("pointerdown", down);
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
    };
  }
}
