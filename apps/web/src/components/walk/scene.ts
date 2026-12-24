// The aisle in three.js (DESIGN.md §4, "The stacks"). Loaded only when the room is opened. One
// instanced mesh for everything solid, one for the gilt titles, one for the marigold glow, and a
// small shader that lights each bay from its own lamp, so the lights can come on bay by bay.
import * as THREE from "three";
import { clothFor } from "@/components/books/fromEdition";
import { MOTION } from "@/design/motion";
import {
  BAY,
  BOARDS,
  SHELF_FRONT,
  type StackBook,
  type StacksLayout,
  walkZ,
} from "./layout";

const S = MOTION.stacks;
const DEPTH = 0.24;
const TOP = 2.4;
const FOG = "#0e0b07";
const CELL = { w: 256, h: 32, cols: 8, rows: 128 };
/** How far a lit book is pulled out of its row. */
const PULL = 0.05;

const LIGHT = /* glsl */ `
uniform float uBay[NB];
uniform vec3 uFog;
varying vec3 vPos;
varying vec3 vN;
vec3 lamps() {
  float sum = 0.0;
  int here = int(floor(-vPos.z / ${BAY.toFixed(2)}));
  for (int i = -1; i <= 1; i++) {
    int k = here + i;
    if (k < 0 || k >= NB) continue;
    vec3 l = vec3(0.0, 2.3, -(float(k) + 0.5) * ${BAY.toFixed(2)}) - vPos;
    float d = length(l);
    sum += uBay[k] * (max(dot(vN, l / d), 0.0) * 0.8 + 0.2) * 1.9 / (1.0 + d * d * 0.5);
  }
  return 0.05 + sum * vec3(1.0, 0.87, 0.68);
}
float fog(float density) {
  return 1.0 - exp(-distance(cameraPosition, vPos) * density);
}
float near() {
  return ${S.glow.base.toFixed(2)} + ${(1 - S.glow.base).toFixed(2)}
    * clamp(1.0 - (distance(cameraPosition, vPos) - 2.0) / 7.0, 0.0, 1.0);
}`;

const VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aLit;
attribute vec2 aCell;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vColor;
varying float vLit;
varying vec2 vUv;
varying vec2 vCell;
void main() {
  vec4 p = instanceMatrix * vec4(position, 1.0);
  vPos = p.xyz;
  vN = normalize(mat3(instanceMatrix) * normal);
  vColor = aColor;
  vLit = aLit;
  vUv = uv;
  vCell = aCell;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const SOLID = /* glsl */ `${LIGHT}
varying vec3 vColor;
varying float vLit;
void main() {
  vec3 c = vColor * lamps();
  c += vLit * near() * (vColor * 1.1 + vec3(0.06, 0.027, 0.004));
  gl_FragColor = vec4(mix(c, uFog, fog(mix(0.16, 0.08, vLit))), 1.0);
  #include <colorspace_fragment>
}`;

const TITLE = /* glsl */ `${LIGHT}
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec2 vCell;
varying float vLit;
void main() {
  vec2 cell = vec2(1.0 - vUv.y, vUv.x);
  float ink = texture2D(uAtlas, (vCell + cell) / vec2(${CELL.cols}.0, ${CELL.rows}.0)).a;
  vec3 gilt = vec3(0.80, 0.62, 0.27);
  vec3 c = gilt * lamps() * 1.25 + vLit * near() * gilt;
  gl_FragColor = vec4(c, ink * (1.0 - fog(mix(0.16, 0.08, vLit))));
  #include <colorspace_fragment>
}`;

const GLOW = /* glsl */ `${LIGHT}
varying vec2 vUv;
void main() {
  float r = clamp(1.0 - length(vUv - 0.5) * 2.0, 0.0, 1.0);
  gl_FragColor = vec4(vec3(0.89, 0.37, 0.04) * r * r * r * near() * 0.55, 1.0);
  #include <colorspace_fragment>
}`;

export interface StacksScene {
  /** Scroll progress 0–1; the walk follows it. `jump` skips the following. */
  setProgress(p: number, jump?: boolean): void;
  /** The cursor on the stage, each -1 to 1. */
  setLook(x: number, y: number): void;
  setLit(books: Set<number>): void;
  setHover(book: number | null): void;
  /** The book under a point on the canvas (CSS pixels), or null. */
  pick(x: number, y: number): number | null;
  resize(): void;
  dispose(): void;
}

function drawTitles(
  books: StackBook[],
  layout: StacksLayout,
  font: string,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = CELL.w * CELL.cols;
  canvas.height = CELL.h * CELL.rows;
  const g = canvas.getContext("2d");
  if (g) {
    g.font = `22px ${font}`;
    g.fillStyle = "#fff";
    g.textBaseline = "middle";
    g.textAlign = "center";
    layout.books.slice(0, CELL.cols * CELL.rows).forEach((p, i) => {
      let t = books[p.book]?.title ?? "";
      const max = CELL.w - 20;
      if (g.measureText(t).width > max) {
        while (t.length > 1 && g.measureText(`${t}…`).width > max)
          t = t.slice(0, -1).trimEnd();
        t = `${t}…`;
      }
      g.fillText(
        t,
        ((i % CELL.cols) + 0.5) * CELL.w,
        (Math.floor(i / CELL.cols) + 0.5) * CELL.h,
      );
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

function drawSign(hundred: number, name: string, fonts: string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 176;
  const g = canvas.getContext("2d");
  if (g) {
    g.fillStyle = "#e9dfc9";
    g.fillRect(0, 0, 512, 176);
    g.strokeStyle = "#6b4a2e";
    g.lineWidth = 8;
    g.strokeRect(4, 4, 504, 168);
    g.fillStyle = "#1c1a17";
    g.textAlign = "center";
    g.font = `600 78px ${fonts[0]}`;
    g.fillText(String(hundred).padStart(3, "0"), 256, 88);
    g.font = `34px ${fonts[1]}`;
    g.fillText(name, 256, 142, 480);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Throws when the browser has no WebGL 2. */
export function createStacks(
  canvas: HTMLCanvasElement,
  books: StackBook[],
  layout: StacksLayout,
  opts: {
    still: boolean;
    fonts: { display: string; mono: string };
    /** After each drawn frame: the view may have moved under a resting cursor. */
    onFrame: () => void;
  },
): StacksScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(FOG);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(FOG, 0.12);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 40);
  camera.rotation.order = "YXZ";
  const n = layout.bays.length;
  const trash: { dispose(): void }[] = [renderer];

  const lamps = new Array<number>(n).fill(opts.still ? 1 : 0);
  const shared = {
    uBay: { value: lamps },
    uFog: { value: new THREE.Color(FOG) },
  };
  const material = (
    fragmentShader: string,
    extra: THREE.ShaderMaterialParameters = {},
  ) => {
    const m = new THREE.ShaderMaterial({
      ...extra,
      defines: { NB: n },
      vertexShader: VERTEX,
      fragmentShader,
      uniforms: { ...shared, ...extra.uniforms },
    });
    trash.push(m);
    return m;
  };
  const attribute = (
    geometry: THREE.BufferGeometry,
    name: string,
    size: number,
    count: number,
  ) => {
    const a = new THREE.InstancedBufferAttribute(
      new Float32Array(count * size),
      size,
    );
    geometry.setAttribute(name, a);
    return a;
  };

  // ---- Solid things: books first (so an instance id is a book), then fillers, then the oak ----
  type Box = [number, number, number, number, number, number, string];
  const length = n * BAY;
  const oak: Box[] = [
    [0, -0.02, -length / 2, 4, 0.04, length + 8, "#4a3423"],
    [0, 2.95, -length / 2, 4, 0.04, length + 8, "#1b1712"],
    [0, 1.4, -length - 1, 4, 3.2, 0.05, "#2a1f15"],
  ];
  for (const side of [-1, 1]) {
    const x = side * (SHELF_FRONT + DEPTH / 2);
    oak.push([
      side * (SHELF_FRONT + DEPTH + 0.02),
      TOP / 2,
      -length / 2,
      0.03,
      TOP,
      length,
      "#2f2115",
    ]);
    for (const y of [...BOARDS, TOP - 0.06])
      oak.push([x, y - 0.015, -length / 2, DEPTH, 0.03, length, "#6b4a2e"]);
    for (let i = 0; i <= n; i++)
      oak.push([x, TOP / 2, -i * BAY, DEPTH + 0.03, TOP, 0.05, "#5a3c24"]);
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const total = layout.books.length + layout.fillers.length + oak.length;
  const solid = new THREE.InstancedMesh(box, material(SOLID), total);
  solid.frustumCulled = false;
  const color = attribute(box, "aColor", 3, total);
  const lit = attribute(box, "aLit", 1, total);
  attribute(box, "aCell", 2, total);
  trash.push(box, solid);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  const bookX = (side: number, out: number) =>
    side * (SHELF_FRONT + DEPTH / 2 - out);
  const place = (
    i: number,
    b: {
      side: number;
      y: number;
      z: number;
      thickness: number;
      height: number;
    },
    out: number,
  ) => {
    m.compose(
      new THREE.Vector3(bookX(b.side, out), b.y, b.z),
      q.identity(),
      new THREE.Vector3(DEPTH - 0.04, b.height, b.thickness),
    );
    solid.setMatrixAt(i, m);
  };
  layout.books.forEach((b, i) => {
    place(i, b, 0);
    c.set(clothFor(books[b.book]?.workId ?? "")).toArray(color.array, i * 3);
  });
  layout.fillers.forEach((f, k) => {
    const i = layout.books.length + k;
    place(i, f, -0.02);
    c.set("#2b2119")
      .lerp(new THREE.Color("#3f2f22"), f.tone)
      .toArray(color.array, i * 3);
  });
  oak.forEach(([x, y, z, w, h, d, hex], k) => {
    const i = layout.books.length + layout.fillers.length + k;
    m.compose(
      new THREE.Vector3(x, y, z),
      q.identity(),
      new THREE.Vector3(w, h, d),
    );
    solid.setMatrixAt(i, m);
    c.set(hex).toArray(color.array, i * 3);
  });
  scene.add(solid);

  // ---- Gilt titles, one plane per spine, all from one atlas ----
  const plane = new THREE.PlaneGeometry(1, 1);
  const atlas = drawTitles(books, layout, opts.fonts.display);
  const named = Math.min(layout.books.length, CELL.cols * CELL.rows);
  const titles = new THREE.InstancedMesh(
    plane,
    material(TITLE, {
      transparent: true,
      depthWrite: false,
      uniforms: { uAtlas: { value: atlas } },
    }),
    named,
  );
  titles.frustumCulled = false;
  attribute(plane, "aColor", 3, named);
  const titleLit = attribute(plane, "aLit", 1, named);
  const cell = attribute(plane, "aCell", 2, named);
  trash.push(plane, titles, atlas);
  const up = new THREE.Vector3(0, 1, 0);
  const placeTitle = (i: number, out: number) => {
    const b = layout.books[i];
    if (!b || i >= named) return;
    m.compose(
      new THREE.Vector3(b.side * (SHELF_FRONT + 0.018 - out), b.y, b.z),
      q.setFromAxisAngle(up, (-b.side * Math.PI) / 2),
      new THREE.Vector3(Math.min(0.045, b.thickness * 0.5), b.height * 0.92, 1),
    );
    titles.setMatrixAt(i, m);
  };
  for (let i = 0; i < named; i++) {
    placeTitle(i, 0);
    cell.setXY(i, i % CELL.cols, CELL.rows - 1 - Math.floor(i / CELL.cols));
  }
  scene.add(titles);

  // ---- The marigold glow around lit books ----
  const halo = new THREE.PlaneGeometry(1, 1);
  const glows = new THREE.InstancedMesh(
    halo,
    material(GLOW, {
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    Math.max(1, layout.books.length),
  );
  glows.frustumCulled = false;
  glows.count = 0;
  for (const [name, size] of [
    ["aColor", 3],
    ["aLit", 1],
    ["aCell", 2],
  ] as const)
    attribute(halo, name, size, Math.max(1, layout.books.length));
  trash.push(halo, glows);
  scene.add(glows);

  // ---- Dewey signs, standing out from the left-hand shelves ----
  layout.bays.forEach((bay, i) => {
    if (!bay.sign) return;
    const map = drawSign(bay.hundred, bay.name, [
      opts.fonts.mono,
      opts.fonts.display,
    ]);
    const board = new THREE.PlaneGeometry(0.72, 0.2475);
    const paint = new THREE.MeshBasicMaterial({ map, color: "#c9bda6" });
    const sign = new THREE.Mesh(board, paint);
    sign.position.set(-0.68, 2.2, -i * BAY + 0.03);
    trash.push(map, board, paint);
    scene.add(sign);
  });

  // ---- The walk ----
  let litNow = new Set<number>();
  let hover: number | null = null;
  let target = 0;
  let p = 0;
  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  let yaw = 0;
  let raf = 0;
  let last = 0;
  let begun = 0;
  const ease = (t: number) =>
    t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  const clamp = (t: number) => Math.min(1, Math.max(0, t));
  const rad = THREE.MathUtils.degToRad;

  /** Turn towards a lit book as it comes alongside; with none lit, turn at the aisle's end. */
  function turn(z: number): number {
    let best = 0;
    let side = 0;
    for (const i of litNow) {
      const b = layout.books[i];
      if (!b) continue;
      const near = clamp(1 - Math.abs(z - 1.15 - b.z) / 1.4);
      if (near > best) {
        best = near;
        side = b.side;
      }
    }
    if (best > 0) return rad(S.turnDeg) * side * ease(best);
    if (litNow.size > 0) return 0;
    return rad(S.turnDeg) * ease(clamp((p - S.turnFrom) / (1 - S.turnFrom)));
  }

  function frame(t: number) {
    raf = 0;
    const dt = last ? Math.min(100, t - last) : 16.7;
    last = t;
    begun ||= t;
    // The artifact follows by a tenth each frame at 60 fps; the same pace at any frame rate.
    const k = opts.still ? 1 : 1 - (1 - S.follow) ** (dt / 16.7);
    p += (target - p) * k;
    look.x += (look.tx - look.x) * k;
    look.y += (look.ty - look.y) * k;
    const z = walkZ(clamp(p / S.walkUntil), n);
    const want = turn(z);
    yaw += (want - yaw) * k;
    let lighting = false;
    if (!opts.still)
      for (let i = 0; i < n; i++) {
        const on = clamp((t - begun - i * S.lights.step) / S.lights.duration);
        lamps[i] = on;
        lighting ||= on < 1;
      }
    camera.position.set(0, 1.42, z);
    camera.rotation.set(
      -rad(S.look.pitchDeg) * look.y,
      yaw - rad(S.look.yawDeg) * look.x,
      0,
    );
    renderer.render(scene, camera);
    const settled =
      Math.abs(target - p) < 1e-4 &&
      Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) < 1e-3 &&
      Math.abs(want - yaw) < 1e-4;
    // Nothing moving, nothing drawn: a still aisle costs no battery.
    if (lighting || !settled) kick();
    else last = 0;
    opts.onFrame();
  }
  function kick() {
    raf ||= requestAnimationFrame(frame);
  }

  function restand() {
    const glow: number[] = [];
    layout.books.forEach((b, i) => {
      const on = litNow.has(i);
      const out = on || hover === i ? PULL : 0;
      place(i, b, out);
      placeTitle(i, out);
      lit.setX(i, on ? 1 : hover === i ? 0.35 : 0);
      if (i < named) titleLit.setX(i, on || hover === i ? 1 : 0);
      if (on) glow.push(i);
    });
    glow.forEach((i, k) => {
      const b = layout.books[i];
      if (!b) return;
      m.compose(
        new THREE.Vector3(b.side * (SHELF_FRONT - PULL * 0.3), b.y, b.z),
        q.setFromAxisAngle(up, (-b.side * Math.PI) / 2),
        new THREE.Vector3(0.5, 0.75, 1),
      );
      glows.setMatrixAt(k, m);
    });
    glows.count = glow.length;
    glows.instanceMatrix.needsUpdate = true;
    solid.instanceMatrix.needsUpdate = true;
    titles.instanceMatrix.needsUpdate = true;
    lit.needsUpdate = true;
    titleLit.needsUpdate = true;
    kick();
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // A phone held upright still sees both walls.
    const across = Math.tan(rad(27)) / camera.aspect;
    camera.fov = Math.min(
      78,
      Math.max(50, THREE.MathUtils.radToDeg(2 * Math.atan(across))),
    );
    camera.updateProjectionMatrix();
    kick();
  }

  const ray = new THREE.Raycaster();
  resize();
  return {
    setProgress(next, jump) {
      target = next;
      if (jump) p = next;
      kick();
    },
    setLook(x, y) {
      if (opts.still) return;
      look.tx = x;
      look.ty = y;
      kick();
    },
    setLit(next) {
      litNow = next;
      restand();
    },
    setHover(next) {
      if (hover === next) return;
      hover = next;
      restand();
    },
    pick(x, y) {
      const at = new THREE.Vector2(
        (x / canvas.clientWidth) * 2 - 1,
        1 - (y / canvas.clientHeight) * 2,
      );
      ray.setFromCamera(at, camera);
      // The mesh's bounds are kept from its first use; books only ever move by PULL.
      const id = ray.intersectObject(solid)[0]?.instanceId;
      return id !== undefined && id < layout.books.length ? id : null;
    },
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      raf = -1;
      for (const t of trash) t.dispose();
    },
  };
}
