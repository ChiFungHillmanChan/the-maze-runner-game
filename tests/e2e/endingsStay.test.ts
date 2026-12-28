import { afterEach, describe, expect, test } from 'vitest';
import { fakes, kit, rig, settle, type Rig } from './gameRig';
import { BOARD_AT, BOARD_FROM, atTodo, below, daysTo, goDown, openBoard, watchSunset } from './flows';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, ROOM_WAKE } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { startSave } from '../../src/game/runFlow';
import type { TalkView } from '../../src/people/talk';
import { HUSK_OWNERS, rescuedFlag, type HuskOwner } from '../../src/people/husks';
import { ROSTER_START, rosterOf, rosterPeople } from '../../src/people/roster';
import { hasFlag } from '../../src/people/state';
import { boxSite } from '../../src/story/box';
import { STRIKE_TRUST } from '../../src/story/castLines';
import { BOTTOM, bedsOf } from '../../src/story/cutBeds';
import { BOX_CODE, NOBODY_LEFT } from '../../src/story/deleteTool';
import { interactionsOn } from '../../src/story/devlog';
import { DOOR_WAIT, OUT_WAIT } from '../../src/story/beats/deadline';
import { endingTitle } from '../../src/story/endings';
import { NAME_SOURCES, huskName } from '../../src/story/huskNames';
import { NIGHT_SEVEN, STRIKE_NEED } from '../../src/story/lastNights';
import { NIGHT_SIX } from '../../src/story/nightSix';

// The Stay endings (beta spec §12.4), each reached in the real run from the conditions its trigger reads, and each with
// its negative: the same flow with one condition missing, and no ending (or another one, where the week must end).

let live: Rig[] = [];
const start = (...a: Parameters<typeof rig>): Rig => {
  const r = rig(...a);
  live.push(r);
  return r;
};
afterEach(() => {
  for (const r of live) r.dispose();
  live = [];
});

/** Night `day`, `t` seconds in. */
const night = (day: number, t: number): TimePoint => ({ day, phase: 'night', t });

/** A run with the people's figures in (they can be met, talked to and aimed at). */
async function withPeople(over: Parameters<typeof rig>[0] = {}): Promise<Rig> {
  const r = start({ ...over, characters: Promise.resolve(kit()) });
  await settle();
  r.run(2);
  expect(r.game.peopleSystem.anchors().length).toBeGreaterThan(0);
  return r;
}

/** Sol never answers (a silent line), though going to him counts. */
const SILENT = 'sol';

/** Up to `id` where they stand (a step off), E: the talk opens (Sol's silent line only). Its view. */
function talkTo(r: Rig, id: string): TalkView | null {
  // From the side where nothing else nearby (a box, the cookhouse) takes the Use: a step off them, facing them.
  let offered: unknown = null;
  for (let k = 0; k < 8 && !(offered as { npc?: string } | null)?.npc; k++) {
    const p = r.game.peopleSystem.poses.find((q) => q.id === id)!, a = (k * Math.PI) / 4;
    Object.assign(r.game.player, { x: p.x + Math.sin(a), z: p.z - Math.cos(a), yaw: a + Math.PI });
    r.tick();
    r.tick();
    if ((r.ui.use as { npc?: string } | null)?.npc === id) offered = r.ui.use;
  }
  expect(offered).toMatchObject({ kind: 'talk', npc: id });
  r.input.next = { interact: true };
  r.tick();
  expect(r.ui.dialogue.isOpen, `${id}'s talk`).toBe(id !== SILENT);
  return id === SILENT ? null : (r.ui.dialogue.view as TalkView);
}

/** Who can be talked to now (in the base, not away on an errand): the talk anchors' people. */
const talkable = (r: Rig): string[] => r.game.peopleSystem.anchors().flatMap((a) => (a.target.kind === 'talk' ? [a.target.npc] : []));

/** A word with each of the ten in the base now (a talk opened and walked away from): the day's interaction each. */
function meetAll(r: Rig): void {
  const day = r.game.clock.day;
  for (const id of rosterPeople(rosterOf(r.game.people))) {
    if (interactionsOn(r.game.betaLog.dev, id, day) > 0) continue; // met today already
    if (!talkable(r).includes(id)) continue; // away (an errand, a run): met later in the day
    const pose = r.game.peopleSystem.poses.find((q) => q.id === id)!;
    if (pose.activity === 'hurt' && pose.gait === 'still') continue; // lying hurt: no talk today (yesterday's word holds)
    talkTo(r, id);
    r.ui.dialogue.onClose();
    r.ui.dialogue.isOpen = false;
    r.run(2);
    expect(interactionsOn(r.game.betaLog.dev, id, day), `a word with ${id} on day ${day}`).toBeGreaterThan(0);
  }
}

/** Night 7 to the deadline's hold, in the base: the frames until an ending (or none). */
function toTheHold(r: Rig): void {
  r.to(night(NIGHT_SEVEN, CONFIG.FINAL.holdAt - 0.5));
  r.at(ROOM_WAKE.x, ROOM_WAKE.z + 3);
  r.until(() => r.ids.length > 0, OUT_WAIT * 10); // out in the maze at 21:00, Release waits for the sealed door or OUT_WAIT
}

/** Days 1 to 5 each with a sunset in the base (+2 each); on day 5, at Humanity 10, "I'm human." on the board (+5). */
function devKnows(r: Rig): void {
  for (let day = 1; day <= 5; day++) {
    if (day > 1) r.sleepTo(day);
    watchSunset(r, day);
  }
  expect(r.game.betaLog.humanity().n).toBe(10);
  openBoard(r);
  r.ui.missionBoard.onMessage('human');
  r.ui.missionBoard.clickClose();
  expect(r.game.betaLog.humanity().knows).toBe(true);
}

/** Day 6 out in the maze to 21:00, its build's seconds, and the board read by night. */
function nightSix(r: Rig): ReturnType<typeof openBoard> | null {
  r.sleepTo(NIGHT_SIX);
  r.atCell(r.game.world.vaults[0]!.cell);
  r.to(tpAt(NIGHT_SIX, '21:01'));
  r.run(20);
  const offered = r.useAt(BOARD_AT, BOARD_FROM);
  return offered ? (r.ui.missionBoard.view as ReturnType<typeof openBoard>) : null;
}

describe('Release (`ship`, §12.4): a week that ends with no other ending', () => {
  /** Days 1 to 7, each afternoon out in the maze; night 7's 21:00 build. */
  function week(r: Rig): void {
    daysTo(r, NIGHT_SEVEN, '20:30');
    r.to(tpAt(NIGHT_SEVEN, '21:01'));
    r.run(20);
  }

  test('seven days out and back, nothing else reached: night 7\'s hold is Release; then Reinstall', () => {
    const r = start();
    week(r);
    expect(r.game.lastNights.screenState('cutbar')).toBe('on'); // `_cut/` emptied across the sky
    toTheHold(r);
    expect(r.ids).toEqual(['ship']);
    expect(r.black()).toBe(endingTitle('ship'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('out in the maze at 21:00, it waits past the hold, and comes soon after the sealed door is reached', () => {
    const r = start();
    week(r);
    r.to(night(NIGHT_SEVEN, CONFIG.FINAL.holdAt - 0.5));
    r.run(200); // 20 s: `run` counts frames of a tenth
    expect(r.ids).toEqual([]);
    r.atCell(r.game.world.base.sealed.outside);
    r.run((DOOR_WAIT - 2) * 10);
    expect(r.ids).toEqual([]);
    r.run(40);
    expect(r.ids).toEqual(['ship']);
  });

  test('or, after night 7\'s 21:00, Walk out at the // TODO cell is Release at once', () => {
    const r = start();
    week(r);
    expect(atTodo(r)).toMatchObject({ kind: 'story', use: 'shipOut' });
    r.run(3);
    expect(r.ids).toEqual(['ship']);
  });

  test('negative: night 6 to the same hour (not the last night): no ending, and the // TODO cell lets nobody out', () => {
    const r = start();
    daysTo(r, NIGHT_SIX, '20:30');
    r.to(night(NIGHT_SIX, CONFIG.FINAL.holdAt - 0.5));
    r.run(60);
    expect(r.ids).toEqual([]);
    expect(atTodo(r)).not.toMatchObject({ use: 'shipOut' });
  });
});

describe('Co-Developer (`coop`, §12.4): the dev knows before night 6, and "I want to help you finish it."', () => {
  test('known on day 5, "help" pinned on night 6; night 7 the desk in your room is the editor, and Done is Co-Developer', () => {
    const r = start();
    devKnows(r);
    const v = nightSix(r)!;
    expect(v.question!.choices.find((c) => c.id === 'coop')!.greyed).toBeNull();
    r.ui.missionBoard.onPick('coop');
    r.ui.missionBoard.clickClose();
    daysTo(r, NIGHT_SEVEN, '20:30');
    r.to(tpAt(NIGHT_SEVEN, '22:00'));
    r.run(5);
    expect(r.useAt(ROOM_WAKE)).toMatchObject({ kind: 'story', use: 'editorSit' });
    const ed = fakes.Editor.last!;
    expect(ed.isOpen).toBe(true);
    ed.isOpen = false;
    ed.done();
    r.run(3);
    expect(r.ids).toEqual(['coop']);
    expect(r.black()).toBe(endingTitle('coop'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: the dev never told (no "I\'m human."): no question on night 6, no desk on night 7, and the week ends in Release', () => {
    const r = start();
    for (let day = 1; day <= 5; day++) {
      if (day > 1) r.sleepTo(day);
      watchSunset(r, day);
    }
    expect(nightSix(r)).toBeNull();
    daysTo(r, NIGHT_SEVEN, '20:30');
    r.to(tpAt(NIGHT_SEVEN, '22:00'));
    expect(r.useAt(ROOM_WAKE)).not.toMatchObject({ use: 'editorSit' });
    toTheHold(r);
    expect(r.ids).toEqual(['ship']);
  });
});

describe('Everyone (`all`, §12.4): known by night 6, nobody cut or deleted, all ten Husks back, "Everyone, together."', () => {
  /**
   * Each Husk's name learned (one of its two places: the Husk system's learn, which each place calls), then on day 5 down
   * the lift by day, at each sleeper's bedside crouched, its name called (the ring's pick: HuskSystem's bedside call),
   * and up in the car with them all following: each restored, the first to wait (the board's Wait), the rest reserves.
   * `leave` is not called. Then a sunset, and "I'm human." if the dev does not know yet.
   */
  function rescue(r: Rig, leave?: HuskOwner): void {
    const g = r.game;
    for (const owner of HUSK_OWNERS) g.husks.learn(NAME_SOURCES.find((s) => s.owner === owner)!.source);
    // A word with all ten each day, so the builds cut nobody for being ignored (P5: none two days running).
    for (let day = 1; day <= 5; day++) {
      if (day > 1) r.sleepTo(day);
      for (const hh of day < 5 ? ['13:00', '17:30'] : ['13:00']) { // day 5's afternoon is the rescue's (day 4's word holds)
        r.atCell(g.world.vaults[1]!.cell);
        r.to(tpAt(day, hh));
        meetAll(r);
      }
      if (day < 5) {
        r.atCell(g.world.vaults[1]!.cell);
        r.to(tpAt(day, '20:30'));
      }
    }
    expect(rosterOf(g.people).cuts).toEqual([]);
    goDown(r);
    for (const b of bedsOf(g.story.husks.extra)) {
      if (b.owner === leave) continue;
      Object.assign(g.player, { x: b.spot.x, z: b.spot.z, crouched: true });
      r.run(2);
      expect(g.lift.run.bedside, `at ${b.owner}'s bed`).toEqual({ husk: b.husk, owner: b.owner });
      (g.husks as unknown as { callBed(id: number, owner: HuskOwner): void }).callBed(b.husk, b.owner);
      r.run(2);
    }
    g.player.crouched = false;
    expect([...g.lift.run.followers].sort()).toEqual(HUSK_OWNERS.filter((o) => o !== leave).sort());
    r.at(BOTTOM.x, BOTTOM.z, 0);
    expect(r.use()).toMatchObject({ use: 'liftUp' });
    r.until(() => !below(r), 600);
    r.passBlack();
    r.until(() => g.cutscene.playingId === null, 600);
    r.passBlack();
    expect(below(r)).toBe(false);
    for (const o of HUSK_OWNERS) expect(hasFlag(g.people, rescuedFlag(o)), o).toBe(o !== leave);
    openBoard(r);
    r.ui.missionBoard.onWait();
    r.ui.missionBoard.clickClose();
    watchSunset(r, 5);
    if (!g.betaLog.humanity().knows) {
      openBoard(r);
      r.ui.missionBoard.onMessage('human');
      r.ui.missionBoard.clickClose();
    }
    expect(g.betaLog.humanity().knows).toBe(true);
  }

  test('all ten back by day 5, none cut or deleted; "Everyone, together." on night 6; night 7 talked through on the board: its dawn is Everyone', async () => {
    const r = await withPeople();
    rescue(r);
    const roster = rosterOf(r.game.people);
    expect([roster.cuts, roster.deleted, roster.waiting]).toEqual([[], [], null]);
    const v = nightSix(r)!;
    expect(v.question!.choices.find((c) => c.id === 'all')!.greyed).toBeNull();
    r.ui.missionBoard.onPick('all');
    r.ui.missionBoard.clickClose();
    daysTo(r, NIGHT_SEVEN, '20:30');
    r.to(tpAt(NIGHT_SEVEN, '21:05'));
    r.run(5);
    expect(r.useAt(BOARD_AT, BOARD_FROM)).toEqual({ kind: 'board' }); // the dev's talk, on the board by night
    const talk = fakes.Talk.last!;
    expect(talk.isOpen).toBe(true);
    talk.isOpen = false;
    talk.reply(0);
    r.run(3);
    toTheHold(r);
    expect(r.ids).toEqual(['all']);
    expect(r.black()).toBe(endingTitle('all'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: one Husk (Juno) left in _cut/: "Everyone, together." is greyed with the dev\'s count, and the week ends in Release', async () => {
    const r = await withPeople();
    rescue(r, 'juno');
    const v = nightSix(r)!;
    expect(v.question!.choices.find((c) => c.id === 'all')!.greyed).toMatch(/1/);
    r.ui.missionBoard.clickClose(); // the greyed choice cannot be pinned (ui/dutyBoard)
    daysTo(r, NIGHT_SEVEN, '20:30');
    r.to(tpAt(NIGHT_SEVEN, '21:05'));
    toTheHold(r);
    expect(r.ids).toEqual(['ship']);
  });
});

describe('Strike (`strike`, §12.4): eight of the ten told "Don\'t move tonight." at trust 70+, and you still at the fire at 21:00', () => {
  const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;
  /** A run whose ten trust you at 70 (a week of talks and gifts: the trust rules' own tests), on day 3. */
  async function trusted(): Promise<Rig> {
    const save = startSave(5);
    for (const id of ROSTER_START) save.people.trust[id] = STRIKE_TRUST;
    const r = await withPeople({ save });
    daysTo(r, 3, '13:00');
    r.at(FIRE.x + 2.5, FIRE.z);
    r.run(3);
    return r;
  }
  /** Up to `id` where they stand, a talk, and "Don't move tonight." picked; their answer, and the talk ended. */
  function tell(r: Rig, id: (typeof ROSTER_START)[number]): void {
    const view = talkTo(r, id)!, d = r.ui.dialogue;
    const strike = view.replies.findIndex((x) => x.index === -1);
    expect(strike, `${id}'s replies`).toBeGreaterThanOrEqual(0);
    d.onChoose(strike);
    d.onChoose(0); // their answer's one reply ends the talk
    r.run(2);
  }
  /** `n` of the ten told, each as they are in the base (13:00 on, a later hour for those away), before dusk. */
  function tellSome(r: Rig, n: number): void {
    const told: string[] = [];
    for (const hh of ['13:00', '15:00', '17:00']) {
      if (r.game.clock.timePoint().phase === 'day' && hh !== '13:00') r.to(tpAt(3, hh));
      for (const id of ROSTER_START) {
        if (told.length < n && id !== SILENT && !told.includes(id) && talkable(r).includes(id)) {
          tell(r, id);
          told.push(id);
        }
      }
    }
    expect(told).toHaveLength(n);
  }
  function atFire(r: Rig): void {
    r.to(tpAt(3, '20:59'));
    r.at(FIRE.x + 2.5, FIRE.z);
    r.until(() => r.ids.length > 0 || (r.game.clock.timePoint().phase === 'night' && r.game.clock.t > 8), 200);
  }

  test('day 3: eight told before dusk, and you at the fire through 21:00: no build, and it is Strike; then the rollback', async () => {
    const r = await trusted();
    tellSome(r, STRIKE_NEED);
    atFire(r);
    expect(r.ids).toEqual(['strike']);
    expect(r.game.betaLog.dev.log.some((e) => e.kind === 'strike' && e.day === 3)).toBe(true);
    expect(r.black()).toBe(endingTitle('strike'));
    expect(r.deaths).toHaveLength(1);
  });

  test('negative: seven told: 21:00 builds as ever, and no ending', async () => {
    const r = await trusted();
    tellSome(r, STRIKE_NEED - 1);
    atFire(r);
    expect(r.ids).toEqual([]);
    expect(r.game.betaLog.dev.notes.some((n) => n.day === 3 && n.build === 1)).toBe(true);
  });
});

describe('Nobody Left (`clear`, §12.4): the box opened (LICO) and ten deleted', () => {
  /** The box keyed LICO by day: the tool taken. */
  function openBox(r: Rig): void {
    const { at, spot } = boxSite();
    expect(r.useAt(at, spot)).toMatchObject({ use: 'keyBox' });
    fakes.Pad.last!.key(BOX_CODE);
    r.run(2);
    expect(r.game.story.tool.taken).toBe(true);
  }
  /** Up to `id` (1.5 m off, from a side with a clear line: the ring on their name), the tool raised, and fired. */
  function shoot(r: Rig, id: string): void {
    const g = r.game, aim = (): string => (g.tool as unknown as { aim: string }).aim;
    g.player.pitch = 0;
    if (!g.tool.raised) {
      r.input.next = { tool: true };
      r.tick();
    }
    for (let k = 0; k < 8 && aim() !== huskName(id as HuskOwner); k++) {
      const p = g.peopleSystem.poses.find((q) => q.id === id)!, a = (k * Math.PI) / 4;
      Object.assign(g.player, { x: p.x + 1.5 * Math.sin(a), z: p.z - 1.5 * Math.cos(a), yaw: a + Math.PI });
      r.run(2); // the ring is on the picture last drawn: one step to draw it from here, one to read it
    }
    expect(aim(), `the ring on ${id}`).toBe(huskName(id as HuskOwner));
    r.input.next = { fire: true };
    r.tick();
    r.run(2);
  }
  const named = (r: Rig): string[] => rosterOf(r.game.people).slots.map((s) => s.who).filter((id): id is (typeof ROSTER_START)[number] => ROSTER_START.includes(id as never));

  test('LICO on day 1, the nine there deleted one by one; Tove, come by the cage on day 2, the tenth: Nobody Left; then Reinstall', async () => {
    const r = await withPeople();
    r.to(tpAt(1, '14:00'));
    openBox(r);
    // Each as they are in the base and in sight (those away on an errand at a later hour); Tove the next day.
    const sweep = (day: number, hours: readonly string[]): void => {
      for (const hh of hours) {
        r.to(tpAt(day, hh));
        for (const id of named(r)) if (r.ids.length === 0 && r.game.peopleSystem.poses.some((q) => q.id === id && q.activity !== 'away')) shoot(r, id);
      }
    };
    sweep(1, ['14:00', '17:00', '19:30']);
    expect(r.game.story.tool.deleted).toHaveLength(NOBODY_LEFT - 1);
    expect(r.ids).toEqual([]);
    r.atCell(r.game.world.vaults[1]!.cell);
    r.to(tpAt(1, '20:30'));
    r.sleepTo(2);
    sweep(2, ['13:00', '17:00']);
    expect(r.game.story.tool.deleted.map((d) => d.who), `left: ${named(r)}`).toHaveLength(NOBODY_LEFT);
    expect(r.ids).toEqual(['clear']);
    expect(r.black()).toBe(endingTitle('clear'));
    expect(r.restarts.map((x) => x.after)).toEqual(['reinstall']);
  });

  test('negative: MICO (the board\'s word) locks the box till tomorrow, and nobody can be deleted', async () => {
    const r = await withPeople();
    r.to(tpAt(1, '14:00'));
    const { at, spot } = boxSite();
    expect(r.useAt(at, spot)).toMatchObject({ use: 'keyBox' });
    fakes.Pad.last!.key('MICO');
    r.run(2);
    expect(r.game.story.tool.taken).toBe(false);
    for (const id of named(r).filter((id) => talkable(r).includes(id)).slice(0, 2)) {
      const p = r.game.peopleSystem.poses.find((q) => q.id === id)!;
      r.at(p.x + 1.5, p.z, -Math.PI / 2);
      r.input.next = { tool: true };
      r.tick();
      r.input.next = { fire: true };
      r.tick();
    }
    expect(r.game.tool.raised).toBe(false); // no tool to raise
    expect(r.game.story.tool.deleted).toEqual([]);
    expect(r.ids).toEqual([]);
  });
});
