import * as THREE from 'three';
import { BASE_PROPS, type BaseProp } from '../core/baseLayout';
import type { Bed, BedStage } from '../people/state';
import { SOIL_RIDGE, TIMBER_LIGHT, frameMatrix, jitter } from './base';
import { part, partsMaterial, partsMesh, type Part } from './props';

// What grows in the four fields (spec §6.5), drawn by bed: rough bare soil, tilled ridges, sprouts, then the full crop.
// Each field has one mesh a stage, built once; a bed's stage only toggles which one shows, so the crops grow by dawns
// (people/crops) without a rebuild. field3's bean poles stand at every stage, as they hide a crouched player whatever
// its bed (people/cover). The soil itself is part of the base (render/base).

/** The four stages a bed goes through, in order. */
export const BED_STAGES: readonly BedStage[] = ['bare', 'tilled', 'sown', 'ripe'];

/** The fields, field1..field4: beds[i] is FIELDS[i]'s. Each grows its own crop: wheat, cabbages, beans on poles, squash. */
const FIELDS = BASE_PROPS.filter((p) => p.kind === 'field');
/** The field of beans: its poles stand always. */
const POLES = 'field3';
const BEANS = FIELDS.findIndex((p) => p.id === POLES);
/** Metres between the plants along a row, by crop. */
const STEP = [0.3, 0.55, 0.6, 1.0];
/** A sprout's height: what a sown bed shows above the ridges. */
const SPROUT = 0.6;
/** The ridges' tops. */
const RIDGE_TOP = 0.16;

const CLOD = 0x5a4430;
const WEED = 0x6b7a3e;
const SPROUT_GREEN = 0x7fa64e;

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);

/** The rows across field `p`, in its frame: their z, a metre apart, filling its depth. */
const rowsOf = (p: BaseProp): number[] => {
  const rows = Math.floor(p.d - 0.5);
  return Array.from({ length: rows }, (_, r) => -((rows - 1) / 2) + r);
};

/** The plants along row `r` (at `z`) of field `p`, `step` apart: Phase 1's spacing, jittered. */
function plants(p: BaseProp, r: number, z: number, step: number): { x: number; z: number; i: number }[] {
  const n = Math.floor((p.w - 1.6) / step);
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: -(n * step) / 2 + i * step + (jitter(r, i) - 0.5) * step * 0.3,
    z: z + (jitter(i, r + 7) - 0.5) * 0.12,
    i,
  }));
}

const ridges = (p: BaseProp, out: Part[]): void => {
  for (const z of rowsOf(p)) out.push(part(box(p.w - 0.6, 0.12, 0.5), SOIL_RIDGE, [0, 0.1, z]));
};

/** Bare: the soil left rough, clods turned up across it and a weed here and there. */
function bare(p: BaseProp): Part[] {
  const out: Part[] = [];
  const across = Math.floor((p.w - 1.2) / 0.9);
  rowsOf(p).forEach((z, r) => {
    for (let i = 0; i <= across; i++) {
      const x = -(across * 0.9) / 2 + i * 0.9 + (jitter(r + 3, i) - 0.5) * 0.6;
      const zz = z + (jitter(i + 5, r) - 0.5) * 0.7;
      const size = 0.08 + 0.06 * jitter(i, r + 1);
      out.push(part(new THREE.IcosahedronGeometry(size, 0).scale(1, 0.45, 1), CLOD, [x, 0.08, zz], [0, jitter(r, i + 2) * 3, 0]));
      if ((i + r) % 7 === 3) out.push(part(new THREE.ConeGeometry(0.05, 0.16, 4), WEED, [x + 0.2, 0.14, zz - 0.1]));
    }
  });
  return out;
}

/** Tilled: the rows ridged up, ready to sow. */
function tilled(p: BaseProp): Part[] {
  const out: Part[] = [];
  ridges(p, out);
  return out;
}

/** Sown: the ridges, and a sprout SPROUT m tall every half metre or so along them (at the foot of the bean poles). */
function sown(p: BaseProp, crop: number): Part[] {
  const out: Part[] = [];
  ridges(p, out);
  const step = Math.max(STEP[crop], 0.5);
  const tall = SPROUT - RIDGE_TOP;
  rowsOf(p).forEach((z, r) => {
    for (const s of plants(p, r, z, step)) {
      const x = crop === BEANS ? s.x + 0.07 : s.x;
      out.push(part(new THREE.ConeGeometry(0.07, tall, 4), SPROUT_GREEN, [x, RIDGE_TOP + tall / 2, s.z], [0, jitter(s.i, r) * 2, 0]));
      out.push(part(new THREE.ConeGeometry(0.05, 0.28, 4), SPROUT_GREEN, [x + 0.05, 0.32, s.z], [0, 0, -0.5]));
    }
  });
  return out;
}

/** Ripe: Phase 1's full crop on the ridges, the beans' leaves without their poles (poles()). */
function ripe(p: BaseProp, crop: number): Part[] {
  const out: Part[] = [];
  ridges(p, out);
  const step = STEP[crop];
  rowsOf(p).forEach((z, r) => {
    for (const { x, z: zz, i } of plants(p, r, z, step)) {
      if (crop === 0) out.push(part(new THREE.ConeGeometry(0.06, 0.72, 4), 0xc9a84e, [x, 0.52, zz]));
      else if (crop === 1) out.push(part(new THREE.IcosahedronGeometry(0.22, 0).scale(1, 0.8, 1), 0x6c9a48, [x, 0.32, zz]));
      else if (crop === BEANS) out.push(part(new THREE.ConeGeometry(0.16, 0.62, 5), 0x4f7a3a, [x, 0.5, zz]));
      else {
        out.push(part(box(0.55, 0.05, 0.42), 0x5a8a3e, [x + 0.15, 0.2, zz], [0, jitter(r, i) * 3, 0]));
        out.push(part(new THREE.DodecahedronGeometry(0.2).scale(1, 0.75, 1), 0xd07a2a, [x - 0.15, 0.3, zz]));
      }
    }
  });
  return out;
}

/** field3's bean poles, where Phase 1's beans stood. */
function poles(p: BaseProp): Part[] {
  const out: Part[] = [];
  rowsOf(p).forEach((z, r) => {
    for (const s of plants(p, r, z, STEP[BEANS])) out.push(part(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 3), TIMBER_LIGHT, [s.x, 0.56, s.z]));
  });
  return out;
}

const BUILD: Record<BedStage, (p: BaseProp, crop: number) => Part[]> = { bare, tilled, sown, ripe };

/** Parts built in field `p`'s frame, turned into place in the world. */
function placed(p: BaseProp, parts: Part[]): Part[] {
  const m = frameMatrix(p);
  for (const q of parts) q.geo.applyMatrix4(m);
  return parts;
}

/**
 * The four fields' beds as drawn: a mesh for each stage of each field, named `<field>.<stage>`, of which update()
 * shows the bed's own, and field3's poles (`field3.poles`), always up. A stage that stands up (sprouts, a crop, the
 * poles) casts a shadow; the flat ones do not, so a bare field costs one draw.
 */
export class BedsView extends THREE.Group {
  private readonly material = partsMaterial();
  /** stages[i] is field i's meshes, by stage. */
  private readonly stages: Record<BedStage, THREE.Mesh>[] = [];

  constructor() {
    super();
    this.name = 'beds';
    FIELDS.forEach((p, crop) => {
      const byStage = {} as Record<BedStage, THREE.Mesh>;
      for (const stage of BED_STAGES) {
        const mesh = partsMesh(`${p.id}.${stage}`, placed(p, BUILD[stage](p, crop)), this.material);
        mesh.castShadow = stage === 'sown' || stage === 'ripe';
        mesh.visible = stage === 'bare';
        byStage[stage] = mesh;
        this.add(mesh);
      }
      this.stages.push(byStage);
      if (p.id === POLES) this.add(partsMesh(`${p.id}.poles`, placed(p, poles(p)), this.material));
    });
  }

  /** Shows each field's bed stage (beds[i] is field i + 1's); a field with no bed shows bare. Cheap every frame. */
  update(beds: readonly Bed[]): void {
    this.stages.forEach((byStage, i) => {
      const stage = beds[i]?.stage ?? 'bare';
      for (const s of BED_STAGES) if (byStage[s].visible !== (s === stage)) byStage[s].visible = s === stage;
    });
  }

  /** Frees every mesh's geometry and the one material. */
  dispose(): void {
    this.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.material.dispose();
  }
}
