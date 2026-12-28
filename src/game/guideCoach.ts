import { CONFIG } from '../config';
import { tr, trf } from '../core/i18n';
import type { TimePoint } from '../core/clock';
import { cellCenter, worldToCell } from '../core/grid';
import { isYard, SECTORS, sectorOfCell } from '../core/sectors';
import type { World } from '../core/world';
import { BASE_PROPS, ROOM_WAKE } from '../core/baseLayout';
import { npcDef, type NpcId } from '../people/cast';
import { DUTY_BOARD_FACE } from '../people/dutyBoard';
import { nameIdOf } from '../people/husks';
import { rosterOf, rosterPeople } from '../people/roster';
import type { NpcPose } from '../people/routine';
import { hasFlag, type PeopleState } from '../people/state';
import type { Pt, StoryHud } from '../story/beat';
import { atRiskTonight, markedCut, stayedBoth } from '../story/cast';
import { absOf, ctOf, interactionsByPerson, todayEvents, type DevSave } from '../story/devlog';
import { BACK_TOLD } from '../story/beats/lostName';
import { humanityOf } from '../story/humanity';
import { huskName } from '../story/huskNames';
import { firstLost } from '../story/lostName';
import { routeFoot } from '../story/climbRoute';
import { SITE_REACH } from '../story/deepSites';
import { kitChalked, ladderStep } from '../story/ladder';
import { axedDue, strikeReady } from '../story/lastNights';
import { CHAIN_AT, type LiftRun } from '../story/lift';
import { pickedChoice } from '../story/nightSix';
import { WHEEL_REACH, wheelSpot } from '../story/northGate';
import { gateLines } from '../story/sites';
import type { StorySave } from '../story/state';
import { sunsetRun } from '../story/sunset';
import type { ZoneProgress } from '../story/survey';
import { gateTarget, homeTarget, personTarget, targetSlot } from '../story/targets';
import { doorChoice } from '../story/beats/door';
import { ANY_GATE_OPEN, GATES_UNTIL } from '../story/beats/loop';
import { BUTTON_REACH } from '../story/beats/setPieces';
import { pieceFixed, pieceSites } from '../story/setPieces';
import { HELLOS, doneOn, type TodoCard } from '../story/todos';
import { worldSpots } from '../story/worldSpots';
import { BOARD_READ } from './cast';
import { inRoom } from './todoWatch';
import { nextLesson, vaultApproach } from './fieldGuide';
import { HOME_WARN, OR_PASS_TIME, PASS_TIME, type Guide, type GuideStep, type GuideTarget } from './guide';

export interface CoachFrame {
  world: World;
  player: Pt;
  dev: DevSave;
  people: PeopleState;
  story: StorySave;
  poses: readonly NpcPose[];
  hud?: StoryHud | null;
  lift: LiftRun;
  learned: readonly string[];
  pages: readonly boolean[];
  journal: boolean;
  pin?: GuideTarget | null;
  clue: string | null;
  idle: number;
  replay: boolean;
  touch: boolean;
  below: boolean;
  /** On a wall's face, holding on, or up on its top; absent or null on the ground. */
  wall?: 'face' | 'top' | null;
  zone?: Pick<ZoneProgress, 'total' | 'of'>;
}
const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.z - q.z);
const at = (p: Pt, label: string) => ({ x: p.x, z: p.z, label });
const fire = at(BASE_PROPS.find(p => p.id === 'campfire')!, 'Campfire');
const board: GuideTarget = { ...at(DUTY_BOARD_FACE, 'the duty board'), reach: CONFIG.DUTIES.reach }; // `here` only where E reads it
const north = gateTarget(gateLines().find(g => g.gate === 'N')!);
const lift = at(CHAIN_AT, 'Lift');
/** The day's steps that stay under the player's own pin. */
const PIN_STEPS = 2;
const once = (text: string, target: GuideTarget | null = null, how: string | null = null): Guide =>
  ({ title: '', label: 'Now', source: 'story', steps: [{ text, state: 'now' }], how, target, mission: null });

function belowNote(i: CoachFrame, tp: TimePoint): string {
  if (tp.day === 7 && !['all', 'coop'].includes(pickedChoice(i.people.story.flags) ?? '')) return 'Leave before 21:00. The bin empties tonight.';
  if (i.lift.followers.length) return 'Ride up with them. Only the lift brings them home.';
  if (i.story.lift.door) return 'Take the passage at bed 08 to the roots.';
  if (i.pages.every(Boolean)) return 'Six pages. Use the west terminal past bed 10.';
  if (tp.phase === 'night') return 'Listen without moving. Check People for names.';
  const id = i.lift.bedside?.owner;
  if (id && !i.learned.includes(nameIdOf(id))) return 'Listen without moving. Check People for names.';
  return i.touch ? 'By day, crouch at a bed. Hold Call and pick their name.' : 'By day, crouch at a bed. Hold Q and pick their name.';
}

/** Follow the live checklist rather than reprising steps detected by the board. */
function daily(g: Guide, i: CoachFrame, tp: TimePoint, card: TodoCard | null, risk: NpcId | null): Guide {
  if (g.source !== 'todo' || !card) return g;
  const { player, world, dev, poses } = i;
  const line = card.lines.filter(l => !l.expired)[g.steps.findIndex(s => s.state === 'now')];
  const use = i.touch ? 'Use' : 'E';
  switch (line?.id) {
    case 'todo.1.a': {
      const seen = interactionsByPerson(dev, 1);
      const people = HELLOS.filter(id => rosterPeople(rosterOf(i.people)).includes(id) && !seen[id] && !poses.some(p => p.id === id && p.activity === 'hurt'));
      const friends = people.map(id => personTarget({ poses }, id, targetSlot())).filter(p => !!p)
        .map((p): GuideTarget => ({ ...p, reach: CONFIG.PEOPLE.talkReach })); // `here` only where E talks to them
      return { ...g, target: friends.sort((a, b) => dist(a, player) - dist(b, player))[0] ?? null, how: use };
    }
    case 'todo.2.a': return { ...g, target: { ...at(wheelSpot(world), 'Turn the gate wheel'), reach: WHEEL_REACH }, how: use, lead: 'Close it, then reopen it. Wait for each turn.' };
    case 'todo.3.a':
      if (tp.phase === 'night' && tp.t >= GATES_UNTIL) return { ...g, lead: line.progress === '2 / 3' ? 'Break sight. Climb back before dawn.' : 'Plan a way back over the wall. The gates stay shut until dawn.' };
      // The way home from it has the footprints, as every way home does (`home`): the arrow alone pointed into a wall, and
      // the ten metres it said were a run round three corners (blind play, 2026-12-27).
      if (line.progress === '2 / 3') return { ...g, source: 'home', target: homeTarget(worldToCell(player.x, player.z)), lead: i.touch ? 'Push the stick all the way to run.' : 'Hold Shift to run.' };
      if (isYard(worldToCell(player.x, player.z))) return { ...g, target: north };
      return { ...g, target: null, lead: i.touch ? 'A Husk sees a lantern from far away.' : 'F lights your lantern. A Husk sees it from far away.' };
    case 'todo.4.a': {
      const t = i.hud?.mementoTarget;
      return t ? { ...g, target: at(t, t.returning ? 'Put the memento back' : 'Take the memento'), how: use,
        lead: t.returning ? 'Put the memento back' : 'Look southeast of the landmark.' } : g;
    }
    case 'todo.5.a':
      return line.progress === '1 / 2' ? { ...g, source: 'home', target: homeTarget(worldToCell(player.x, player.z)) }
        : { ...g, target: at(vaultApproach(world), 'Outer vault'), lead: 'Reach the door. No need to enter.' };
    case 'todo.6.a': return { ...g, target: board, how: use, lead: 'You can refuse. A cut rules out Everyone.' };
    case 'todo.7.a': return { ...g, target: at(cellCenter(world.base.sealed.outside), 'Sealed zone') };
    case 'todo.check': return { ...g, target: board };
    default: return risk && !g.target ? { ...g, target: personTarget({ poses }, risk, targetSlot()) } : g;
  }
}

function mystery(i: CoachFrame, tp: TimePoint, cell: number): string | undefined {
  const { day, phase } = tp;
  const { dev, story } = i;
  if (i.clue) return i.clue;
  const stack = story.climb.stacks.find(s => s.cell === cell);
  if (stack) return `Logs here · ${stack.n} / 50`;
  const sunset = todayEvents(dev, day).find(e => e.kind === 'sunset' && e.place === 'top');
  if (sunset?.subject) return `Sunset · ${sunsetRun(dev, day, sunset.subject)} / 7`;
  if (cell >= 0 && !isYard(cell) && i.zone) return trf('{zone} · {n} of {of} found', { zone: tr(SECTORS[sectorOfCell(cell)].name), n: i.zone.total, of: i.zone.of });
  if (dist(i.player, north) <= 10 && ladderStep(dev) < 4 && !dev.log.some(e => e.kind === 'wall' && e.subject === 'kit')) return 'Who drew those chalk marks by the north gate?';
  if (phase === 'dusk') return 'Face west. Stay still for 30 seconds.';
  if (day === 2 || day === 4 || day === 6) return 'Vaults open at midnight. Check the map.';
  if (day === 3) return 'Why do the Husks speak?';
  if (day >= 5 && !dev.log.some(e => e.kind === 'cutdown') && !i.learned.includes('bram')) return 'The woodpile holds a clue to the chain.';
  return undefined;
}

/** The button was pressed in this pass. */
const pressed = (dev: DevSave): boolean => dev.log.some(e => e.p === dev.pass && e.kind === 'setpiece' && e.subject === 'button' && e.place === 'press');

/** Within this of the marks' foot (m), in the Yard or on the wall, whoever began the climb is still at it. */
const ON_THE_WALL = 12;
/** The wall was tried in this pass, by Kit's route or any other way up. */
const climbed = (dev: DevSave): boolean => dev.log.some(e => e.p === dev.pass && (e.kind === 'wall' || e.kind === 'climb'));
const CLIMB_STEP = "Climb the wall by Kit's marks.";

/** What the hands do on a face, the key with it: three of four blind players hung there trying keys (round 5). */
const HANG = 'Look up or down, then press E.', HANG_TOUCH = 'Look up or down, then tap the button.';
/** The way down is offered only to someone looking over the edge, and `Sit` was all the top ever said. */
const TOP = 'Look down over the edge to climb down.';

/** `g` for someone on a wall: no arrow, no other work's lead, and the climb done once they are up. */
function onWall(g: Guide, i: CoachFrame): Guide {
  if (!i.wall || g.source === 'none') return g;
  const climb = g.steps[0]?.text === CLIMB_STEP, up = i.wall === 'top';
  const steps = climb && up ? g.steps.map((s, k): GuideStep => (k === 0 ? { ...s, state: 'done' } : s)) : g.steps;
  return { ...g, steps, lead: up ? TOP : i.touch ? HANG_TOUCH : HANG, ...(climb || !up ? { target: null, how: null } : {}) };
}

/** One test's optional orientation. No added story flags, no lock on the player's actions. */
export class GuideCoach {
  private journal = false;
  private lift = false;
  private gate = false;
  private left = false;
  /** They have stood on a wall's top: back at the marks' foot the climb is done, and not to do again. */
  private topped = false;

  run(g: Guide, tp: TimePoint, i: CoachFrame, card: TodoCard | null): Guide {
    return onWall(this.card(g, tp, i, card), i);
  }

  private card(g: Guide, tp: TimePoint, i: CoachFrame, card: TodoCard | null): Guide {
    const { player, poses, people, dev, touch } = i;
    if (i.below) {
      if (g.source === 'none' || i.hud?.meter?.label === 'Stirring') return g;
      return { ...g, lead: belowNote(i, tp), mystery: i.clue ?? undefined };
    }
    this.journal ||= i.journal;
    this.lift ||= dist(player, lift) < 6;
    this.gate ||= dist(player, north) < 8;
    this.left ||= !inRoom(player.x, player.z);
    this.topped ||= i.wall === 'top';
    if (g.source === 'story' || g.source === 'task' || g.source === 'run') return g;
    const { day, phase } = tp;
    const cell = worldToCell(player.x, player.z), yard = cell >= 0 && isYard(cell);
    const choice = pickedChoice(people.story.flags);
    const h = humanityOf(dev);
    const risks = phase === 'day' && day >= 3 ? atRiskTonight(dev, rosterOf(people), day, id => stayedBoth(people, id, day)) : [], risk = risks[0] ?? null;
    const marked = phase === 'dusk' ? markedCut(dev, people, day, absOf(day, ctOf(tp))) : null;
    const urgent = phase !== 'day' || tp.t >= CONFIG.DAY - HOME_WARN || !yard || !!i.pin;
    const lesson = nextLesson({ day, urgent, replay: i.replay, inside: !this.left, talked: hasFlag(people, 'met.rook') || !!interactionsByPerson(dev, 1).rook,
      listed: doneOn(dev, 'todo.1.a', 1), board: hasFlag(people, BOARD_READ), journal: this.journal, lift: this.lift, gate: this.gate });
    const use = touch ? 'Use' : 'E';
    let guide = daily(g, i, tp, card, risk);
    const rook = lesson === 'rook' || lesson === 'leave' ? personTarget({ poses }, 'rook', targetSlot()) : null;
    if (lesson === 'leave') guide = once('Step outside.', rook ?? board, touch ? null : 'W A S D');
    else if (rook) guide = once('Talk to Rook', rook, use);
    if (lesson === 'board') guide = once('Read the duty board', board, use);
    if (lesson === 'journal') guide = once('Open the journal and check the map.', null, touch ? 'Journal' : 'J');
    if (lesson === 'lift') guide = once('Inspect the lift in the centre.', lift);
    if (lesson === 'gate') guide = once('Look beyond the north gate.', north);
    if (lesson) guide = { ...guide, title: 'First steps' };
    const button = day === 1 && phase === 'day' && guide.source !== 'home' && doorChoice(people, day) === 'button' && !pressed(dev)
      ? pieceSites(i.world).find(s => s.id === 'button') : undefined;
    if (button) guide = { ...once('Find the button.', { ...at(button, 'Button'), reach: BUTTON_REACH }, use), title: 'First steps' };
    // A later day whose only test left waits for the evening: the button nobody pressed yet comes before a day of chores.
    // The day's test stays under it, and the duty is still there to take up.
    const unpressed = day > 1 && (guide.lead === OR_PASS_TIME || guide.steps[0]?.text === PASS_TIME) && !pressed(dev) && !pieceFixed(dev, 'button') ? pieceSites(i.world).find(s => s.id === 'button') : undefined;
    if (unpressed) {
      const tonight = guide.steps.filter(s => s.state === 'todo');
      guide = { ...guide, title: 'Free time', source: 'todo', how: use, target: { ...at(unpressed, 'Button'), reach: BUTTON_REACH }, lead: OR_PASS_TIME, steps: [{ text: 'Find the button.', state: 'now' }, ...tonight] };
    }
    // Then the wall: the best thing in the game was found by whoever was lost and pressed H (blind play, 2026-12-27).
    // Out in the maze too, where the card leads back by the gate (guide wayIn): offered in the Yard alone, the day's task
    // changed to a door and back each time the player crossed the gate line (blind play, round 6).
    else if (day > 1 && kitChalked(ladderStep(dev)) && (!climbed(dev) || ((i.wall || (yard && !this.topped)) && dist(player, routeFoot()) < ON_THE_WALL)) && (guide.lead === OR_PASS_TIME || guide.steps[0]?.text === PASS_TIME)) {
      const tonight = guide.steps.filter(s => s.state === 'todo');
      guide = { ...guide, title: 'Free time', source: 'todo', how: use, target: { ...at(routeFoot(), 'Marks on the wall'), reach: SITE_REACH }, lead: OR_PASS_TIME,
        steps: [{ text: CLIMB_STEP, state: 'now' }, ...tonight] };
    }
    // The morning they are home, somebody to go and see: one small line on screen was all there was of it (blind play, round 7).
    const back = phase === 'day' && people.story.flags[BACK_TOLD] === day ? firstLost(i.world).owner : 'you';
    if (back !== 'you' && !hasFlag(people, `met.${back}`)) {
      const name = huskName(back), text = `${name} is back. Say hello.`;
      // The step to do now, with the way to them: a line under the day's work, it took a player a minute to find the one
      // they had brought home (blind play, round 7). Not over the bell, nor while they are out of the Yard.
      const to = personTarget({ poses }, back, targetSlot());
      if (guide.source === 'none') guide = once(text, to, use);
      else if (!to || guide.source === 'home') guide = { ...guide, steps: [...guide.steps, { text, state: 'todo' }] };
      else guide = { ...guide, steps: [{ text, state: 'now' }, ...guide.steps.filter((s) => s.state !== 'done').map((s): GuideStep => ({ text: s.text, state: 'todo' }))], target: to, how: use, lead: undefined, viaGate: undefined };
    }
    if (i.pin && (guide.source !== 'home' || phase === 'night')) {
      // The arrow is the pin's, the words under it still the day's: a pin of day 1 hid all of day 2's (blind play, round 7).
      const day = guide.steps.filter((s) => s.state !== 'done' && s.text !== PASS_TIME).slice(0, PIN_STEPS).map((s) => ({ text: s.text, state: 'todo' as const }));
      const pin = once('Map pin', i.pin);
      guide = { ...pin, steps: [...pin.steps, ...day], mapPin: true };
    }
    if (day === 6 && h.knows && !choice && phase === 'night') guide = once('Read the duty board', board, use);
    if (day === 7 && choice === 'coop') guide = once('Use the desk in your room after 21:00.', at(ROOM_WAKE, 'Your room'), phase === 'night' ? use : null);
    if (day === 7 && choice === 'all') guide = once('Keep everyone safe until dawn.', board);
    if (day === 6 && choice === 'white' && phase === 'night') guide = once('Walk out', at(worldSpots(i.world).todo.at, 'Exit'));
    if (phase === 'dusk' && strikeReady(people.story.flags, rosterOf(people), day)) guide = once('Stand by the fire at 21:00 for 3 seconds.', fire);
    const tip = touch ? 'Journal · Endings' : 'H · Endings';
    // Day 1 says one thing, what to do now: no riddle but a clue the player pinned, no tip, no lead. Only the still
    // screen's own warning, before the test has begun, comes with it.
    const first = day === 1;
    // Nor beside the step to climb by Kit's marks: at the wall the riddle is who drew them.
    const note = first || guide.steps[0]?.text === CLIMB_STEP ? i.clue ?? undefined : mystery(i, tp, cell);
    if (guide.source === 'none' && day === 7) guide = once('Stay above ground until dawn.');
    else if (guide.source === 'none' && phase === 'night') guide = once('Sleep in your room, or stay up.', at(ROOM_WAKE, 'Your room'));
    else if (guide.source === 'none' && note) guide = once('Free time');
    if (guide.source === 'none') return guide;
    let lead = guide.lead;
    // The clock waits for the first input: said at once on a later day, where a player waits for it to run.
    if (i.idle >= (first ? 30 : 3)) lead = i.idle >= 90 ? 'Still there? The test will restart.' : 'Waiting for input…';
    else if (first) lead = undefined;
    // What it costs, and before the roster's own question: a player did as "Choose Wait to keep everyone" said, talked to
    // the one named an hour after dusk, and lost them with not a word of why (blind play, round 7).
    else if (risk && !choice && (!lead || lead === OR_PASS_TIME)) {
      // Every name at once: one at a time a new one came with each talk, and the last was let go as one more on a list
      // (blind play, round 7).
      const names = risks.map((id) => npcDef(id).name).join(', ');
      lead = risks.length > 1 ? `Talk to ${names} by 18:00, or the dev cuts one of them tonight.` : `Talk to ${npcDef(risk).name} by 18:00, or the dev cuts them tonight.`;
    }
    // Before how long the gates are open, for the first half of dusk: that hid it (blind play, round 7).
    else if (marked && (!lead || (lead === ANY_GATE_OPEN && tp.t < CONFIG.DUSK / 2))) lead = `Too late for ${npcDef(marked).name}. The dev decided at 18:00.`;
    else if (rosterOf(people).waiting) lead = 'Roster full. The duty board has a question.';
    else if (phase === 'day' && !h.knows && axedDue(dev, day, 100)) lead = 'Do a task today or risk being shelved.';
    else if (!lead && day === 6 && h.knows && !choice) lead = 'Visit the board at 21:00.';
    else if (!lead && h.stage === 's' && phase === 'day') lead = 'Can you read this? Leave a message.';
    else if (!lead && i.learned.length && day <= 6) lead = `Names · ${i.learned.length} / 10`;
    return { ...guide, lead, mystery: note, tip: first ? undefined : tip };
  }
}
