import { setJob, setShape, type SetSpec } from './paint/pbr';
import { setSpec } from './paint/sets';

// The game's textures, painted procedurally into RGBA bytes, so the same pixels come out in the browser, in a worker and
// in Node. Pure: no three.js, no DOM. Each texture is a job that paints one unit at a time (a row, or one group of
// stamps), so it can stop between units: textureBank paints it in a worker, or in short slices on the page's thread.
// A texture is asked for by its key: one of the seven legacy names, whose bytes are the ones textures.ts painted before
// the painters moved here (tests/render/texturePins.ts pins them), or a texture set's `${name}@${side}` (paint/sets),
// its maps back to back. Any change to what a painter paints bumps PAINT_VERSION, which empties the browser's cache of
// the old bytes (paintCache).

/**
 * The version of every painter's bytes: the cache keeps only this version's records. 2: the texture sets. 3: the Husk's
 * stone and root. 4: the yard's mask keeps grass off the runner test's start line. 5: and off the foot of the base's walls.
 * 6: weathered masonry, timber, foliage and character surfaces. 7: yard turf, soils, field furrows and roofs.
 * 8: knotted oak. 9: lime-pointed stone and trowelled plaster. 10: shale, clay and tree canopies.
 * 11: eroded masonry, worn paving, slide rails and maze foliage.
 */
export const PAINT_VERSION = 11;

export type PaintName = 'stone' | 'floor' | 'grass' | 'groove' | 'burrow' | 'vine' | 'paper';

/** A texture to paint: a legacy name, or a texture set at a side, `${name}@${side}` (setKey). */
export type PaintKey = PaintName | `${string}@${number}`;

/** A texture's width and height, and how many maps of w × h RGBA its bytes hold, back to back. */
export interface PaintShape { w: number; h: number; maps: number }

/**
 * The textures makeTextures builds, in its order: the page's warm list (main.ts and the look pages prepare these). The
 * legacy 'stone' and 'floor' are left out, worn by nothing since look C (s3 ledger 204): their painters stay, pinned, and
 * paint only when asked by name.
 */
export const PAINT_NAMES: readonly WornPaintName[] = ['grass', 'groove', 'burrow', 'vine', 'paper'];

/** A legacy texture something still wears, one makeTextures builds: every legacy name but 'stone' and 'floor'. */
export type WornPaintName = Exclude<PaintName, 'stone' | 'floor'>;

export const PAINT_SIZE: Record<PaintName, { w: number; h: number }> = {
  stone: { w: 512, h: 512 },
  floor: { w: 512, h: 512 },
  grass: { w: 256, h: 256 },
  groove: { w: 128, h: 128 },
  burrow: { w: 256, h: 256 },
  vine: { w: 256, h: 512 },
  paper: { w: 256, h: 256 },
};

/**
 * A stand-in colour (RGBA, 0..255) for a texture not painted yet: its painted pixels' mean colour. The cut-out ones (the
 * burrow's mark and the ivy, both drawn with an alpha test) stand in as clear, so nothing shows until they are painted.
 */
export const PAINT_FLAT: Record<PaintName, readonly [number, number, number, number]> = {
  stone: [206, 200, 189, 255],
  floor: [99, 92, 83, 255],
  grass: [56, 83, 38, 255],
  groove: [78, 61, 52, 255],
  burrow: [88, 67, 49, 0],
  vine: [149, 173, 135, 0],
  paper: [200, 185, 152, 255],
};

/** A texture being painted into `out`: each step() paints one unit (a row, or one group of stamps); false when done. */
export interface PaintJob {
  readonly out: Uint8Array<ArrayBuffer>;
  step(): boolean;
}

/** Whether the key is one of the seven legacy names. */
export const isPaintName = (key: string): key is PaintName => Object.hasOwn(PAINT_SIZE, key);

/**
 * A set key's set and side. Throws for a key no painter knows: no set of that name, or a side that is not a whole
 * number above 0 written plainly (so each set and side has one key).
 */
function setOf(key: string): { spec: SetSpec; side: number } {
  const at = key.lastIndexOf('@');
  const spec = at > 0 ? setSpec(key.slice(0, at)) : null;
  const side = Number(key.slice(at + 1));
  const plain = Number.isInteger(side) && side >= 1 && String(side) === key.slice(at + 1);
  if (!spec || !plain) throw new Error(`no painter paints ${key}`);
  return { spec, side };
}

/** The texture's shape (a legacy texture has one map). Throws for a key no painter knows. */
export function paintShape(key: PaintKey): PaintShape {
  if (isPaintName(key)) return { ...PAINT_SIZE[key], maps: 1 };
  const { spec, side } = setOf(key);
  return setShape(spec, side);
}

/** The job that paints the texture. Throws for a key no painter knows. */
export function paintJob(key: PaintKey): PaintJob {
  if (isPaintName(key)) {
    const { w, h } = PAINT_SIZE[key];
    return PAINTERS[key](w, h);
  }
  const { spec, side } = setOf(key);
  const { w, h } = setShape(spec, side);
  return setJob(spec, w, h);
}

/** The texture's bytes, painted at once. */
export function paintAll(key: PaintKey): Uint8Array<ArrayBuffer> {
  const job = paintJob(key);
  while (job.step());
  return job.out;
}

/** Writes r, g, b (0..1) and optionally a (0..1, default 1) for texel (u, v) in 0..1, v = 0 at the top. */
type Painter = (u: number, v: number, x: number, y: number, out: number[]) => void;

/** A texel painter's job: one row per step. */
function paint(w: number, h: number, painter: Painter): PaintJob {
  const data = new Uint8Array(w * h * 4);
  const px = [0, 0, 0, 1];
  let y = 0;
  return {
    out: data,
    step() {
      if (y >= h) return false;
      for (let x = 0; x < w; x++) {
        px[3] = 1;
        painter(x / w, y / h, x, y, px);
        const i = (y * w + x) * 4;
        for (let k = 0; k < 4; k++) data[i + k] = Math.round(clamp01(px[k]) * 255);
      }
      y++;
      return y < h;
    },
  };
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const wrap = (i: number, p: number): number => ((i % p) + p) % p;

function hash(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise with px × py lattice cells over the unit square, wrapping so textures tile. */
function noise(u: number, v: number, px: number, py: number, s: number): number {
  const x = u * px, y = v * py;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const xa = wrap(x0, px), xb = wrap(x0 + 1, px), ya = wrap(y0, py), yb = wrap(y0 + 1, py);
  const a = hash(xa, ya, s), b = hash(xb, ya, s), c = hash(xa, yb, s), d = hash(xb, yb, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal noise, 0..1, doubling the lattice each octave. */
function fbm(u: number, v: number, px: number, py: number, octaves: number, s: number): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u, v, px << o, py << o, s + o);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

/** 4 m of light, slightly warm ashlar: four 1 m courses of 2 m blocks, offset per course. Sector tint comes from colour. */
const stone: Painter = (u, v, x, y, out) => {
  const course = Math.floor(v * 4);
  const cv = v * 4 - course;
  const bu = u * 2 + [0, 0.5, 0.25, 0.75][course];
  const col = Math.floor(bu);
  const cu = bu - col;
  const edge = Math.min(cv, 1 - cv, cu * 2, (1 - cu) * 2); // metres to the nearest joint
  const grain = fbm(u, v, 12, 12, 4, 3) - 0.5;
  const streak = fbm(u, v, 32, 3, 2, 7) - 0.5; // rain stains run down the face
  let val: number;
  if (edge < 0.03) {
    val = 0.42 + grain * 0.12;
  } else {
    const block = 0.84 + (hash(wrap(col, 2), course, 11) - 0.5) * 0.18;
    const bevel = 0.84 + 0.16 * smooth(0.03, 0.12, edge);
    val = block * bevel + grain * 0.26 + streak * 0.1 + (hash(x, y, 5) - 0.5) * 0.05;
  }
  out[0] = val;
  out[1] = val * 0.97;
  out[2] = val * 0.92;
};

/** 4 m (one cell) of worn flagstones: 1 m slabs, alternate rows offset half a slab. */
const floor: Painter = (u, v, x, y, out) => {
  const row = Math.floor(v * 4);
  const rv = v * 4 - row;
  const bu = u * 4 + (row % 2) * 0.5;
  const col = Math.floor(bu);
  const cu = bu - col;
  const edge = Math.min(rv, 1 - rv, cu, 1 - cu); // metres to the nearest joint
  const dirt = fbm(u, v, 4, 4, 4, 21);
  const grain = fbm(u, v, 32, 32, 3, 23) - 0.5;
  let val: number;
  if (edge < 0.015) val = 0.3 + grain * 0.1;
  else val = (0.78 + (hash(wrap(col, 4), row, 29) - 0.5) * 0.14) * (0.8 + 0.2 * smooth(0.015, 0.05, edge));
  val *= 0.82 + 0.3 * (dirt - 0.5);
  val += grain * 0.14 + (hash(x, y, 31) - 0.5) * 0.04;
  out[0] = val * 0.62;
  out[1] = val * 0.58;
  out[2] = val * 0.52;
};

/** 2 m of matted grass. Turn and bunch the short blades into tufts, with fine straw breaking up the cool roots. */
const grass: Painter = (u, v, x, y, out) => {
  const patch = fbm(u, v, 11, 13, 3, 41) - 0.5, tuft = noise(u, v, 25, 23, 49);
  const cross = noise(u + 0.043 * patch, v, 112, 31, 43), along = noise(u, v + 0.043 * patch, 32, 107, 48);
  const blade = cross + (along - cross) * smooth(0.22, 0.78, tuft) - 0.5;
  const dry = noise(u, v, 55, 57, 57) - 0.5 + 0.62 * blade;
  const val = 1 + 0.26 * patch + 0.31 * blade + 0.17 * (hash(x, y, 47) - 0.5);
  out[0] = (0.217 + 0.132 * dry) * val;
  out[1] = (0.323 + 0.021 * dry) * val;
  out[2] = (0.149 - 0.014 * dry) * val;
};

/** 2 m of shift-wall track along u: a dark channel between two worn rails, with a joint every metre. */
const groove: Painter = (u, v, x, y, out) => {
  const d = Math.abs(v - 0.5) * 2; // 0 on the centre line, 1 at the strip's edge
  const grime = fbm(u, v, 8, 2, 3, 51) - 0.5;
  const score = noise(u, v, 3, 91, 59) - 0.5;
  let rust = smooth(-0.28, 0.22, grime + 0.36 * score), val: number;
  if (d < 0.78) {
    val = 0.215 + 0.16 * grime + 0.081 * score;
    val *= 1 - 0.49 * smooth(0.57, 0.78, d); // deep shadow just under the running face
    // A tie every half metre. Work in metres on both axes so the round fasteners stay round.
    const along = (u * 2) % 0.5 - 0.25;
    if (Math.abs(along) <= 0.0625) {
      val = 0.37 + grime * 0.14 + (hash(x, y >> 4, 71) - 0.5) * 0.05;
      if (along < -0.04) val *= 1.37;
      if (along > 0.04) val *= 0.52;
      const across = (d - 0.55) * 0.35;
      const r2 = along * along + across * across;
      if (r2 < 0.04 ** 2) {
        val = r2 < 0.028 ** 2 ? 0.56 - 6 * along : 0.12;
        rust *= 0.41;
      }
    } else if (Math.abs(along) < 0.094) val *= 0.57;
  } else {
    const contact = 1 - smooth(0.02, 0.075, Math.abs(d - 0.85));
    val = 0.23 + 0.09 * grime + 0.05 * score + contact * (0.31 + 0.16 * score);
    rust *= 1 - 0.96 * contact;
  }
  if ((u * 2) % 1 < 0.02) val *= 0.48;
  val += (hash(x, y, 53) - 0.5) * 0.044;
  out[0] = val * (0.94 + 0.38 * rust);
  out[1] = val * (0.96 - 0.09 * rust);
  out[2] = val * (1 - 0.41 * rust);
};

const TAU = Math.PI * 2;
/** How far angle a is from b, in -π..π. */
const angleOff = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const BURROW_CRACKS = 7;
const BURROW_ROOTS = 3;

/**
 * A burrow's mark: a ragged patch of churned earth on a clear ground, a light rim of thrown-up soil so it reads
 * against the flagstones by day, a dark hollow in the middle, cracks running out from it and pale roots split across.
 */
const burrow: Painter = (u, v, x, y, out) => {
  const dx = u - 0.5, dy = v - 0.5;
  const r = Math.hypot(dx, dy), theta = Math.atan2(dy, dx);
  const edge = 0.4 + 0.07 * (noise((theta + Math.PI) / TAU, 0.5, 9, 1, 81) - 0.5) * 2;
  out[3] = 1 - smooth(edge - 0.03, edge, r); // the clear ground still gets the soil colour, so mips never fringe dark
  const grain = fbm(u, v, 10, 10, 3, 83) - 0.5;
  let val = 0.3 + grain * 0.16 + (hash(x, y, 85) - 0.5) * 0.06;
  val += 0.2 * smooth(edge - 0.12, edge - 0.04, r); // the rim of thrown-up soil
  val *= 0.15 + 0.85 * smooth(0.06, 0.18, r); // the hollow
  for (let k = 0; k < BURROW_CRACKS; k++) {
    // A jagged line out from the hollow, thinning as it goes, and stopping short of the rim on some.
    const a = (k + hash(k, 0, 87) * 0.7) * (TAU / BURROW_CRACKS) + 0.05 * Math.sin(r * 70 + k * 3);
    const reach = edge * (0.6 + 0.4 * hash(k, 3, 87));
    if (r < reach && Math.abs(angleOff(theta, a)) * r < 0.002 + 0.009 * (1 - r / reach)) val *= 0.25;
  }
  let root = 0;
  for (let k = 0; k < BURROW_ROOTS; k++) {
    const a = hash(k, 1, 89) * Math.PI;
    const along = dx * Math.cos(a) + dy * Math.sin(a), across = -dx * Math.sin(a) + dy * Math.cos(a);
    const off = (hash(k, 2, 89) - 0.5) * 0.35 + 0.012 * Math.sin(along * 16 + k * 2);
    if (Math.abs(across - off) < 0.0045 + 0.002 * Math.sin(along * 40) && r > 0.12) root = 1;
  }
  const rgb = root ? [0.62, 0.53, 0.38] : [val * 1.0, val * 0.76, val * 0.55];
  out[0] = rgb[0];
  out[1] = rgb[1];
  out[2] = rgb[2];
};

/** Parchment with blotches, a darkened border and faint ruling. */
const paper: Painter = (u, v, x, y, out) => {
  const blot = fbm(u, v, 6, 6, 4, 61);
  const border = smooth(0, 0.12, Math.min(u, v, 1 - u, 1 - v));
  const ruled = v > 0.12 && v < 0.9 && Math.abs(((v * 256) % 22) - 11) > 10.4 ? 0.93 : 1;
  const val = (0.78 + 0.22 * border) * (0.9 + 0.2 * (blot - 0.5)) * ruled + (hash(x, y, 67) - 0.5) * 0.03;
  out[0] = val * 0.92;
  out[1] = val * 0.85;
  out[2] = val * 0.7;
};

/** How many strands of ivy trail down from the crown. */
const VINE_STRANDS = 11;

/**
 * Hanging ivy on a transparent ground: a leafy crown along the top and strands trailing down. Leaves are
 * light grey-green so the moss colour they are drawn with sets the hue. Its units are the crown, then each strand in
 * turn, all drawing on one seeded sequence, so the bytes are the same however the job is stepped.
 */
function paintVine(w: number, h: number): PaintJob {
  const data = new Uint8Array(w * h * 4);
  // The entire crown is one paint step. Round and clamp directly into the same buffer.
  const pixels = new Uint8ClampedArray(data.buffer);
  const put = (x: number, y: number, val: number, warmth = 0) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const i = (y * w + x) * 4, light = val * 255;
    pixels[i] = light * (0.86 + warmth);
    pixels[i + 1] = light;
    pixels[i + 2] = light * (0.78 - warmth);
    pixels[i + 3] = 255;
  };
  const leaf = (cx: number, cy: number, r: number, shade: number, side = 0) => {
    // This card doubles as the player's view through a hiding place. Keep the ellipse and all gaps in the
    // strands intact. Aim the folded midrib away from its stem without advancing the placement sequence.
    const tilt = hash(cx, cy, 101);
    const angle = side ? side * (0.45 + 0.9 * tilt) : (tilt - 0.5) * 2.8;
    const alongX = Math.sin(angle), alongY = Math.cos(angle), warmth = (hash(cx, cy, 103) - 0.5) * 0.2;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const dx = (x - cx) / r, dy = (y - cy) / (r * 0.8);
        const d2 = dx * dx + dy * dy;
        if (d2 > 1) continue;
        const along = dx * alongX + dy * alongY, across = dx * alongY - dy * alongX;
        const vein = Math.max(0, 1 - Math.abs(across) * r);
        const fold = (across > 0 ? 0.14 : -0.14) * (1 - d2);
        put(x, y, shade * (0.94 - 0.24 * d2 + 0.12 * along + fold + 0.22 * vein), warmth);
      }
    }
  };
  let k = 0;
  const rnd = () => hash(k++, 0, 71);
  const crown = () => {
    for (let i = 0; i < 160; i++) leaf(rnd() * w, rnd() * h * 0.16, 7 + rnd() * 9, 0.7 + rnd() * 0.3);
  };
  const strand = (s: number) => {
    const x0 = (s + 0.3 + rnd() * 0.4) * (w / VINE_STRANDS);
    const len = h * (0.35 + rnd() * 0.6);
    const amp = 3 + rnd() * 6, freq = 0.02 + rnd() * 0.03, phase = rnd() * 6.28;
    for (let y = 0; y < len; y++) {
      const x = x0 + Math.sin(y * freq + phase) * amp;
      put(Math.round(x), y, 0.5);
      put(Math.round(x) + 1, y, 0.45);
      if (y % 7 === 0) {
        const side = rnd() < 0.5 ? -1 : 1;
        leaf(x + side * (3 + rnd() * 6), y, 5 + rnd() * 6 * (1 - y / len) + 2, 0.65 + rnd() * 0.35, side);
      }
    }
  };
  /** -1: the crown is next; then each strand by its number. */
  let unit = -1;
  return {
    out: data,
    step() {
      if (unit >= VINE_STRANDS) return false;
      if (unit < 0) crown();
      else strand(unit);
      unit++;
      return unit < VINE_STRANDS;
    },
  };
}

/** Every texture's job, by name: a texel painter one row at a time, or the ivy's own stamps. */
const PAINTERS: Record<PaintName, (w: number, h: number) => PaintJob> = {
  stone: (w, h) => paint(w, h, stone),
  floor: (w, h) => paint(w, h, floor),
  grass: (w, h) => paint(w, h, grass),
  groove: (w, h) => paint(w, h, groove),
  burrow: (w, h) => paint(w, h, burrow),
  vine: paintVine,
  paper: (w, h) => paint(w, h, paper),
};
