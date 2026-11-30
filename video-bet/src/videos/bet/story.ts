// "Você é dono de uma bet" — 10 s test of the hook, flat characters in a 3D toon world.
//   S1 the owner in front of his tower HQ      | "Você é dono de uma bét."
//   S2 Brazilians on their phones, coins fly    | "Todo brasileiro que aposta com você, vai perder dinheiro."
//   S3 close on one player, the owner lurking   | "Seu único problema? Ele não pode perceber."
export const FPS = 30;
export const TOTAL = 300;
export const D0 = 0;
export type V3 = [number, number, number];

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };
export const easeOut = (u: number) => 1 - (1 - clamp01(u)) ** 4;

/** narration word onsets (s), from public/bet/words.json */
export const T_DONO = 0.684;
export const T_BET = 1.271;
export const T_TODO = 1.896;
export const T_PERDER = 4.068;
export const T_SEU = 5.363;
export const T_PROBLEMA = 6.04;
export const T_ELE = 7.113;
export const T_PERCEBER = 7.95;
export const T_PEEK = 9.0; // the player's eyes slide sideways: did he notice?
// names the template cast still imports
export const T_SINK = T_PERDER, T_WAR = T_PROBLEMA, T_NOT = T_PERCEBER;

// ---------------- shots ----------------
export type Light = "day" | "golden";
export type Crowd = "owner" | "players" | "close" | "none";
export type ShotDef = { id: number; a: number; b: number; light: Light; crowd: Crowd };
export const SHOTS: ShotDef[] = [
  { id: 1, a: 0, b: 56, light: "day", crowd: "owner" },
  { id: 2, a: 56, b: 158, light: "day", crowd: "players" },
  { id: 3, a: 158, b: TOTAL, light: "day", crowd: "close" },
];
export const XFADE: Record<number, number> = {};
export const FLASH_AT = 56;
export const shotAt = (f: number) => SHOTS.find((s) => f >= s.a && f < s.b) ?? SHOTS[SHOTS.length - 1];
export const layersAt = (f: number): { id: number; alpha: number }[] => {
  for (const s of SHOTS) {
    const x = XFADE[s.id];
    if (x && f >= s.a - x / 2 && f < s.a + x / 2) return [{ id: s.id - 1, alpha: 1 }, { id: s.id, alpha: (f - (s.a - x / 2) + 1) / (x + 1) }];
  }
  return [{ id: shotAt(f).id, alpha: 1 }];
};

// ---------------- the HQ tower ----------------
export const TOWER = { x: 0, z: 0, w: 22, d: 22, h: 72 };
/** where the plaza characters stand */
export const OWNER_AT: V3 = [0, D0, -92];
export const PLAYERS_Z = -52;
export const CLOSE_AT: V3 = [0.3, D0, -38];   // the player in S3
export const LURK_AT: V3 = [-1.5, D0, -35.3];   // the owner behind him in S3

// ---------------- camera ----------------
export type Cam = { pos: V3; look: V3; fov: number; roll: number };
type Shot = Partial<Cam> & { pos: V3; look: V3 };
type Key = { f: number; dur?: number; cut?: boolean; s: (f: number) => Shot };
export const glide = (u: number) => { const x = clamp01(u); return x * x * x * (x * (6 * x - 15) + 10); };
const mix = (a: Cam, b: Cam, k: number): Cam => ({
  pos: a.pos.map((v, i) => v + (b.pos[i] - v) * k) as V3, look: a.look.map((v, i) => v + (b.look[i] - v) * k) as V3,
  fov: a.fov + (b.fov - a.fov) * k, roll: a.roll + (b.roll - a.roll) * k,
});
const full = (c: Shot): Cam => ({ fov: 40, roll: 0, ...c });
const run = (keys: Key[], f: number) => {
  let cur = full(keys[0].s(f));
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (f < k.f) break;
    cur = k.cut ? full(k.s(f)) : mix(cur, full(k.s(f)), glide((f - k.f) / (k.dur ?? 24)));
  }
  return cur;
};
/** every hold creeps in with a slow zoom */
const dolly = (pos: V3, look: V3, f: number, f0: number, rate = 0.0025, rest: Partial<Cam> = {}): Shot => {
  const k = Math.exp(-rate * Math.max(0, f - f0)), fov = rest.fov ?? 40;
  return { pos, look, ...rest, fov: (360 / Math.PI) * Math.atan(Math.tan((fov * Math.PI) / 360) * k) };
};
const fP = (t: number) => Math.round(t * FPS);

const CAMS: Record<number, Key[]> = {
  // hook: low behind... in front of the owner, tilting up his tower on "bet"
  1: [
    { f: 0, s: (f) => dolly([0.4, 1.35, -97.2], [0, 1.6, -90], f, 0, 0.003, { fov: 46, roll: 0.02 }) },
    { f: fP(T_BET) - 6, dur: 22, s: (f) => dolly([0.6, 1.0, -98], [0, 38, 0], f, fP(T_BET), 0.0015, { fov: 58, roll: 0.04 }) },
  ],
  // the players: a row of Brazilians on their phones, the tower behind them
  2: [{ f: 56, s: (f) => dolly([0.3, 1.75, -60.2], [0, 2.9, -42], f, 56, 0.0022, { fov: 54, roll: -0.03 }) }],
  // close on one player; the owner lurks behind him
  3: [
    { f: 150, s: (f) => dolly([0.9, 1.65, -40.6], [-0.6, 1.55, -36], f, 150, 0.0028, { fov: 44, roll: 0.03 }) },
    { f: fP(T_PERCEBER) - 2, cut: true, s: (f) => dolly([0.95, 1.66, -40.5], [-0.95, 1.62, -35], f, fP(T_PERCEBER), 0.003, { fov: 44, roll: -0.05 }) },
  ],
};
/** impact kicks: flip sign every frame, decay over 7 frames */
const KICKS = [T_PERDER, T_PERCEBER];
export const kickAt = (t: number) => {
  for (const k of KICKS) { const n = Math.round((t - k) * FPS); if (n >= 0 && n < 7) return (n % 2 ? -1 : 1) * (1 - n / 7); }
  return 0;
};
export const camAt = (id: number, f: number): Cam => {
  const c = run(CAMS[id], f), a = kickAt(f / FPS);
  if (!a) return c;
  const d: V3 = [c.look[0] - c.pos[0], c.look[1] - c.pos[1], c.look[2] - c.pos[2]];
  const L = Math.hypot(...d), h = Math.hypot(d[0], d[2]) || 1;
  const m = (3 / 640) * Math.tan((c.fov * Math.PI) / 360) * L * a * 2.5;
  return { ...c, look: [c.look[0] - (d[2] / h) * m, c.look[1] + 0.6 * m, c.look[2] + (d[0] / h) * m], roll: c.roll + a * 0.006 };
};

// ---------------- lens blur per beat (cInf px at 1080; 0 = sharp) ----------------
export type Dof = { f: number; dur?: number; cInf: number; focus?: (f: number) => V3 };
export const DOF: Dof[] = [
  { f: 0, cInf: 12, focus: () => [0, 1.7, -92] },
  { f: fP(T_BET) - 6, dur: 20, cInf: 0 },
  { f: 56, cInf: 9, focus: () => [0, 1.5, PLAYERS_Z] },
  { f: 158, cInf: 13, focus: () => [CLOSE_AT[0], 1.7, CLOSE_AT[2]] },
  { f: fP(T_PROBLEMA), dur: 14, cInf: 12, focus: () => [LURK_AT[0], 1.7, LURK_AT[2]] },
  { f: fP(T_ELE), dur: 10, cInf: 13, focus: () => [CLOSE_AT[0], 1.7, CLOSE_AT[2]] },
];
export const dofAt = (f: number) => {
  let i = 0; while (i + 1 < DOF.length && f >= DOF[i + 1].f) i++;
  const d = DOF[i], p = DOF[Math.max(0, i - 1)];
  const k = d.dur ? Math.min(1, (f - d.f) / d.dur) : 1;
  return { cInf: p.cInf + (d.cInf - p.cInf) * k, focus: d.focus ?? p.focus };
};
export type Fg = { a: number; b: number; kit: string; pos: V3; s?: number; yaw?: number };
export const FOREGROUND: Fg[] = [];
// template compat (unused here)
export const FLOOR_H = [0];
export const CURVE = 0;
export const towerState = (_id: number, _t: number) => ({ floors: 0, tilt: 0, sink: 0, scaffold: false });
