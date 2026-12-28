import { expect, test } from 'vitest';
import { YARD_CENTRE, cellIdx, edgeCells } from '../../src/core/grid';
import { tpAt } from '../../src/core/hours';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { SECTORS, sectorOfCell } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { newPeople, setFlag } from '../../src/people/state';
import { newPieceRun } from '../../src/story/beats/setPieces';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { newStory } from '../../src/story/state';
import { pinAt, surveyChart, vaultTimer, zoneCount, zoneLines } from '../../src/ui/mapSurvey';
import { gridToCanvas, MAP_SPANS, PAD } from '../../src/ui/pen';

const w = createWorld(4);
function rig() {
  const own = new MapMemory(), run = newRun();
  run.pages[0] = run.pages[1] = true;
  const ctx = { dev: newDev(), pieces: newPieceRun(), people: newPeople(), story: newStory(), pink: SECTORS[1]!.name };
  const chart = (day = 2, time = '06:00', here = YARD_CENTRE) => surveyChart(w, own, run, tpAt(day, time), ctx, here, null);
  return { own, run, ctx, chart };
}

test('day one marks the button, the base, four gates and two actual vault approaches without filling in the walls', () => {
  const { chart, own } = rig();
  const day1 = chart(1);
  expect(day1.marks.map(m => m.id)).toEqual(['v0', 'v1', 'base', 'N', 'E', 'S', 'W', 'piece0']);
  expect(day1.marks.at(-1)!.detail).toContain('Press the button');
  expect(day1.sealed).toBe(false);
  expect(day1.zones.map(z => z.total)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(day1.vaults[0]).toContain('night 2 · 00:00–03:00');
  const v = w.vaults[0]!;
  expect(day1.marks[0]!.cell).toBe(edgeCells(v.door).find(c => c !== v.cell));
  const now = chart(2, '01:00').marks[0]!;
  expect(now.cell).toBe(v.cell);
  expect(now.detail).toContain('Leave');
  expect(chart(2, '05:01').vaults[0]).toContain('night 4');
  expect(own.version).toBe(0);
});

test('door countdown accounts for a patched opening and never sends a player past night 7', () => {
  const v = { ...w.vaults[1]!, window: 0.5 };
  expect(vaultTimer(v, tpAt(2, '00:00'))).toContain('01:30–03:00 · Wait');
  expect(vaultTimer(v, tpAt(2, '01:45'))).toContain('Leave');
  expect(vaultTimer(v, tpAt(6, '03:00'))).toBe('—');
  expect(vaultTimer(v, tpAt(7, '06:00'))).toBe('—');
});

test('reading clues adds only the next page, then the way back to the terminal and the exit', () => {
  const { chart, run, ctx } = rig();
  const inside = () => chart(2, '08:00', w.base.sealed.inside).marks.map(m => m.id);
  expect(chart().marks.map(m => m.id)).not.toContain('root');
  run.pages[2] = run.pages[3] = true;
  expect(chart().marks[0]).toMatchObject({ id: 'root', cell: w.base.sealed.outside });
  expect(inside()).toContain('p4');
  expect(inside()).not.toContain('p5');
  run.pages[4] = true;
  expect(inside()).toContain('p5');
  run.pages[5] = true;
  expect(inside()).toEqual(expect.arrayContaining(['return', 'exit']));
  ctx.story.lift.door = true;
  expect(inside()).not.toContain('return');
});

test('six puzzles, mementos and personal sight count independently. Solving C reveals landmarks without crediting them', () => {
  const { ctx, chart, own } = rig();
  const { dev, people } = ctx;
  expect(chart().marks.filter(m => m.id.startsWith('piece'))).toHaveLength(6);
  expect(chart().marks.filter(m => m.id.startsWith('memory'))).toHaveLength(6);
  const at = tpAt(2, '12:00');
  appendEntry(dev, entryAt(dev, at, 'said', 'piece.doors.predict.0', 'b'));
  expect(chart().zones[1]).toMatchObject({ total: 1, investigated: true, secret: false });
  appendEntry(dev, entryAt(dev, at, 'setpiece', 'doors', 'right'));
  setFlag(people, 'survey.memory.1', 2);
  own.markSeen([w.landmarks.find(l => l.zone === 1)!.cell], 0);
  expect(chart().zones[1]!.total).toBe(4);
  // The doors' secret names Cass, whose memory is at zone A's statue; the button's names Oren, at zone B's fountain.
  expect(chart().marks.find(m => m.id === 'memory0')!.label).toContain('Cass');
  expect(chart().marks.find(m => m.id === 'memory1')!.label).not.toContain('Oren');
  appendEntry(dev, entryAt(dev, at, 'setpiece', 'corridor', 'lap3'));
  const known = chart();
  expect(known.marks.filter(m => m.id.startsWith('land'))).toHaveLength(w.landmarks.length - 6);
  expect(known.marks.some(m => m.label.includes('Ivo'))).toBe(true);
  expect(known.zones[2]).toMatchObject({ landmarks: 0, memory: false, total: 2 });
  expect(known.zones[3]!.total).toBe(0);
  appendEntry(dev, entryAt(dev, at, 'setpiece', 'button', 'press', 2));
  appendEntry(dev, entryAt(dev, tpAt(3, '06:00'), 'setpiece', 'button', 'press'));
  expect(chart(3).zones[0]!.secret).toBe(false);
  appendEntry(dev, entryAt(dev, tpAt(3, '07:00'), 'setpiece', 'button', 'press', 2));
  expect(chart(3).zones[0]!.secret).toBe(true);
  expect(chart(3).marks.find(m => m.id === 'memory1')!.label).toContain('Oren');
  // The clue is had on day 1, with the button: the place it names is on that day's map too, and no other zone's is.
  expect(chart(1).marks.find(m => m.id === 'memory1')!.label).toContain('Oren');
  expect(chart(1).marks.some(m => m.id === 'memory4')).toBe(false);
  dev.pass++;
  expect(chart().zones[2]!.secret).toBe(false);
});

test('pin a named destination or a custom floor tile at any zoom, ignoring the canvas margin', () => {
  const c = rig().chart();
  for (const span of MAP_SPANS) {
    const view = { cx: 77.5, cy: 77.5, span };
    const p = gridToCanvas(74.25, 74.25, 500, view);
    expect(pinAt(p.x, p.y, 500, view, c)?.cell).toBe(cellIdx(74, 74));
    expect(pinAt(250, 250, 500, view, c)?.id).toBe('base');
    expect(pinAt(PAD - 1, 250, 500, view, c)).toBeNull();
  }
});

test('in a maze with no room for the corridor every other piece keeps its own zone, and zone C asks for two things, not four', () => {
  const lacking = createWorld(89), ctx = { dev: newDev(), pieces: newPieceRun(), people: newPeople(), story: newStory(), pink: SECTORS[1]!.name };
  const c = surveyChart(lacking, new MapMemory(), newRun(), tpAt(2, '06:00'), ctx, YARD_CENTRE, null);
  const pieces = c.marks.filter((m) => m.id.startsWith('piece'));
  expect(pieces.map((m) => m.id)).toEqual(['piece0', 'piece1', 'piece3', 'piece4', 'piece5']);
  for (const m of pieces) expect(m.id).toBe(`piece${sectorOfCell(m.cell)}`);
  expect(c.zones.map((z) => z.of)).toEqual([4, 4, 2, 4, 4, 4]);
});

// "Ashen Reach 2/4": a blind player could not say two of what, nor which letter on the map was Ashen Reach (round 5).
test('a zone says its name with its count, and the four things the count counts, in words the map uses', () => {
  const z = { landmarks: 2, memory: false, investigated: true, secret: false, total: 2, of: 4 };
  expect(zoneCount(SECTORS[0]!, z)).toBe('Ashen Reach 2/4');
  expect(zoneLines(SECTORS[0]!, z)).toEqual([
    'Ashen Reach 2/4', '✓ Landmarks 2/3', '○ Put the memento back', '✓ Visit the ? mark', '○ Learn its secret',
  ]);
  expect(zoneLines(SECTORS[3]!, { ...z, landmarks: 0, investigated: false, total: 0, of: 2 })).toEqual([
    'Chalkfield 0/2', '○ Landmarks 0/3', '○ Put the memento back',
  ]);
});
