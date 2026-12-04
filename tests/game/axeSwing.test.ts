import { expect, test } from 'vitest';
import { MID, cellCenter, cellIdx } from '../../src/core/grid';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { AxeSwingSystem, KICK, type AxeHost } from '../../src/game/axeSwing';
import type { Interaction } from '../../src/game/interact';
import type { StepFrame } from '../../src/game/system';
import { AXE_SWING, BRAM_HUSK } from '../../src/story/axeSwing';
import type { HuskView } from '../../src/story/beat';
import { S9 } from '../../src/story/script/s9';

// Beta 15e: the axe swung at a Husk (§8.2), on a stand-in night.

const W = createWorld(7);
const walls = wallsAt(W, { day: 2, phase: 'night', t: 30 }, { coreDoorOpen: false });
const c = cellCenter(cellIdx(MID - 20, MID - 20));
const TP = { day: 2, phase: 'night' as const, t: 30 };
const frame = (dt = 0.1): StepFrame => ({ dt, tp: TP } as unknown as StepFrame);

function rig(husks: HuskView[], held = true) {
  const did: string[] = [];
  const host: AxeHost = {
    held: () => held,
    player: { x: c.x, z: c.z, yaw: 0 },
    night: {
      views: () => husks,
      walls,
      strike: (id, x, z) => did.push(`strike ${id} from ${x.toFixed(1)},${z.toFixed(1)}`) > 0,
      reach: (id) => did.push(`reach ${id}`) > 0,
    },
    speak: (id, text) => void did.push(`say ${id} ${text}`),
    swing: () => void did.push('whoosh'),
    hit: () => void did.push('thunk'),
    blocked: () => false,
  };
  return { sys: new AxeSwingSystem(host), did };
}

const swing: Interaction = { kind: 'story', use: 'axeSwing', prompt: 'Swing the axe', verb: 'Swing' };

test('offered only with an axe in hand and a Husk in reach; the anchor is on the Husk, above the firebrand', () => {
  const husk: HuskView = { id: 2, x: c.x, z: c.z - 1.5, mode: 'chase' };
  expect(rig([husk], false).sys.anchors(TP)).toEqual([]);
  expect(rig([], true).sys.anchors(TP)).toEqual([]);
  const [a] = rig([husk]).sys.anchors(TP);
  expect(a).toMatchObject({ x: husk.x, z: husk.z, priority: AXE_SWING.priority, target: swing });
});

test('a swing strikes the Husk with a whoosh and a thunk, then waits its cooldown; the view jolts and the body swings', () => {
  const { sys, did } = rig([{ id: 2, x: c.x, z: c.z - 1.5, mode: 'chase' }]);
  expect(sys.use({ kind: 'story', use: 'swing', prompt: '', verb: '' }, frame())).toBe(false); // the firebrand's is not ours
  expect(sys.use(swing, frame())).toBe(true);
  expect(did).toEqual(['whoosh', `strike 2 from ${c.x.toFixed(1)},${c.z.toFixed(1)}`, 'thunk']);
  expect(sys.kick()).toBeCloseTo(KICK, 6);
  expect(sys.swinging).toBe(true);
  expect(sys.anchors(TP)).toEqual([]); // cooling down
  sys.use(swing, frame());
  expect(did.length).toBe(3);
  for (let i = 0; i < 11; i++) sys.step(frame()); // past the 1 s cooldown
  expect(sys.kick()).toBe(0);
  expect(sys.swinging).toBe(false);
  expect(sys.anchors(TP).length).toBe(1);
});

test("NPC_05: the swing stops Bram's Husk and its plate says S9 bram.wood; no strike, no thunk", () => {
  const { sys, did } = rig([{ id: 2, x: c.x, z: c.z - 0.8, mode: 'chase' }, { id: BRAM_HUSK, x: c.x, z: c.z - 2, mode: 'patrol' }]);
  sys.use(swing, frame());
  expect(did).toEqual(['whoosh', `reach ${BRAM_HUSK}`, `say ${BRAM_HUSK} ${S9['bram.wood']}`]);
  expect(S9['bram.wood']).toBe('Wood…');
});
