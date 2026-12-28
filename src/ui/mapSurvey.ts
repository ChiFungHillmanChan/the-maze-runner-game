import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { DIRS, N, YARD_CENTRE, cellCenter, cellIdx, edgeCells, inBounds, worldToCell } from '../core/grid';
import { RUN_DAYS, clockLabel } from '../core/hours';
import { tr, trf } from '../core/i18n';
import type { MapMemory } from '../core/mapMemory';
import { vaultOpensOn, type RunState } from '../core/rules';
import { inSealed } from '../core/sealed';
import { SECTORS, isYard, sectorOfCell, type SectorDef } from '../core/sectors';
import { DOOR_BLOCKS_ABOVE, vaultDoorPoseAt } from '../core/timeline';
import { vaultStart, type Vault } from '../core/vaults';
import type { World } from '../core/world';
import type { PeopleSave } from '../people/state';
import type { PieceRun } from '../story/beats/setPieces';
import type { DevSave } from '../story/devlog';
import { mementoSpots } from '../story/mementos';
import { S20_SCREEN } from '../story/script/s20';
import { PIECE_ZONE, pieceDay, type PieceId } from '../story/pieceIds';
import { pieceSites } from '../story/setPieces';
import type { StorySave } from '../story/state';
import { SECRET, zoneProgress, type ZoneProgress } from '../story/survey';
import { pinkShown, pinkStretch } from '../story/worldEdits';
import { worldSpots } from '../story/worldSpots';
import { mss } from './clockText';
import { PAD, canvasToGrid, type MapView } from './pen';

export interface SurveyInput {
  dev: DevSave;
  people: PeopleSave;
  story: StorySave;
  pieces: PieceRun;
  pink: string;
}

export interface MapPin {
  id?: string;
  cell: number;
  x: number;
  z: number;
  label: string;
}
export interface SurveyMark extends MapPin {
  id: string;
  symbol: string;
  detail: string;
  zone: number;
}
export interface SurveyChart {
  zones: ZoneProgress[];
  vaults: string[];
  marks: SurveyMark[];
  pin: MapPin | null;
  focus?: SurveyMark;
  sealed: boolean;
}

/** The window of the currently playable night (even after midnight), or the next one before release. */
export function vaultTimer(v: Vault, tp: TimePoint): string {
  const end = CONFIG.WAVE_TIMES[2];
  let day = tp.day;
  if (tp.phase === 'dawn' || (tp.phase === 'night' && tp.t >= end)) day++;
  while (day <= RUN_DAYS && !vaultOpensOn(v, day)) day++;
  if (day > RUN_DAYS) return '—';
  const start = vaultStart(v);
  const time = clockLabel({ day, phase: 'night', t: start });
  const when = trf('night {nights}', { nights: day });
  if (tp.phase !== 'night' || day !== tp.day) return [when, time + '–03:00'].join(' · ');
  const open = vaultDoorPoseAt(v, tp) <= DOOR_BLOCKS_ABOVE;
  const change = open ? end : start + (1 - DOOR_BLOCKS_ABOVE) * CONFIG.VAULT_DOOR_TIME;
  const what = open ? tr('Leave') : tr('Wait');
  return [time + '–03:00', what + ' ' + mss(Math.max(0, Math.ceil(change - tp.t)))].join(' · ');
}

const TASK = [
  'Press the button', 'Take the marked door on the right.', 'Follow the chalk for three laps.',
  'Climb at the X. Walk and jump to the slab.', 'Obey or jump when told to stand still.', 'Climb at the X. Walk and jump to the slab.',
];
const GATES = ['north gate', 'east gate', 'south gate', 'west gate'];
const PAGE = (page: number): string => trf('Page {page}', { page });
const join = (...a: string[]): string => a.filter(Boolean).join(' · ');

/** A zone by its name, as people and the patch notes call it, with what is found there: `Ashen Reach 2/4`. */
export const zoneCount = (s: Pick<SectorDef, 'name'>, z: Pick<ZoneProgress, 'total' | 'of'>): string => tr(s.name) + ' ' + z.total + '/' + z.of;

/** What that count counts, a line each, ticked once found, under the zone's name. */
export function zoneLines(s: Pick<SectorDef, 'name'>, z: ZoneProgress): string[] {
  const tick = (v: boolean): string => v ? '✓ ' : '○ ';
  const out = [zoneCount(s, z), tick(z.landmarks > 0) + tr('Landmarks') + ' ' + z.landmarks + '/3', tick(z.memory) + tr('Put the memento back')];
  if (z.of === 4) out.push(tick(z.investigated) + tr('Visit the ? mark'), tick(z.secret) + tr('Learn its secret'));
  return out;
}

/** The pencil chart knows destinations, never the walls between them. It only credits personal observations. */
export function surveyChart(w: World, own: MapMemory, run: RunState, tp: TimePoint, ctx: SurveyInput, here: number, pin: MapPin | null): SurveyChart {
  const { dev, people, pieces, story } = ctx;
  const sites = pieceSites(w).filter((s) => tp.day >= pieceDay(s.id));
  const zones = zoneProgress(w, own, people, dev);
  if (tp.day >= 2) for (const z of SECTORS) if (!sites.some((s) => s.zone === z.id)) zones[z.id]!.of = 2;
  const marks: SurveyMark[] = [], vaults: string[] = [];
  const add = (id: string, cell: number, symbol: string, label: string, detail = '', zone = sectorOfCell(cell)): void => {
    marks.push({ id, cell, ...cellCenter(cell), symbol, label, detail, zone });
  };
  const pages = run.pages, seal = w.base.sealed;
  const inside = here >= 0 && inSealed(seal, here);
  const sealed = inside || run.coreDoorOpen || pages[3] || own.seen[seal.inside] >= 0;
  const spots = worldSpots(w);
  if (sealed) {
    if (inside && pages[4] && pages[5] && !story.lift.door && !(tp.day === RUN_DAYS && tp.phase === 'night')) add('return', seal.inside, '↓', tr('Climb down to bed 08'));
    if (!inside) add('root', seal.outside, '↳', tr('Sealed'), run.coreDoorOpen ? tr('Open') : '3 s');
    for (const i of [4, 5]) {
      const p = w.pages[i]!;
      if (!pages[i] && (pages[i - 1] || own.seen[p.cell] >= 0)) add('p' + i, p.cell, String(i + 1), PAGE(i + 1), p.side);
    }
    if (pages[5] || own.seen[w.exit.cell] >= 0) add('exit', w.exit.cell, '!', '// TODO', story.lift.door ? tr('Walk out') : PAGE(7));
    if (own.seen[spots.arlo.cell] >= 0 || inside) add('arlo', spots.arlo.cell, '?', tr('Read the note'), spots.arlo.side);
  }
  w.vaults.forEach((v, i) => {
    const time = vaultTimer(v, tp), label = trf('Vault {number}', { number: i + 1 });
    const front = edgeCells(v.door).find((c) => c !== v.cell)!;
    const goal = i === 0 ? join(...[3, 4].map((p) => (pages[p - 1] ? '✓ ' : '') + PAGE(p))) : (story.world.tool ? '✓ ' : '') + tr('Take the door tool');
    const title = join(SECTORS[v.sector]!.letter, label);
    vaults.push(join(title, time, goal));
    // A pin trails to the threshold before the door opens, then into the room.
    add('v' + i, vaultDoorPoseAt(v, tp) <= DOOR_BLOCKS_ABOVE ? v.cell : front, String(i + 1), title, join(time, goal), v.sector);
  });
  add('base', YARD_CENTRE, '⌂', tr('Base centre'), '', -1);
  DIRS.forEach((side, i) => add(side, edgeCells(w.base.gateEdges[side]).find(isYard)!, side, tr(GATES[i]!), '', -1));
  /** Whose memory a zone's landmark holds, and the piece whose secret says so (story/survey SECRET). */
  const clues: readonly [string, PieceId][] = [['Cass', 'doors'], ['Oren', 'button'], ['', 'corridor'], ['Fen', 'floatWall']];
  const memories = mementoSpots(w);
  for (const z of SECTORS) {
    const progress = zones[z.id]!, s = sites.find((p) => p.zone === z.id);
    const loc = memories[z.id]!.place, cell = worldToCell(loc.x, loc.z);
    const name = w.landmarks.find((l) => l.cell === cell)!.name;
    if (s) {
      const secret = s.id === 'promptMark' && !dev.log.some((e) => e.p === dev.pass && e.subject === 'defy')
        ? tr('Every prompt. Perfect compliance.{next}Why does that feel worse than when it ignores me?').replace('{next}', ' ') : tr(SECRET[s.id]);
      const task = s.id === 'promptMark' && pieces.prompt ? tr(S20_SCREEN[pieces.prompt]) : tr(TASK[z.id]!);
      const count = s.id === 'button' ? pieces.presses : s.id === 'corridor' ? pieces.laps : null;
      const hint = progress.secret ? secret : join(task, count === null ? '' : Math.min(count, 3) + '/3', tp.phase === 'day' ? '' : '06:00–18:00');
      add('piece' + z.id, s.launch?.cell ?? s.cell, progress.secret ? '✓' : '?', join(z.letter, tr(z.name)), hint, z.id);
      if (s.launch && !progress.secret) add('pad' + z.id, s.cell, '↑', tr('Jump'), tr(s.id === 'desk' ? 'Sit at the desk' : 'Read the note'), z.id);
      if (s.passage !== undefined && pieces.open.includes(s.passage)) add('pass' + z.id, edgeCells(s.passage)[0], '↔', tr('Door'), secret, z.id);
    }
    const clue = clues[z.id], told = !!clue && zones[PIECE_ZONE[clue[1]]]!.secret;
    // From day 2, or once a secret has named it: "Oren marked the fountain", and day 1's map had none (blind play, round 7).
    if (tp.day >= 2 || told || own.seen[cell] >= 0) {
      const who = clue && told ? clue[0] : '';
      const done = people.story.flags[`survey.memory.${z.id}`] === tp.day;
      add('memory' + z.id, cell, done ? '✓' : '◇', join(z.letter, tr(name), who), done ? '✓' : tr('Put the memento back'), z.id);
    }
    for (const l of w.landmarks) {
      if (l.zone !== z.id || l.cell === cell) continue;
      const ivo = z.id === 2 && l.kind === 'sun' && progress.secret;
      if (own.seen[l.cell] >= 0 || zones[2]!.secret) add('land' + l.cell, l.cell, '○', join(z.letter, tr(l.name), ivo ? 'Ivo' : ''), '', z.id);
    }
  }
  const pink = pinkStretch(w, ctx.pink)[1]!;
  if (zones[5]!.secret || pinkShown(dev) || own.seen[pink.cell] >= 0) add('pink', pink.cell, '!', tr(ctx.pink), '03:00–05:00');
  return { zones, vaults, marks, pin, sealed };
}

/** Ignore clicks on the margin. At any zoom, each tile maps to the centre of its walkable floor. */
export function pinAt(px: number, py: number, size: number, view: MapView, chart: SurveyChart): MapPin | null {
  if (px < PAD || py < PAD || px >= size - PAD || py >= size - PAD) return null;
  const p = canvasToGrid(px, py, size, view);
  const x = Math.floor(p.x), y = Math.floor(p.y);
  if (!inBounds(x, y)) return null;
  const cell = cellIdx(x, y);
  return chart.marks.find((m) => m.cell === cell) ?? { cell, ...cellCenter(cell), label: tr('Pin') + ' · ' + (cell % N + 1) + ', ' + (y + 1) };
}
