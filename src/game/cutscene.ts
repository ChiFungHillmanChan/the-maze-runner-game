import type * as THREE from 'three';
import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import { CAST, type NpcId } from '../people/cast';
import type { Spot } from '../people/places';
import type { PropView } from '../story/beat';
import type { SceneId } from '../story/ids';
import { BRAKE } from '../story/liftRide';
import { withName } from '../story/names';
import {
  SceneQueue, SkipHold, cuesBetween, readFor, resolveAt, sceneEnd, sceneFrame, sceneMayStart, type AnchorCtx, type Scene, type SceneCall,
  type SceneCue, type SceneFrame,
} from '../story/scene';
import { sceneFor } from '../story/scenes/index';
import { VIEW_FOV, type SceneKit } from '../render/scene';
import { createShaft } from '../render/shaft';
import { LiftCabin } from '../render/cutscene/liftCabin';
import { speakerName, type CutsceneOverlay, type OverlayLine } from '../ui/cutscene';
import { replay } from './replay';
import type { InputFrame } from './input';
import type { StageLayer, StagePose } from './people';
import type { PlayerState } from './player';
import type { RunSystem } from './system';

// The cutscene player (Phase 4, C2–C4): plays the story's scenes (story/scene) in the running game. While one plays,
// time stands still (pause 'scene'): the scene runs on the frame's real seconds, Game films it from the frame's camera,
// the actors stand where it says, the overlay draws the bars, the subtitles and the skip ring, and the story's sounds
// play from its cues. Holding Space or Esc (or the touch Skip button) for SCENES.skipHold s skips it. Either way it
// ends in the same state: the player stands where the scene ends, and the story hears that it is done (onDone).

/**
 * Real seconds the black of a scene that ended faded (skipped in a fade, or ending on black) takes to clear off the
 * world it hands back to: the world fades up, never cuts in.
 */
export const HANDBACK_FADE = 0.5;

/** What a scene waits for (sceneMayStart): a talk, a menu (the journal, the pen, a page, the exit panel), a blackout, a hiding spot, a hidden tab. */
export type SceneGate = Parameters<typeof sceneMayStart>[0];

/**
 * One frame of a scene's time: `t` moves on by the frame's real seconds up to `length`, where the scene ends; a hidden
 * tab moves nothing, and a skip ends it at once. Pure.
 */
export function cutsceneStep(t: number, realDt: number, length: number, skip: boolean, tabHidden: boolean): { t: number; done: 'end' | 'skip' | null } {
  if (tabHidden) return { t, done: null };
  if (skip) return { t: length, done: 'skip' };
  const next = t + Math.max(0, realDt);
  return next >= length ? { t: length, done: 'end' } : { t: next, done: null };
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/**
 * The cage as a scene's `cage` cues have it at `t`, for CageView.storyPose: `lift` 0 down the shaft to 1 at the ground,
 * `hatch` 0 shut to 1 open. `shut` is down and shut; `rising` eases up from its cue to the ground by the next cage cue
 * (the scene's end if none comes), or over its own `over` seconds when it has them; `open` is up, its leaves sliding
 * apart over CAGE.hatch s after a cue before it, or open from the first frame when the scene starts with it open. An
 * `open` cue that comes while a rising cue's `over` is still running does not snap the car to the top: the ease goes on
 * to its end, while the hatch slides from the open cue, so a scene can have the leaves parted before the car reaches
 * them. Null before the first cage cue, or for a state it does not know: the cage is left as base life has it.
 */
export function storyCage(s: Scene, t: number): { lift: number; hatch: number } | null {
  const cues = s.cues.flatMap((c) => (c.kind === 'prop' && c.id === 'cage' ? [c] : [])).sort((a, b) => a.t - b.t);
  let i = -1;
  while (i + 1 < cues.length && cues[i + 1].t <= t) i++;
  if (i < 0) return null;
  const c = cues[i];
  switch (c.state) {
    case 'shut':
      return { lift: 0, hatch: 0 };
    case 'rising': {
      const until = c.over !== undefined ? c.t + c.over : (cues[i + 1]?.t ?? s.length);
      return { lift: until > c.t ? smoothstep(clamp01((t - c.t) / (until - c.t))) : 1, hatch: 0 };
    }
    // Beta stage 07's rides: the car sinking from the top with the leaves open, and the car at the bottom with the leaves
    // opening over the shaft's climber.
    case 'sinking': {
      const until = c.over !== undefined ? c.t + c.over : (cues[i + 1]?.t ?? s.length);
      return { lift: until > c.t ? 1 - smoothstep(clamp01((t - c.t) / (until - c.t))) : 0, hatch: 1 };
    }
    case 'down':
      return { lift: 0, hatch: smoothstep(clamp01((t - c.t) / CONFIG.CAGE.hatch)) };
    case 'open': {
      const rise = cues[i - 1];
      const riding = rise?.state === 'rising' && rise.over !== undefined && rise.over > 0;
      return { lift: riding ? smoothstep(clamp01((t - rise.t) / rise.over!)) : 1, hatch: i === 0 ? 1 : smoothstep(clamp01((t - c.t) / CONFIG.CAGE.hatch)) };
    }
    default:
      return null;
  }
}

/** The hatch's cage as a scene poses it (render/base CageView): the shaft is drawn in its frame. */
export interface SceneCage {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  storyPose(lift: number, hatch: number): void;
}

/** What the player needs of a run (Game). */
export interface CutsceneHost {
  /** The run's scene, which the shaft joins, and its camera, whose fov a scene's ending puts back. */
  readonly kit: Pick<SceneKit, 'scene' | 'camera'>;
  /** The bars, subtitles, card, fades and skip ring (ui/cutscene). */
  readonly overlay: Pick<CutsceneOverlay, 'show' | 'hide'>;
  /**
   * The black left over the world once a scene that ended faded hands back, 0 (clear) to 1, set each frame as it clears
   * (HANDBACK_FADE) and last to 0. It stands over the overlay, so a scene starting under it is faded up too.
   */
  fade(level: number): void;
  /** The people, who stand where the scene's actors are (PeopleSystem.stage, on the scene's layer). */
  readonly people: { stage(layer: StageLayer, poses: readonly StagePose[] | null): void };
  /** The story's sounds, and the ears: at the scene's eye while one films, back on the player when it ends (filmFrom). */
  readonly audio: Pick<AudioEngine, 'story' | 'hushStory' | 'filmFrom'>;
  readonly cage: SceneCage;
  /** Where the anchors stand now: the player, the people, the places. A scene reads them once, as it starts. */
  anchors(): AnchorCtx;
  /** The player, handed back where the scene ends. */
  readonly player: Pick<PlayerState, 'x' | 'z' | 'yaw' | 'pitch'>;
  /** This frame's input: whether the skip is held. */
  input(): Pick<InputFrame, 'skipHeld'>;
  /** What a scene waits for, now. */
  gate(): SceneGate;
  /** The player's name, once they have one: the subtitles name "you" by it, and fill `{name}` with it (story/names withName). */
  name(): string | null;
  /**
   * Whether the run opens on a scene not yet started (StorySystem.opensOnScene: a New Game's Found). Asked each frame
   * drawn until a scene starts or it answers false (none: false); while it says yes, the frame is drawn black (R15).
   */
  opening?(): boolean;
  /**
   * Whether a scene filmed with your body (one with a third track) must wait for it to come in (Game.bodyComing, R27):
   * none such starts meanwhile. A scene with no third track is filmed as written, with no body, and never waits (R29).
   */
  waitBody?(): boolean;
  /**
   * Whether the story cues a scene as scene `id` ends, on the step after (StorySystem.cuesOnEnd; the
   * opening no longer uses it). The frames until it starts are drawn black (R25), as are those before a scene already waiting.
   */
  handsOn?(id: SceneId): boolean;
  /** A scene's `dev` cue at its time (beta stage 12): the dev types `text` in their caption, if its `only` tag holds. */
  dev?(id: string, text: string, only?: string): void;
  /** A scene's `screen` cue at its time: special screen `id` in `state` (`off` takes it down). */
  screen?(id: string, state: string): void;
  /** The scene is over (watched or skipped): every special screen it put up comes down. */
  screensOff?(): void;
  /** Beta stage 11: a scene's `fx` cue passed (Game: EndingFxSystem.cue); null as a scene ends, watched or skipped: every effect down. */
  fx?(c: FxCue | null): void;
}

/** A scene's effect cue (story/endingFx). */
export type FxCue = SceneCue & { kind: 'fx' };

/** The scene playing: its anchors, frozen as it started, how far in it is, and how far its cues have played. */
interface Playing {
  scene: Scene;
  anchors: AnchorCtx;
  t: number;
  cuedTo: number;
}

/**
 * Plays the story's scenes, one at a time, in the order they were asked for (play). A scene starts only at the end of
 * a step of play (startNext: no pause, no blackout, no escape, and nothing in the step that caught the player) with
 * nothing in the way (SceneGate), so one asked for during a talk plays when the talk closes. Game calls advance() once
 * a drawn frame before it places the camera, films the frame it
 * returns (placeCamera, followShadow, dimLights), and draw() (as a run system, after base life) poses the cage and the
 * shaft, the props and the overlay. The shaft, cage and lights cues are its own; the other props go to setProps' view.
 */
export class CutscenePlayer implements RunSystem {
  /**
   * A scene ended, watched to the end or skipped (`skipped`): the story acts on this, never on the scene's cues. `ended`
   * is where its actors stand at its end (none if it could not be placed), which they hold once it lets them go (C28).
   */
  onDone: ((id: SceneId, skipped: boolean, ended: SceneFrame['actors']) => void) | null = null;
  /** A scene starts: called before its first frame is drawn. */
  onStart: ((id: SceneId) => void) | null = null;
  private readonly queue = new SceneQueue();
  /** Fed every frame, scenes or not, and reset as each starts: a hold begun before a scene never skips it. */
  private readonly skip = new SkipHold();
  private readonly shaft = createShaft();
  private readonly cabin = new LiftCabin();
  private props: { apply(p: readonly PropView[]): void } | null = null;
  private playing: Playing | null = null;
  /** The frame advance() made this frame, which draw() shows. */
  private shot: SceneFrame | null = null;
  /** The story's `say` line on its strip (OverlayFrame.live), and the real seconds it stays up. */
  private live: { line: OverlayLine; left: number } | null = null;
  /** The black still over the world after a scene that ended faded (host.fade), and whether it is still being cleared. */
  private black = 0;
  private clearing = false;
  /** How the last scene ended (lastSkipped). */
  private skippedLast = false;
  /**
   * Until the first scene starts, whether the run opens on one (host.opening), and whether its black is up: the frames
   * before a New Game's Found are drawn black (R15), as the overlay's fade at 1, which is what Found opens on.
   */
  private veiled = true;
  private veilUp = false;
  /**
   * A scene ended with another due at once (R25): one already waiting, or one the story cues as it ends (host.handsOn).
   * Until that one starts, each frame is drawn black, as the opening's (R15). `endFrame` holds from the end until the
   * next step of play (startNext), which is where the story cues it: frames drawn before that step (the end's own, and
   * any paused after it, as an Esc skip's lost pointer lock pauses) keep the black; after it the black holds only while
   * a scene waits (B).
   */
  private bridging = false;
  private endFrame = false;
  /** The scene playing started under the black (startedOnBlack). */
  private onBlack = false;

  constructor(private readonly host: CutsceneHost) {
    host.kit.scene.add(this.shaft.group, this.cabin.root);
  }

  /**
   * Asks for a scene: it waits its turn (a scene already waiting is not asked for twice). `first` puts it ahead of the
   * scenes waiting: an ending's movie (stage 10), which nothing may play before.
   */
  play(c: SceneCall, first = false): void {
    this.queue.push(c, first);
  }

  /** A scene is playing: time stands still (pause 'scene'). */
  filming(): boolean {
    return this.playing !== null;
  }

  /** A scene has been asked for and waits its turn: a talk that closes now hands over to it (BS-3). */
  waiting(): boolean {
    return this.queue.size > 0;
  }

  /**
   * The last scene to end was skipped (held, or it could not be placed) rather than watched to its end; false before any.
   * Game hands back from a third-person scene with a blend only after one watched to its end (R8).
   */
  get lastSkipped(): boolean {
    return this.skippedLast;
  }

  /**
   * Whether the black before the scene the run opens on is up (R15): a New Game's opening scene is due and has not
   * started. Asked afresh (host.opening), so it holds on a run's first step too, before any frame has drawn it. Under it
   * Game opens no panel that would hold that scene, unseen under the black, and offers nothing to use (R17).
   */
  get openingBlack(): boolean {
    return this.veiled && this.host.opening?.() === true;
  }

  /**
   * The scene playing started under a black with no play frame before it: the opening's (R15) or the one between two
   * scenes back to back (R25). Game cuts into it, never easing from the play camera (R29); false with none playing.
   */
  get startedOnBlack(): boolean {
    return this.playing !== null && this.onBlack;
  }

  /** The scene playing, or null. */
  get playingId(): SceneId | null {
    return this.playing?.scene.id ?? null;
  }

  /** How far into the playing scene it is, in its own seconds, as of this frame's advance; null with none playing. */
  sceneTime(): number | null {
    return this.playing?.t ?? null;
  }

  /** Where the playing scene's actors stand, as of its last frame; null with none playing. */
  actors(): SceneFrame['actors'] | null {
    return this.playing ? (this.shot?.actors ?? null) : null;
  }

  /**
   * A line the story says out of a scene (a `say` cue: Rook at a tour stop), on the overlay's own strip for as long as it
   * takes to read (readFor), on real seconds. It shows beside a scene's subtitle too, and a newer line replaces it.
   */
  say(who: NpcId | null, text: string): void {
    const name = this.host.name(), line = withName(text, name);
    this.live = { line: { who: speakerName(who, name), text: line }, left: readFor(line) };
  }

  /** A `say` line is up, still being read. */
  get saying(): boolean {
    return this.live !== null && this.live.left > 0;
  }

  /**
   * The story's `say` line is taken down now, read or not (a `cut` cue: nobody's words outlive the cut that ends them).
   * The next frame drawn hides its strip; a scene's own subtitle is not touched, and a line said after this stands.
   */
  unsay(): void {
    if (this.live) this.live.left = 0;
  }

  /** Where the scene's props other than the shaft and the cage are drawn (render/storyProps), or none. */
  setProps(v: { apply(p: readonly PropView[]): void } | null): void {
    this.props = v;
  }

  /**
   * At the end of a step of play, once the step has settled (Game calls it after the Husks: a catch in that very step
   * has started the death fade, and no scene starts over it), the next scene waiting starts if nothing is in its way
   * (SceneGate), and the player's body is not still coming (waitBody).
   * Not RunSystem.step, which runs before the Husks.
   */
  startNext(): void {
    this.endFrame = false; // a step of play since the end: the story has had its say (R25, B)
    const head = this.queue.head;
    if (this.playing || head === null || (sceneFor(head.id).third !== undefined && this.host.waitBody?.() === true)) return;
    const next = this.queue.next(sceneMayStart(this.host.gate()));
    if (next) this.start(next);
  }

  /**
   * The scene's next frame, `realDt` real seconds on, or null with none playing: Game films it. The skip hold hears
   * every frame. The sound cues passed play once each, heard from the frame's own eye (the ears are put there first, so
   * a sound on a cut's frame is heard from where the cut goes); a scene that ends or is skipped here hands back and is done.
   * A scene that cannot be placed (an anchor its beat did not pass) is ended at once as skipped, so nothing waits on it.
   */
  advance(realDt: number): SceneFrame | null {
    const skipped = this.skip.update(this.host.input().skipHeld === true, realDt);
    if (this.black > 0) this.black = Math.max(0, this.black - Math.max(0, realDt) / HANDBACK_FADE);
    const p = this.playing;
    if (!p) return null;
    const { t, done } = cutsceneStep(p.t, realDt, p.scene.length, skipped || replay.skip(p.scene.id), this.host.gate().tabHidden);
    let f: SceneFrame | null = null;
    try {
      // Only the placing is guarded: the frame, the sounds' spots and the actors.
      if (!done) {
        f = sceneFrame(p.scene, t, p.anchors);
        const { cam } = f;
        this.host.audio.filmFrom({ x: cam.x, z: cam.z, yaw: Math.atan2(cam.lookX - cam.x, -(cam.lookZ - cam.z)) });
      }
      if (done !== 'skip') this.sound(p, t);
      p.t = t;
      if (f) this.host.people.stage('scene', f.actors.map((a) => ({ id: a.who, x: a.x, z: a.z, yaw: a.yaw, motion: a.motion })));
    } catch (e) {
      console.warn(`[shiftwall] the scene "${p.scene.id}" could not be placed, so it is skipped`, e);
      this.finish(true);
      return null;
    }
    if (!f) {
      this.finish(done === 'skip');
      return null;
    }
    this.shot = f;
    return f;
  }

  /**
   * The frame on show: the cage and the shaft, the other props, and the overlay; the black of a hand-back clearing; and,
   * with no scene, the story's `say` line on its own, which counts down on `realDt`.
   */
  draw(_dt = 0, realDt = 0): void {
    if (this.clearing) {
      this.host.fade(this.black);
      this.clearing = this.black > 0;
    }
    const live = this.liveLine(realDt);
    const p = this.playing, f = this.shot;
    if (!p || !f) {
      // Before the scene the run opens on, black (R15): not the blackout, which a scene waits for, but its own fade. And
      // between two scenes back to back, the same black (R25): the play view never shows between them.
      if (this.veiled) this.veiled = this.host.opening?.() === true;
      if (this.bridging && !this.endFrame && this.queue.size === 0) this.bridging = false; // none came: a lone scene after all
      const black = this.veiled || this.bridging;
      if (black || live) {
        this.host.overlay.show({ letterbox: 0, line: null, fade: black ? 1 : 0, flash: 0, card: null, skip: 0, live: live ?? null, filming: false });
        this.veilUp = black;
      } else if (live === undefined || this.veilUp) {
        this.veilUp = false;
        this.host.overlay.hide();
      }
      return;
    }
    const id = p.scene.id;
    const riding = id === 'liftDown' || id === 'liftUp';
    const cage = riding ? null : storyCage(p.scene, p.t);
    if (cage) this.host.cage.storyPose(cage.lift, cage.hatch);
    const shaft = this.shaft, axis = f.props.find((v) => v.id === 'shaft');
    const lift = riding && axis
      ? this.cabin.pose(id === 'liftUp', p.t, axis, p.anchors.player, f.lights)
      : cage?.lift ?? 0;
    shaft.group.visible = axis?.state === 'on';
    if (axis?.state === 'on') {
      const { position, quaternion } = this.host.cage;
      if (riding || id === 'liftClimb') {
        shaft.group.position.set(axis.x, 0, axis.z);
        shaft.group.quaternion.identity();
      } else {
        shaft.group.position.set(position.x, 0, position.z);
        shaft.group.quaternion.copy(quaternion);
      }
      shaft.setLift(lift);
      shaft.setLamp(f.lights); // the scene's lights cues are the lamps' flicker down the shaft
    }
    this.props?.apply(f.props.filter((v) => v.id !== 'shaft' && v.id !== 'cage'));
    // The scene's words say `{name}` for the player's name (the welcome, Ivo's thanks): filled, with the stand-in before one.
    const name = this.host.name();
    const line = f.line && { who: speakerName(f.line.who, name), text: withName(f.line.text, name) };
    const card = f.card === null ? null : withName(f.card, name);
    this.host.overlay.show({ letterbox: f.letterbox, line, fade: f.fade, flash: f.flash, card, skip: this.skip.progress, live: live ?? null, filming: true });
  }

  /** The `say` line still up after `realDt` more seconds: the line, null for none, or undefined on the frame it goes. */
  private liveLine(realDt: number): OverlayLine | null | undefined {
    const l = this.live;
    if (!l) return null;
    l.left -= Math.max(0, realDt);
    if (l.left > 0) return l.line;
    this.live = null;
    return undefined;
  }

  /** The run is over: a scene still playing stops its sounds and lets go of the ears, and the shaft leaves the scene. */
  dispose(): void {
    if (this.playing) {
      this.host.audio.hushStory();
      this.host.audio.filmFrom(null);
      this.host.screensOff?.();
    }
    this.playing = this.shot = null;
    this.host.overlay.hide();
    this.shaft.group.removeFromParent();
    this.shaft.dispose();
    this.cabin.dispose();
  }

  /**
   * Starts `c`. The anchors are read now and held for the whole scene: the people's spots most of all, since the
   * scene's own actors stand on the stage it reads them from.
   */
  private start(c: SceneCall): void {
    const now = this.host.anchors();
    const spots = new Map<NpcId, Spot>();
    for (const { id } of CAST) {
      try {
        spots.set(id, { ...now.npc(id) });
      } catch {
        // Not in the base now: a scene that names them cannot be placed.
      }
    }
    const anchors: AnchorCtx = {
      player: { ...now.player },
      place: now.place,
      site: c.site ?? now.site,
      npc: (id) => {
        const s = spots.get(id);
        if (!s) throw new Error(`${id} is not in the base for this scene`);
        return s;
      },
    };
    this.skip.reset();
    this.onBlack = this.veilUp || this.bridging; // the black drawn on the frame before (R15, R25): no play frame to ease from
    this.veiled = this.veilUp = this.bridging = false; // the scene draws its own frames from here
    this.playing = { scene: sceneFor(c.id), anchors, t: 0, cuedTo: -1 };
    this.onStart?.(c.id);
  }

  /**
   * The one-shot cues from where the last frame got to, up to `t`: the sounds through the story's sounds, placed when
   * they say where; the dev's lines and the special screens through the host (beta stage 12).
   */
  private sound(p: Playing, t: number): void {
    for (const c of cuesBetween(p.scene, p.cuedTo, t)) {
      if (c.kind === 'dev') this.host.dev?.(c.id, c.text, c.only);
      else if (c.kind === 'screen') this.host.screen?.(c.id, c.state);
      else if (c.kind === 'fx') this.host.fx?.(c); // beta stage 11: the endings' effects (a skip passes none)
      if (c.kind !== 'sound') continue;
      const at = c.at && resolveAt(c.at, p.anchors);
      if (c.id === 'cageLift' && (p.scene.id === 'liftUp' || p.scene.id === 'liftDown')) {
        this.host.audio.story(c.id, undefined, BRAKE - c.t);
      } else this.host.audio.story(c.id, at ? { x: at.x, z: at.z } : undefined);
    }
    p.cuedTo = t;
  }

  /**
   * The scene is over, watched or skipped, and it hands back the same either way: the player stands where it ends
   * (level, if it moved them), a skip stops the story sounds still sounding, the ears are the player's again, everything
   * it put up comes down, and the camera's fov is the player's again (and Game's lights, which it dims only while it
   * films). A scene that ended faded leaves its black over the world to clear (HANDBACK_FADE). Then the story hears it.
   */
  private finish(skipped: boolean): void {
    const p = this.playing;
    if (!p) return; // once per scene
    const black = this.shot?.fade ?? 0; // the frame on screen as it ends
    if (black > this.black) [this.black, this.clearing] = [black, true];
    this.playing = this.shot = null;
    this.skippedLast = skipped;
    if (!skipped) replay.watched(p.scene.id);
    let ended: SceneFrame['actors'] = [];
    try {
      ended = sceneFrame(p.scene, p.scene.length, p.anchors).actors; // where its last frame stands them, watched or skipped
    } catch {
      // It cannot be placed: nobody is held where it would have stood them.
    }
    try {
      const end = sceneEnd(p.scene, p.anchors);
      Object.assign(this.host.player, { x: end.x, z: end.z, yaw: end.yaw });
      if (p.scene.endAt) this.host.player.pitch = 0;
    } catch {
      // Its end cannot be placed: the player stays where they stood.
    }
    if (skipped) this.host.audio.hushStory();
    this.host.audio.filmFrom(null);
    this.host.screensOff?.();
    this.host.fx?.(null); // beta stage 11: every effect the scene put up comes down
    // Another scene due at once (R25): waiting already, or cued by the story as this one ends. Its frames until then are
    // drawn black (draw); a lone scene hands back as ever.
    try {
      this.bridging = this.queue.size > 0 || this.host.handsOn?.(p.scene.id) === true;
    } catch {
      this.bridging = this.queue.size > 0;
    }
    this.endFrame = this.bridging;
    if (!this.bridging) this.host.overlay.hide();
    this.host.people.stage('scene', null);
    this.shaft.group.visible = false;
    this.cabin.root.visible = false;
    this.props?.apply([]);
    const camera = this.host.kit.camera;
    if (camera.fov !== VIEW_FOV) {
      camera.fov = VIEW_FOV;
      camera.updateProjectionMatrix();
    }
    try {
      this.onDone?.(p.scene.id, skipped, ended);
    } catch (e) {
      // The story's own fault: the scene is over all the same, and the frame draws on.
      console.error(`[shiftwall] the story failed on the end of the scene "${p.scene.id}"`, e);
    }
  }
}
