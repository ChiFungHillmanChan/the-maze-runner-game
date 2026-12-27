import { tr } from '../core/i18n';
import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../core/clock';
import type { HideMeter } from '../core/hiding';
import type { Guide } from '../game/guide';
import type { StoryHud } from '../story/beat';
import type { HudClockView } from '../story/hudClock';
import { countdownText } from './clockText';
import { GLOW_LINE } from './glowMarks';
import { GuideCard } from './guideCard';
import { HudClockBar } from './hudClockBar';
import type { TaskPanelState } from './taskHud';
import { scrub } from './scrub';

/** A short toast fades this long after it appears. */
export const TOAST_MS = 2500;
/** A longer one stays up this long for each character, to be read (the runner test's rules are about 200). */
export const TOAST_MS_PER_CHAR = 65;
/** No toast stays up longer than this, however long. */
export const TOAST_MAX_MS = 8000;

/** A person's words stay at least this long: they come as the talk's panel shuts, elsewhere on the screen. */
export const WORDS_MS = 4500;

/** How long a toast of `text` stays up: TOAST_MS (WORDS_MS for a person's `words`), or its reading time if that is more, up to TOAST_MAX_MS. */
export const toastMs = (text: string, words = false): number => Math.min(TOAST_MAX_MS, Math.max(words ? WORDS_MS : TOAST_MS, text.length * TOAST_MS_PER_CHAR));

export interface HudState {
  /** Player yaw: 0 faces north, growing clockwise. */
  yaw: number;
  /** 0..1. A full bar hides once sprint has been released. */
  stamina: number;
  /** Sprint must be released before another burst, even if the bar has filled. */
  winded?: boolean;
  touch?: boolean;
  /** Wall-top jump range in cells, zero or absent without a moving take-off. */
  jumpCells?: number;
  /** Fold routine guidance during and just after a sprint. */
  compactGuide?: boolean;
  day: number;
  phase: Phase;
  /** 0..1 through the current phase. */
  phaseProgress: number;
  /** Pages held. */
  pages: number;
  /** Of how many: the build's six (CONFIG.PAGES) when absent; seven once the terminal has printed page 7 (beta 15b). */
  pagesOf?: number;
  prompt: string | null;
  /** A toast to start this frame, or null. */
  toast: string | null;
  /** That toast is something a person says. */
  toastWords?: boolean;
  /** The air timer while the player is hidden or out breathing; leave it out and the meter hides. */
  hide?: HideMeter;
  /** Crouching: `Crouching` shows under the stamina bar. */
  crouched: boolean;
  /** A fed day (a meal yesterday): the sprint lasts longer, and the stamina bar is ringed in gold. */
  fed: boolean;
  /** Today's duty under the day (`Duty: Farming with Sol`, then `Duty done`), or null for none. */
  duty: string | null;
  /** The story's lines: its meter, and the items beside the stamina (its objective is the Today card's). Null for none. */
  story: StoryHud | null;
  /** The Today card under the clock (game/guide): what to do now, how and where. Absent or null hides it. */
  guide?: Guide | null;
  /** The card's where line, `↙ woodpile · 50 m`, or null. */
  where?: string | null;
  /** The running task's panel state while the card shows the task: its bar, beat and flash, live. */
  task?: TaskPanelState | null;
  /** True while the story holds the night (the final run): the clock's countdown line hides. Absent means false. */
  clockHeld?: boolean;
  /**
   * The dev's clock (beta §17.2, story/hudClock): when given, the chip reads `DAY 3 · 19:42` over `next build 21:00 ·
   * 1:12` with the build bar under them. Absent or null: the day and the phase countdown, no bar.
   */
  clock?: HudClockView | null;
  /**
   * The pinned mission's line under the Today card: `★★★ Late from the maze`, and where it is, `↗ Ivo's cache · 40 m`,
   * or null. Absent or null hides it (GameUi gives none while the card already speaks for that mission).
   */
  pin?: { text: string; where: string | null } | null;
  /** The roots are glowing (spec 7.2): `GLOW_LINE` shows under the pin. Absent means false. */
  glow?: boolean;
}

/**
 * The pin's line in the parts the chip lays out. On a narrow stack a full-size screen cuts `rest`, then `place`
 * (02-hud.css); a short screen leaves `place` out whole, with `sep`, and only then cuts `rest` (10-compact.css). The
 * others are never cut. Read one after another they are the line as it was written.
 */
export interface PinParts {
  /** How many stars the line starts with: 3 for `★★★ Late from the maze`, 0 for a line with none. */
  stars: number;
  /** The title's first word, and the rest of the title with the space before it ('' for a title of one word). */
  first: string;
  rest: string;
  /** The dot and the direction marker, ` · ↗ `; ` · ` alone when the place is here; '' with no place. */
  mark: string;
  /** The place's name: `The truck, by the workshop`. */
  place: string;
  /** The dot between the place's name and how far, ` · `: the name's own, so the line reads without both ('' with no distance). */
  sep: string;
  /** How far: `120 m`, or `here`. */
  far: string;
}

/** A where line's direction marker and the space after it (game/guide ARROWS). */
const WHERE_ARROW = /^[↑↗→↘↓↙←↖] /;

/**
 * Splits the pin's line (story/missionBoard pinLine: `★★★ Late from the maze`) and its where line (game/guide whereText:
 * `↗ Ivo's cache · 40 m`, or `Ivo's cache · here`, or null). How far is what follows the where line's last dot, so a
 * place with a dot of its own (`Zone C · the collapsed arch`) stays whole.
 */
export function pinParts(text: string, where: string | null): PinParts {
  const stars = /^★*/.exec(text)![0].length;
  const title = stars > 0 ? text.slice(stars).replace(/^ /, '') : text;
  const space = title.indexOf(' ');
  const first = space < 0 ? title : title.slice(0, space), rest = space < 0 ? '' : title.slice(space);
  if (where === null) return { stars, first, rest, mark: '', place: '', sep: '', far: '' };
  const arrow = WHERE_ARROW.exec(where)?.[0] ?? '';
  const dot = where.lastIndexOf(' · ');
  const end = dot < arrow.length ? where.length : dot, sep = where.slice(end, end + 3);
  return { stars, first, rest, mark: ` · ${arrow}`, place: where.slice(arrow.length, end), sep, far: where.slice(end + sep.length) };
}

/** The pin's parts, in the order they are read: each a `hud-pin-<name>` box. */
const PIN_BOXES = ['stars', 'first', 'rest', 'mark', 'place', 'sep', 'far'] as const;

/**
 * A prompt as the HUD draws it: the key as a keycap, then the verb. A desktop prompt comes as `'E  Take the page'`
 * (the key, two spaces, the words); touch mode's, and the exit panel's dark line, come with no key.
 */
export function promptParts(prompt: string): { key: string | null; verb: string } {
  const m = /^(\S{1,5}) {2}(\S[\s\S]*)$/.exec(prompt);
  return m ? { key: m[1], verb: m[2] } : { key: null, verb: prompt };
}

/** The breath's label in a hiding place: how long you can still hold it, or that you are getting it back. */
export const hideMeterText = (m: HideMeter): string => (m.breathing ? 'Catching your breath' : `Holding your breath · ${m.seconds} s`);

const TAU = Math.PI * 2;
const PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
const CYCLE = PHASES.reduce((s, p) => s + PHASE_LENGTH[p], 0);

/**
 * The day the HUD shows (ruling R15): the clock's cycle, except that dawn already reads as the coming day, as the
 * player wakes into it. Display only; the clock's dawn still belongs to the night that just ended. It has no end.
 */
export function hudDay(tp: TimePoint): number {
  return tp.phase === 'dawn' ? tp.day + 1 : tp.day;
}

/** "Day 12": the days have no end to count towards. */
export function dayLabel(day: number): string {
  return `Day ${day}`;
}

/** The compass bearing faced, in degrees clockwise from north, in [0, 360). */
export function headingDeg(yaw: number): number {
  return (((yaw % TAU) + TAU) % TAU) * (180 / Math.PI);
}

/** How far through the whole day-dusk-night-dawn cycle a point is, 0..1, starting at daybreak. */
export function cycleFraction(phase: Phase, progress: number): number {
  let before = 0;
  for (const p of PHASES) {
    if (p === phase) break;
    before += PHASE_LENGTH[p];
  }
  return (before + progress * PHASE_LENGTH[phase]) / CYCLE;
}

/** Compass strip: width in CSS px and the degrees it spans. */
const STRIP_W = 360;
const STRIP_SPAN = 180;
const PX_PER_DEG = STRIP_W / STRIP_SPAN;
const LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Sun dial: viewBox size, ring radius, and the dial turned so that midday stands at the top. */
const DIAL = 40;
const RING = 14;
const NOON = cycleFraction('day', 0.5);

const SVG = 'http://www.w3.org/2000/svg';

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A point on the dial ring at cycle fraction f, clockwise from the top. */
function ringPoint(f: number): string {
  const a = (f - NOON) * TAU;
  return `${(DIAL / 2 + RING * Math.sin(a)).toFixed(2)} ${(DIAL / 2 - RING * Math.cos(a)).toFixed(2)}`;
}

/**
 * The in-game HUD, in corner stacks (spec §5.3): each is a flex column, so a part that hides closes its stack up and
 * nothing is placed by adding up the sizes of the parts above it.
 * - Top left (`.hud-stack-tl`): the clock chip (sun dial, the day, and the countdown to the next change), the Today card
 *   (ui/guideCard: what to do now, how and where), the pinned mission's one line, the glow's line while the roots glow,
 *   today's duty, and then the task panel
 *   (TaskHud mounts itself there).
 * - Top centre: the compass strip, on its own.
 * - Top right (`.hud-stack-tr`): pages held, then the mini map (MiniMap mounts itself there).
 * - The prompt group (`.hud-prompt-group`), 22% up the screen: the story's meter above the interaction prompt, whose
 *   key is drawn as a keycap. The meter keeps its place whether or not a prompt shows.
 * - Bottom centre (`.hud-bottom`): the air timer, the crouch mark and the stamina bar (ringed in gold on a fed day),
 *   with the story's items beside the stamina.
 * - The toast, on its own layer above the overlays.
 * The story's lines show only while the story gives them, and the card while a guide is given. update() is cheap to
 * call every frame; it only touches the DOM when something it shows has changed.
 */
export class Hud {
  private readonly strip: HTMLElement;
  private readonly dayText: HTMLElement;
  private readonly countdownEl: HTMLElement;
  private readonly clockBar: HudClockBar;
  private readonly hand: SVGGElement;
  private readonly orb: SVGCircleElement;
  private readonly pagesText: HTMLElement;
  private readonly stamina: HTMLElement;
  private readonly staminaFill: HTMLElement;
  private readonly movement: HTMLElement;
  private readonly hideEl: HTMLElement;
  private readonly hideLabel: HTMLElement;
  private readonly hideFill: HTMLElement;
  private readonly crouchEl: HTMLElement;
  private readonly dutyEl: HTMLElement;
  private readonly pinEl: HTMLElement;
  /** The pin's boxes, as PIN_BOXES orders them. */
  private readonly pinBoxes: HTMLElement[];
  private readonly glowEl: HTMLElement;
  private readonly card: GuideCard;
  private readonly storyMeter: HTMLElement;
  private readonly storyMeterLabel: HTMLElement;
  private readonly storyMeterFill: HTMLElement;
  private readonly itemsEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly promptKey: HTMLElement;
  private readonly promptVerb: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastTimer = 0;
  /** A person's words are up as a toast. */
  wordsUp = false;
  /** What is on screen now, so unchanged values skip the DOM. */
  private shown = {
    strip: '', head: '', hand: '', moon: false, pages: '', stamina: '', movement: '', fed: false, hide: '', crouched: false, duty: null as string | null,
    pin: null as string | null, glow: false, prompt: null as string | null, countdown: null as string | null, warn: false,
    meterLabel: null as string | null, meterFill: -1, items: null as string | null,
  };

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;

    const compass = div(doc, 'hud-compass hud-chip');
    compass.style.width = `${STRIP_W}px`;
    this.strip = compass.appendChild(div(doc, 'hud-strip'));
    // The strip's middle at the box's middle, so a box narrowed by the stylesheet (short screens) still centres the heading.
    this.strip.style.left = `calc(50% - ${STRIP_W / 2}px)`;
    // Bearings from -STRIP_SPAN/2 to 360 + STRIP_SPAN/2, so any heading has a full window of marks around it.
    for (let b = -STRIP_SPAN / 2; b <= 360 + STRIP_SPAN / 2; b += 15) {
      const at = (b + STRIP_SPAN / 2) * PX_PER_DEG;
      const label = b % 45 === 0 ? LABELS[(((b / 45) % 8) + 8) % 8] : null;
      const mark = div(doc, label ? `hud-mark${label.length === 1 ? ' hud-cardinal' : ''}` : 'hud-tick', label ?? '');
      mark.style.left = `${at}px`;
      this.strip.append(mark);
    }
    compass.append(div(doc, 'hud-caret'));

    // The corner stacks, in this order; TaskHud and MiniMap mount into theirs after this.
    const topLeft = div(doc, 'hud-stack hud-stack-tl');
    const topRight = div(doc, 'hud-stack hud-stack-tr');
    const promptGroup = div(doc, 'hud-stack hud-prompt-group');
    const bottom = div(doc, 'hud-stack hud-bottom');

    const day = div(doc, 'hud-day hud-chip');
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'hud-dial');
    svg.setAttribute('viewBox', `0 0 ${DIAL} ${DIAL}`);
    let from = 0;
    for (const p of PHASES) {
      const to = from + PHASE_LENGTH[p] / CYCLE;
      const arc = doc.createElementNS(SVG, 'path');
      arc.setAttribute('d', `M ${ringPoint(from)} A ${RING} ${RING} 0 ${to - from > 0.5 ? 1 : 0} 1 ${ringPoint(to)}`);
      arc.setAttribute('class', `hud-dial-arc hud-dial-${p}`); // its colour is the phase's token (02-hud.css)
      svg.append(arc);
      from = to;
    }
    this.hand = doc.createElementNS(SVG, 'g');
    const line = doc.createElementNS(SVG, 'line');
    for (const [k, v] of [['x1', DIAL / 2], ['y1', DIAL / 2], ['x2', DIAL / 2], ['y2', DIAL / 2 - RING + 3]] as const) line.setAttribute(k, String(v));
    line.setAttribute('class', 'hud-dial-hand');
    this.orb = doc.createElementNS(SVG, 'circle');
    this.orb.setAttribute('cx', String(DIAL / 2));
    this.orb.setAttribute('cy', String(DIAL / 2 - RING));
    this.orb.setAttribute('r', '4');
    this.orb.setAttribute('class', 'hud-dial-orb');
    this.hand.append(line, this.orb);
    const hub = doc.createElementNS(SVG, 'circle');
    for (const [k, v] of [['cx', DIAL / 2], ['cy', DIAL / 2], ['r', 2]] as const) hub.setAttribute(k, String(v));
    hub.setAttribute('class', 'hud-dial-hub');
    svg.append(this.hand, hub);
    const clockText = div(doc, 'hud-clock-text');
    this.dayText = clockText.appendChild(div(doc, 'hud-day-text'));
    this.countdownEl = clockText.appendChild(div(doc, 'hud-countdown'));
    this.countdownEl.hidden = true;
    this.clockBar = new HudClockBar(doc);
    clockText.append(this.clockBar.root);
    day.append(svg, clockText);

    this.card = new GuideCard(doc);
    // The pin's line in its parts (pinParts), so that a narrow stack cuts only what its screen's rules let it. The
    // place's name and its dot share a box (`named`), and that box shares one with how far (`tail`): a short screen
    // leaves the name out whole and closes how far up to the marker; on a full-size screen the two are no boxes at all.
    this.pinEl = div(doc, 'hud-pin hud-chip');
    this.pinBoxes = PIN_BOXES.map((name) => div(doc, `hud-pin-${name}`));
    const [stars, first, rest, mark, place, sep, far] = this.pinBoxes;
    const named = div(doc, 'hud-pin-named'), tail = div(doc, 'hud-pin-tail');
    named.append(place, sep);
    tail.append(named, far);
    this.pinEl.append(stars, first, rest, mark, tail);
    this.pinEl.hidden = true;
    this.glowEl = div(doc, 'hud-glow hud-chip', GLOW_LINE);
    this.glowEl.hidden = true;
    this.dutyEl = div(doc, 'hud-duty hud-chip');
    this.dutyEl.hidden = true;
    topLeft.append(day, this.card.root, this.pinEl, this.glowEl, this.dutyEl);

    this.pagesText = div(doc, 'hud-pages hud-chip');
    topRight.append(this.pagesText);

    this.storyMeter = div(doc, 'hud-meter hud-story-meter');
    this.storyMeterLabel = this.storyMeter.appendChild(div(doc, 'hud-meter-label', ''));
    this.storyMeterFill = this.storyMeter.appendChild(div(doc, 'hud-meter-fill'));
    this.storyMeter.hidden = true;
    this.promptEl = div(doc, 'prompt');
    this.promptKey = this.promptEl.appendChild(div(doc, 'prompt-key'));
    this.promptVerb = this.promptEl.appendChild(div(doc, 'prompt-verb'));
    this.promptEl.hidden = true;
    promptGroup.append(this.storyMeter, this.promptEl);

    this.hideEl = div(doc, 'hud-meter hud-hide');
    this.hideLabel = this.hideEl.appendChild(div(doc, 'hud-meter-label', ''));
    this.hideFill = this.hideEl.appendChild(div(doc, 'hud-meter-fill'));
    this.hideEl.hidden = true;
    this.crouchEl = div(doc, 'hud-crouch hud-chip', 'Crouching');
    this.crouchEl.hidden = true;
    this.movement = div(doc, 'hud-movement hud-chip');
    this.movement.hidden = true;
    this.stamina = div(doc, 'hud-meter hud-stamina');
    const track = this.stamina.appendChild(div(doc, 'hud-stamina-track'));
    this.staminaFill = track.appendChild(div(doc, 'hud-meter-fill'));
    const tick = track.appendChild(div(doc, 'hud-stamina-tick'));
    tick.style.left = `${CONFIG.PLAYER.sprintResume * 100}%`;
    this.itemsEl = div(doc, 'hud-items hud-chip');
    this.itemsEl.hidden = true;
    bottom.append(this.hideEl, this.crouchEl, this.movement, this.stamina, this.itemsEl);

    this.toastEl = div(doc, 'toast');

    uiRoot.append(compass, topLeft, topRight, promptGroup, bottom, this.toastEl);
  }

  update(s: HudState): void {
    const shown = this.shown;

    const strip = (STRIP_W / 2 - (headingDeg(s.yaw) + STRIP_SPAN / 2) * PX_PER_DEG).toFixed(1);
    if (strip !== shown.strip) this.strip.style.transform = `translateX(${(shown.strip = strip)}px)`;

    const clock = s.clock ?? null;
    const head = clock?.head ?? dayLabel(s.day);
    if (head !== shown.head) this.dayText.textContent = shown.head = head;
    const hand = (cycleFraction(s.phase, Math.min(1, Math.max(0, s.phaseProgress))) - NOON) * 360;
    const handText = hand.toFixed(1);
    if (handText !== shown.hand) this.hand.setAttribute('transform', `rotate(${(shown.hand = handText)} ${DIAL / 2} ${DIAL / 2})`);
    const moon = s.phase === 'night';
    if (moon !== shown.moon) this.orb.classList.toggle('moon', (shown.moon = moon));

    // The countdown changes its words at most once a second, and only then is it written.
    const count = clock ? (clock.line === null ? null : { text: clock.line, warn: clock.warn }) : countdownText(s.phase, s.phaseProgress, s.clockHeld);
    const countText = count?.text ?? null;
    if (countText !== shown.countdown) {
      this.countdownEl.hidden = countText === null;
      this.countdownEl.textContent = (shown.countdown = countText) ?? '';
    }
    const warn = count?.warn ?? false;
    if (warn !== shown.warn) this.countdownEl.classList.toggle('warn', (shown.warn = warn));
    this.clockBar.update(clock);

    const pages = `Pages ${s.pages} / ${s.pagesOf ?? CONFIG.PAGES}`;
    if (pages !== shown.pages) this.pagesText.textContent = shown.pages = pages;

    const full = s.stamina >= 1 && !s.winded;
    const stamina = full ? 'full' : s.stamina.toFixed(3);
    if (stamina !== shown.stamina) {
      shown.stamina = stamina;
      this.stamina.classList.toggle('full', full);
      this.stamina.classList.toggle('low', s.stamina < 0.25);
      if (!full) this.staminaFill.style.transform = `scaleX(${stamina})`;
    }

    if (s.fed !== shown.fed) this.stamina.classList.toggle('fed', (shown.fed = s.fed));

    const movement = s.hide ? '' : s.winded
      ? (s.touch ? 'Winded · ease back inside the ring' : 'Winded · release Shift')
      : s.jumpCells ? `Jump · ${s.jumpCells} cells` : '';
    if (movement !== shown.movement) {
      this.movement.textContent = shown.movement = movement;
      this.movement.hidden = movement === '';
      this.movement.classList.toggle('warn', !!s.winded);
    }

    const text = s.hide ? hideMeterText(s.hide) : '';
    const fill = s.hide ? Math.min(1, Math.max(0, s.hide.fill)).toFixed(3) : '';
    const hide = `${text}|${fill}`;
    if (hide !== shown.hide) {
      shown.hide = hide;
      this.hideEl.hidden = !s.hide;
      if (s.hide) {
        this.hideLabel.textContent = text;
        this.hideFill.style.transform = `scaleX(${fill})`;
        this.hideEl.classList.toggle('breathing', s.hide.breathing);
      }
    }

    if (s.crouched !== shown.crouched) this.crouchEl.hidden = !(shown.crouched = s.crouched);

    if (s.duty !== shown.duty) {
      this.dutyEl.textContent = (shown.duty = s.duty) ?? '';
      this.dutyEl.hidden = s.duty === null;
    }

    this.card.update(s.guide ?? null, s.where ?? null, s.task ?? null, s.compactGuide, s.prompt !== null);

    const pin = s.pin ? (s.pin.where === null ? s.pin.text : `${s.pin.text} · ${s.pin.where}`) : null;
    if (pin !== shown.pin) {
      shown.pin = pin;
      this.pinEl.hidden = !s.pin;
      if (s.pin) {
        const p = pinParts(s.pin.text, s.pin.where);
        // The row of stars is the line's own text; a short screen shows the number in its place (10-compact.css).
        const texts = [p.stars > 0 ? `${'★'.repeat(p.stars)} ` : '', p.first, p.rest, p.mark, p.place, p.sep, p.far];
        this.pinBoxes.forEach((box, i) => (box.textContent = texts[i]));
        this.pinEl.setAttribute('data-count', p.stars > 0 ? `${p.stars}★ ` : '');
      }
    }

    const glow = s.glow === true;
    if (glow !== shown.glow) this.glowEl.hidden = !(shown.glow = glow);

    const story = s.story;
    const items = story?.items ?? null;
    if (items !== shown.items) {
      this.itemsEl.textContent = (shown.items = items) ?? '';
      this.itemsEl.hidden = items === null;
    }
    const meter = story?.meter ?? null;
    // Bed plates hide the guide on short screens. Keep the immediate response on the meter itself.
    const label = meter?.label === 'Stirring' ? 'Stirring · Stop. Lights off.' : meter?.label ?? null;
    if (label !== shown.meterLabel) {
      this.storyMeter.hidden = label === null;
      this.storyMeterLabel.textContent = (shown.meterLabel = label) ?? '';
      shown.meterFill = -1; // a meter coming back redraws its bar
    }
    if (meter) {
      const fill = Math.min(1, Math.max(0, meter.value));
      if (fill !== shown.meterFill) this.storyMeterFill.style.transform = `scaleX(${(shown.meterFill = fill).toFixed(3)})`;
    }

    if (s.prompt !== shown.prompt) {
      shown.prompt = s.prompt;
      this.promptEl.hidden = s.prompt === null;
      if (s.prompt !== null) {
        const { key, verb } = promptParts(s.prompt);
        this.promptKey.textContent = key ?? '';
        this.promptKey.hidden = key === null; // touch mode's prompts have no key: the Use button carries the verb
        this.promptVerb.textContent = verb;
      }
    }

    if (s.toast !== null) this.showToast(s.toast, s.toastWords === true);
  }

  private showToast(text: string, words: boolean): void {
    // Toasts raised in one frame come joined by ' · ' (GameUi's TOAST_JOIN): each is its own key.
    const shown = text.split(' · ').map((t) => tr(t)).join(' · ');
    this.toastEl.textContent = scrub(shown); // beta stage 10: a deleted name is blank squares
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.wordsUp = words;
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('show');
      this.wordsUp = false;
    }, toastMs(text, words));
  }
}
