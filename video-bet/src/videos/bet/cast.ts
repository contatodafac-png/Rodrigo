// Our cast as lit flat sprites in the 3D world. Each frame every character asks for a drawing (a key + a draw call);
// the pool keeps one canvas per distinct drawing, so soldiers marching in step share canvases (7 head shapes x 4
// outfits). Characters are yaw-only billboards shaded by cardShade() (scene tint, bright floor, side gradient toward
// the sun, painted crescent in the drawing); standing ones get a soft multiply contact blob. Effects are unlit cards.
// Cards, effects and blobs live on the NOINK layer so the world ink pass never outlines their quads.
import * as THREE from "three";
import {
  Pen, bodyFront, bodySide, KID, fxNote, fxBurst, fxSplash, fxStars, fxCreak, fxRing, fxBlob, fxShadow, fxContact, fxPlank, fxDrum, fxCoin,
  Outfit, Expr, FrontOpts, SideOpts,
} from "./toon";
import { FPS, D0, SHOTS, V3, smooth, clamp01, T_SINK, T_WAR, T_NOT, T_DONO, T_PERDER, T_PROBLEMA, T_PEEK, OWNER_AT, PLAYERS_Z, CLOSE_AT, LURK_AT } from "./story";
import { LIGHTS } from "./lights";
import { NOINK } from "./ink";
import { cardShade, blobMaterial, CARD_K } from "./cardshade";

// ---------------- canvas pool ----------------
type Entry = { cv: HTMLCanvasElement; tex: THREE.CanvasTexture; w: number; h: number };
export type Req = { key: string; w: number; h: number; k: number; draw: (p: Pen) => void; tex?: THREE.CanvasTexture };
const makeEntry = (w: number, h: number): Entry => {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { cv, tex, w, h };
};
export class Pool {
  private live = new Map<string, Entry>();
  private free: Entry[] = [];
  private reqs: Req[] = [];
  req(key: string, w: number, h: number, k: number, draw: (p: Pen) => void) {
    const r: Req = { key: `${w}x${h}|${key}`, w, h, k, draw };
    this.reqs.push(r);
    return r;
  }
  flush() {
    const want = new Map<string, Req[]>();
    for (const r of this.reqs) { const l = want.get(r.key); if (l) l.push(r); else want.set(r.key, [r]); }
    for (const [key, e] of this.live) if (!want.has(key)) { this.live.delete(key); this.free.push(e); }
    for (const [key, rs] of want) {
      let e = this.live.get(key);
      if (!e) {
        const r = rs[0], i = this.free.findIndex((x) => x.w === r.w && x.h === r.h);
        e = i >= 0 ? this.free.splice(i, 1)[0] : makeEntry(r.w, r.h);
        const g = e.cv.getContext("2d")!;
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, e.w, e.h); g.setTransform(r.k, 0, 0, r.k, 0, 0);
        r.draw(new Pen(g));
        e.tex.needsUpdate = true;
        this.live.set(key, e);
      }
      for (const r of rs) r.tex = e.tex;
    }
    this.reqs = [];
  }
}

// ---------------- sprite meshes ----------------
const blank = (() => { const c = document.createElement("canvas"); c.width = c.height = 2; return new THREE.CanvasTexture(c); })();
export const SU = 0.00216; // metres per design unit: 1000 units = 2.16 m
export const SU_SWING = 2.3 / 1830; // swing canvas: rope of 1830 units = 2.3 m
const BODY = (() => { const g = new THREE.PlaneGeometry(600 * SU, 1000 * SU); g.translate(0, (975 - 500) * SU, 0); return g; })();
const CARD = new THREE.PlaneGeometry(1, 1);
/** world roots that hold actors (to find the scene's sun when world.ts does not pass it) */
const ROOTS = new Set<THREE.Object3D>();

/** lit flat character: cardShade() material, receives shadows (dims to the bright floor only), casts its silhouette
 *  when world.ts says so (golden). Drawn after the contact blobs (renderOrder 1). */
export class Actor {
  mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; dmat: THREE.MeshDepthMaterial; r: Req | null = null;
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry = BODY) {
    this.mat = cardShade(new THREE.MeshLambertMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide }));
    this.mat.alphaToCoverage = false; // A2C + MSAA left 1 px sky-depth seams on blurred far cards (POST)
    this.dmat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: blank, alphaTest: 0.5, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.customDepthMaterial = this.dmat;
    // rim width is in output pixels: tell the card shader the render height (1920 = 1080 x 1920 frame)
    this.mesh.onBeforeRender = (r) => { const rt = r.getRenderTarget(); CARD_K.uPx.value = (rt ? rt.height : r.domElement.height) / 1920; };
    this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.visible = false;
    this.mesh.rotation.order = "YXZ"; this.mesh.renderOrder = 1; this.mesh.layers.set(NOINK);
    parent.add(this.mesh);
    ROOTS.add(parent);
  }
  bind() { const t = this.r?.tex; if (t) { this.mat.map = t; this.dmat.map = t; } }
}
/** unlit effect card: hard cut-out (ink drawings), soft see-through (dust, mist) or a multiply ground blob */
export class Fx {
  mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; soft: THREE.MeshBasicMaterial; blob: THREE.MeshBasicMaterial; r: Req | null = null;
  constructor(parent: THREE.Object3D) {
    this.mat = new THREE.MeshBasicMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide });
    this.mat.alphaToCoverage = false; // A2C + MSAA left 1 px sky-depth seams on blurred far cards (POST)
    this.soft = new THREE.MeshBasicMaterial({ map: blank, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.blob = blobMaterial(blank);
    this.mesh = new THREE.Mesh(CARD, this.mat);
    this.mesh.visible = false; this.mesh.layers.set(NOINK);
    parent.add(this.mesh);
  }
  use(soft: boolean) { this.mesh.material = soft ? this.soft : this.mat; }
  bind() {
    const t = this.r?.tex;
    if (!t) return;
    if (this.r!.key.includes("|blob|")) {
      // no mipmaps: at grazing views the mip chain averages the blob with its white surround and it fades out
      if (t.generateMipmaps) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; }
      this.blob.map = t; this.mesh.material = this.blob; this.mesh.renderOrder = 0.5;
    }
    else { this.mat.map = t; this.soft.map = t; this.mesh.renderOrder = 0; }
  }
}

// ---------------- placements ----------------
export type Place = {
  key: string; draw: (p: Pen) => void; x: number; y: number; z: number;
  scale?: number; mirror?: boolean; yaw?: number; geo?: "body" | "swing"; roll?: number; size?: [number, number, number];
};
export type FxPlace = { key: string; cw: number; ch: number; draw: (p: Pen) => void; x: number; y: number; z: number; w: number; h: number; flat?: boolean; rot?: number; soft?: boolean };
/** sun = world direction TOWARD the sun (optional: when absent the scene's shadow-casting light is used) */
export type CamInfo = { pos: THREE.Vector3; right: THREE.Vector3; sun?: THREE.Vector3 };

const hh = (i: number, s = 0) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
const q = (v: number, n = 120) => Math.round(v * n) / n;
const vOf = (i: number) => (i * 7 + (i >> 2)) % 4;
/** head-shape seed: 7 shapes, so marching soldiers in step still share canvases */
const seedOf = (i: number) => ((i * 5 + 3) % 7) + 1;
/** drawing resolution by distance: [canvas w, h, scale from the 600 x 1000 design]; sized for the 1440 x 2560 final */
const tier = (d: number): [number, number, number] =>
  d < 3.2 ? [1800, 3000, 3.0] : d < 6.5 ? [1080, 1800, 1.8] : d < 16 ? [480, 800, 0.8] : [240, 400, 0.4];

// ---------------- light ----------------
const SUN = new THREE.Vector3(0.5, 0.75, -0.4).normalize();
const tmp = new THREE.Vector3();
let LNAME: "day" | "golden" = "day";
const sunOf = (root: THREE.Object3D) => {
  let s: THREE.DirectionalLight | null = null;
  root.traverse((o) => { if (!s && o instanceof THREE.DirectionalLight && o.castShadow) s = o; });
  return s as THREE.DirectionalLight | null;
};
/** the sun of the world that is calling: the attached root whose sun target sits on this camera's view axis */
const findSun = (cam: CamInfo, out: THREE.Vector3) => {
  if (cam.sun) return out.copy(cam.sun).normalize();
  let best: THREE.DirectionalLight | null = null, err = Infinity;
  for (const r of ROOTS) {
    if (!r.parent) continue;
    const s = sunOf(r);
    if (!s) continue;
    const d = tmp.copy(s.target.position).sub(cam.pos), e = Math.abs(d.dot(cam.right)) / (d.length() || 1);
    if (e < err) { err = e; best = s; }
  }
  return best ? out.copy(best.position).sub(best.target.position).normalize() : out;
};
/** canvas angle the sun comes FROM on an upright card facing the camera, in 45-degree steps (small texture cache) */
const light2D = (cam: CamInfo, mirror: boolean) => {
  const sx = SUN.dot(cam.right) * (mirror ? -1 : 1), sy = -SUN.y;
  return Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) * (Math.PI / 4);
};

/** front / side view and mirroring for someone at (x, z) walking along (dx, dz); fs = foreshortening of the walk */
const viewOf = (cam: CamInfo, x: number, z: number, dx: number, dz: number) => {
  const tx = cam.pos.x - x, tz = cam.pos.z - z, tl = Math.hypot(tx, tz) || 1;
  const c = (tx * dx + tz * dz) / tl;
  return { side: c < 0.57, mirror: dx * cam.right.x + dz * cam.right.z < 0, fs: Math.round(Math.sqrt(Math.max(0, 1 - c * c)) * 20) / 20 };
};

// ---------------- life: blinks and reaction timing ----------------
/** reference expression and action changes land 0-3 f before the word onset */
const LEAD = 2 / FPS;
/** eyelid 0 open .. 1 shut. Reference: gaps 0.5-2.3 s, 4-frame blink half / shut / shut / half, plus a blink across
 *  every expression swap (the shut frames hide the swap) */
const LID = [0.5, 1, 1, 0.5];
const SWAPS: Record<number, number[]> = { 1: [T_DONO], 2: [T_PERDER], 3: [T_PROBLEMA, T_PEEK] };
const lidAt = (t: number, i: number, swaps: number[] = []) => {
  const f = Math.round(t * FPS);
  for (const ts of swaps) { const k = f - Math.round((ts - LEAD) * FPS) + 1; if (k >= 0 && k < 4) return LID[k]; }
  let s = Math.round(-60 * hh(i, 9));
  for (let n = 0; s <= f && n < 400; n++) {
    const k = f - s;
    if (k >= 0 && k < 4) return LID[k];
    s += Math.round(15 + 54 * hh(i * 31 + n, 13)); // next blink 0.5-2.3 s later
  }
  return 0;
};
const fkey = (o: object) => JSON.stringify(o, (_k, v) => (typeof v === "number" ? q(v) : v));

type Who = { i: number; o: Outfit; okey: string };
/** one character drawing in the 600 x 1000 design space, sized by distance, lit from the scene's sun */
const person = (cam: CamInfo, who: Who, x: number, y: number, z: number, view: { side: boolean; mirror: boolean }, fo: FrontOpts, so: SideOpts, scale = 1): Place & { tierKey: string } => {
  const d = cam.pos.distanceTo(tmp.set(x, y + 1.2, z)) / scale;
  const [w, h, k] = tier(d);
  const mirror = view.side && view.mirror, light = light2D(cam, mirror), seed = seedOf(who.i);
  const f2: FrontOpts = { ...fo, light, seed }, s2: SideOpts = { ...so, light, seed };
  const key = view.side ? `S|${who.okey}|${fkey(s2)}` : `F|${who.okey}|${fkey(f2)}`;
  return {
    key, x, y, z, scale, mirror, tierKey: `${w}`,
    draw: (p) => (view.side ? bodySide(p, who.o, s2) : bodyFront(p, who.o, f2)),
    size: [w, h, k],
  };
};

/** ground shadow under a standing / sitting card (review rounds 2-4), multiply, blue-violet: a TIGHT contact pool right under
 *  the feet (~.5 on screen at the core) so nobody floats, plus by day (cards cast no real shadow) a lighter soft tail
 *  stretched AWAY from the sun, length ~1.6 m / tan(sun elevation), capped. Golden: world.ts casts real card shadows. */
const CONTACT: Record<"day" | "golden", [number, number, number]> = { day: [0.2, 0.21, 0.33], golden: [0.24, 0.2, 0.33] };
const TAIL: [number, number, number] = [0.42, 0.44, 0.62];
const toSrgb = (v: number) => { const c = clamp01(v); return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; };
const hexOf = (c: [number, number, number], k: number) => "#" + c.map((v) => Math.round(255 * toSrgb(1 - (1 - v) * k)).toString(16).padStart(2, "0")).join("");
const blob = (out: Stage, x: number, y: number, z: number, sc = 1, k = 1) => {
  const hl = Math.hypot(SUN.x, SUN.z) || 1, ox = -SUN.x / hl, oz = -SUN.z / hl, rot = Math.atan2(-ox, -oz);
  if (LNAME === "day") {
    const el = Math.asin(Math.min(0.99, Math.max(0.1, SUN.y)));
    const len = Math.min(2.4, Math.max(0.5, 1.6 / Math.tan(el))) * sc, h = len + 0.55 * sc, c = 0.3 * h; // feet at v = .2 of the card
    const tc = hexOf(TAIL, k);
    out.fx.push({ key: `blob|shadow|${tc}`, cw: 128, ch: 256, draw: (p) => fxShadow(p, tc), x: x + ox * c, y: y + 0.018, z: z + oz * c,
      w: 0.72 * sc, h, flat: true, rot });
  }
  const cc = hexOf(CONTACT[LNAME], k);
  out.fx.push({ key: `blob|contact|${cc}`, cw: 128, ch: 128, draw: (p) => fxContact(p, cc), x: x + ox * 0.03 * sc, y: y + 0.022, z: z + oz * 0.03 * sc,
    w: 0.52 * sc, h: 0.4 * sc, flat: true, rot });
};

// ---------------- crowd by shot ----------------
export type Stage = { places: Place[]; fx: FxPlace[] };


// ---------------- bet cast ----------------
const SKINS_ = ["#ffe2c2", "#f5c9a0", "#ecd0b6", "#c99067", "#8d5a3b"];
const OWNER: Outfit = { jacket: "#2b2f3e", pants: "#23262f", boots: "#17171b", hat: "hair", hair: "#191515", buttons: "#e8c45a", build: "stout", skin: "#f5c9a0", moustache: "#191515" };
const PLAYER = (v: number): Outfit => {
  const tees = ["#f7d117", "#1f9a4b", "#2c5fb3", "#f4f1ea", "#f7d117", "#1f9a4b", "#e2453c"], hairs = ["#2a201a", "#5a3b2a", "#191515", "#c9893a"];
  return { jacket: tees[v % 7], pants: ["#3b5b9a", "#3b3f52", "#d9c7a0", "#2f3a4f"][v % 4], boots: ["#f4f1ea", "#2a2a2a"][v % 2], hat: v % 5 === 3 ? "cap" : "hair", cap: "#2c5fb3", hair: hairs[v % 4], skin: SKINS_[(v * 3 + 1) % 5] };
};
/** phone screen flicker 0/1, changing every few frames, per person */
const flick = (t: number, i: number) => (Math.floor(t * FPS / (4 + (i % 3))) + i) % 3 === 0 ? 1 : 0;

/** S1: the owner, proud, presenting his tower on "dono" */
const owner = (cam: CamInfo, t: number, out: Stage) => {
  const [x, y, z] = OWNER_AT, on = t >= T_DONO - LEAD;
  const fo: FrontOpts = { mode: "stand", expr: on ? "grin" : "smile_closed", wave: on ? 0.7 : undefined, blink: lidAt(t, 1, SWAPS[1]) };
  out.places.push(person(cam, { i: 1, o: OWNER, okey: "owner" }, x, y, z, { side: false, mirror: false }, fo, {}));
  blob(out, x, y, z);
};

const coins = (out: Stage, t: number, x0: number, z0: number, i: number, t0: number) => {
  for (let c = 0; c < 3; c++) {
    const tau = t - (t0 + c * 0.13 + (i % 3) * 0.04);
    if (tau < 0 || tau > 1.4) continue;
    const x = x0 * (1 - 0.5 * tau) + (hh(i, c) - 0.5) * 1.6 * tau, y = 1.3 + 5.2 * tau - 1.6 * tau * tau, z = z0 + 16 * tau * tau + 2 * tau;
    const a = Math.round(((9 * tau + i + c) % (Math.PI * 2)) / (Math.PI / 6)) * (Math.PI / 6);
    out.fx.push({ key: `coin${a.toFixed(2)}`, cw: 300, ch: 300, draw: (p) => fxCoin(p, a), x, y, z, w: 0.5, h: 0.5 });
  }
  const b = t - t0;
  if (b >= 0 && b < 0.3) {
    const u = q(b / 0.3, 30);
    out.fx.push({ key: `burst${u}`, cw: 500, ch: 500, draw: (p) => fxBurst(p, u, "#ffe680"), x: x0 + 0.15, y: 1.3, z: z0 - 0.3, w: 1.1, h: 1.1 });
  }
};

/** S2: a row of Brazilians betting on their phones; on "perder" the money flies off to the tower */
const players = (cam: CamInfo, t: number, out: Stage) => {
  const spots: [number, number][] = [[-3.4, 0.4], [-2.0, -0.3], [-0.6, 0.5], [0.8, -0.2], [2.2, 0.4], [3.6, -0.1], [-1.3, 2.4], [1.5, 2.6], [3.0, 2.2], [-2.8, 2.7]];
  const lost = t >= T_PERDER - LEAD;
  spots.forEach(([x0, dz], i) => {
    const x = x0 * 0.78;
    const z = PLAYERS_Z + dz, kid = i === 4, o = kid ? { ...PLAYER(i), build: "kid" as const } : PLAYER(i);
    const happy: Expr[] = ["grin", "laugh", "smile", "grin", "laugh"], sad: Expr[] = ["shock", "nervous", "pained", "shock", "dazed"];
    const fo: FrontOpts = { mode: "stand", expr: lost ? sad[i % 5] : happy[i % 5], prop: ["phone", flick(t, i)], blink: lidAt(t, i + 20, SWAPS[2]), look: lost ? 0 : 1, facing: 0 };
    out.places.push(person(cam, { i: i + 20, o, okey: `pl${i}` }, x, D0, z, { side: false, mirror: false }, fo, {}, kid ? 0.8 : 1));
    blob(out, x, D0, z, kid ? 0.8 : 1);
    if (dz < 1) coins(out, t, x, z, i, T_PERDER - 0.05 + (i % 4) * 0.05);
  });
};

/** S3: one player, grinning at his phone; the owner lurks behind and sweats on "problema"; at the end the player's
 *  eyes slide over to him */
const close = (cam: CamInfo, t: number, out: Stage) => {
  const [x, , z] = CLOSE_AT, peek = t >= T_PEEK - LEAD;
  const fo: FrontOpts = { mode: "stand", expr: peek ? "neutral" : "grin", prop: ["phone", flick(t, 3)], blink: lidAt(t, 60, [T_PEEK]), look: peek ? -1 : 0.3, facing: 0 };
  out.places.push(person(cam, { i: 60, o: PLAYER(2), okey: "hero" }, x, D0, z, { side: false, mirror: false }, fo, {}));
  blob(out, x, D0, z);
  const [ox, , oz] = LURK_AT;
  const oe: Expr = peek ? "shock" : t >= T_PROBLEMA - LEAD ? "nervous" : "grin";
  const ofo: FrontOpts = { mode: "stand", expr: oe, blink: lidAt(t, 61, SWAPS[3]), look: 1, facing: 1, tilt: peek ? -4 : 3 };
  out.places.push(person(cam, { i: 61, o: OWNER, okey: "owner" }, ox, D0, oz, { side: false, mirror: false }, ofo, {}));
  blob(out, ox, D0, oz);
  // other players far behind, out of focus
  ([[3.5, -27], [5.2, -26.2], [-5.5, -25.5]] as const).forEach(([bx, bz], k) => {
    const bf: FrontOpts = { mode: "stand", expr: "grin", prop: ["phone", flick(t, k + 7)], blink: lidAt(t, 70 + k) };
    out.places.push(person(cam, { i: 70 + k, o: PLAYER(k + 4), okey: `bg${k}` }, bx, D0, bz, { side: false, mirror: false }, bf, {}));
    blob(out, bx, D0, bz);
  });
};

/** everything with a face in shot `id` at time t */
export const stage = (id: number, t: number, cam: CamInfo): Stage => {
  const out: Stage = { places: [], fx: [] };
  const s = SHOTS[id - 1];
  LNAME = s.light;
  findSun(cam, SUN);
  if (s.crowd === "owner") owner(cam, t, out);
  if (s.crowd === "players") players(cam, t, out);
  if (s.crowd === "close") close(cam, t, out);
  return out;
};
export { FPS, T_WAR, T_NOT, smooth, clamp01, T_SINK };
