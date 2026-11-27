import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../core/clock';
import type { HideMeter } from '../core/hiding';
import type { StoryHud } from '../story/beat';

/** A short toast fades this long after it appears. */
export const TOAST_MS = 2500;
/** A longer one stays up this long for each character, to be read (the runner test's rules are about 200). */
export const TOAST_MS_PER_CHAR = 65;
/** No toast stays up longer than this, however long. */
export const TOAST_MAX_MS = 8000;

/** How long a toast of `text` stays up: TOAST_MS, or its reading time if that is more, up to TOAST_MAX_MS. */
export const toastMs = (text: string): number => Math.min(TOAST_MAX_MS, Math.max(TOAST_MS, text.length * TOAST_MS_PER_CHAR));

export interface HudState {
  /** Player yaw: 0 faces north, growing clockwise. */
  yaw: number;
  /** 0..1; the bar hides when full. */
  stamina: number;
  day: number;
  phase: Phase;
  /** 0..1 through the current phase. */
  phaseProgress: number;
  /** Pages held. */
  pages: number;
  prompt: string | null;
  /** A toast to start this frame, or null. */
  toast: string | null;
  /** The air timer while the player is hidden or out breathing; leave it out and the meter hides. */
  hide?: HideMeter;
  /** Crouching: `Crouching` shows under the stamina bar. */
  crouched: boolean;
  /** A fed day (a meal yesterday): the sprint lasts longer, and the stamina bar is ringed in gold. */
  fed: boolean;
  /** Today's duty under the day (`Duty: Farming with Bram`, then `Duty done`), or null for none. */
  duty: string | null;
  /** The story's lines: the objective under the duty line, its meter, and the items beside the stamina. Null for none. */
  story: StoryHud | null;
}

/** The air timer's label: the seconds of air left, or 'breathing' while out of the spot. */
export const hideMeterText = (m: HideMeter): string => (m.breathing ? 'breathing' : `air ${m.seconds}s`);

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
const PHASE_COLOR: Record<Phase, string> = { day: '#e8c860', dusk: '#d8703a', night: '#3a4a82', dawn: '#c88aa0' };

const SVG = 'http://www.w3.org/2000/svg';

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A point on the dial ring at cycle fraction f, clockwise from the top. */
function ringPoint(f: number): string {
  const a = (f - NOON) * TAU;
  return `${(DIAL / 2 + RING * Math.sin(a)).toFixed(2)} ${(DIAL / 2 - RING * Math.cos(a)).toFixed(2)}`;
}

/**
 * The in-game HUD: compass strip (top centre), day counter and sun dial with today's duty under them (top left), pages
 * held (top right), stamina bar (ringed in gold on a fed day), air timer and the crouch mark (bottom centre), the
 * interaction prompt and a toast. The story adds its objective under the duty line, a thin labelled meter above the air
 * timer, and its items beside the stamina; each shows only while the story gives it.
 * update() is cheap to call every frame; it only touches the DOM when something it shows has changed.
 */
export class Hud {
  private readonly strip: HTMLElement;
  private readonly dayText: HTMLElement;
  private readonly hand: SVGGElement;
  private readonly orb: SVGCircleElement;
  private readonly pagesText: HTMLElement;
  private readonly stamina: HTMLElement;
  private readonly staminaFill: HTMLElement;
  private readonly hideEl: HTMLElement;
  private readonly hideLabel: HTMLElement;
  private readonly hideFill: HTMLElement;
  private readonly crouchEl: HTMLElement;
  private readonly dutyEl: HTMLElement;
  private readonly objectiveEl: HTMLElement;
  private readonly storyMeter: HTMLElement;
  private readonly storyMeterLabel: HTMLElement;
  private readonly storyMeterFill: HTMLElement;
  private readonly itemsEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastTimer = 0;
  /** What is on screen now, so unchanged values skip the DOM. */
  private shown = {
    strip: '', day: -1, hand: '', moon: false, pages: -1, stamina: '', fed: false, hide: '', crouched: false, duty: null as string | null,
    prompt: null as string | null,
    objective: null as string | null, meterLabel: null as string | null, meterFill: -1, items: null as string | null,
  };

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;

    const compass = div(doc, 'hud-compass hud-chip');
    compass.style.width = `${STRIP_W}px`;
    this.strip = compass.appendChild(div(doc, 'hud-strip'));
    // Bearings from -STRIP_SPAN/2 to 360 + STRIP_SPAN/2, so any heading has a full window of marks around it.
    for (let b = -STRIP_SPAN / 2; b <= 360 + STRIP_SPAN / 2; b += 15) {
      const at = (b + STRIP_SPAN / 2) * PX_PER_DEG;
      const label = b % 45 === 0 ? LABELS[(((b / 45) % 8) + 8) % 8] : null;
      const mark = div(doc, label ? `hud-mark${label.length === 1 ? ' hud-cardinal' : ''}` : 'hud-tick', label ?? '');
      mark.style.left = `${at}px`;
      this.strip.append(mark);
    }
    compass.append(div(doc, 'hud-caret'));

    const day = div(doc, 'hud-day hud-chip');
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'hud-dial');
    svg.setAttribute('viewBox', `0 0 ${DIAL} ${DIAL}`);
    let from = 0;
    for (const p of PHASES) {
      const to = from + PHASE_LENGTH[p] / CYCLE;
      const arc = doc.createElementNS(SVG, 'path');
      arc.setAttribute('d', `M ${ringPoint(from)} A ${RING} ${RING} 0 ${to - from > 0.5 ? 1 : 0} 1 ${ringPoint(to)}`);
      arc.setAttribute('stroke', PHASE_COLOR[p]);
      arc.setAttribute('class', 'hud-dial-arc');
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
    svg.append(this.hand);
    this.dayText = div(doc, 'hud-day-text');
    day.append(svg, this.dayText);

    this.pagesText = div(doc, 'hud-pages hud-chip');

    this.stamina = div(doc, 'hud-meter hud-stamina');
    this.staminaFill = this.stamina.appendChild(div(doc, 'hud-meter-fill'));
    this.hideEl = div(doc, 'hud-meter hud-hide');
    this.hideLabel = this.hideEl.appendChild(div(doc, 'hud-meter-label', ''));
    this.hideFill = this.hideEl.appendChild(div(doc, 'hud-meter-fill'));
    this.hideEl.hidden = true;
    this.crouchEl = div(doc, 'hud-crouch hud-chip', 'Crouching');
    this.crouchEl.hidden = true;
    this.dutyEl = div(doc, 'hud-duty hud-chip');
    this.dutyEl.hidden = true;
    this.objectiveEl = div(doc, 'hud-objective hud-chip');
    this.objectiveEl.hidden = true;
    this.storyMeter = div(doc, 'hud-meter hud-story-meter');
    this.storyMeterLabel = this.storyMeter.appendChild(div(doc, 'hud-meter-label', ''));
    this.storyMeterFill = this.storyMeter.appendChild(div(doc, 'hud-meter-fill'));
    this.storyMeter.hidden = true;
    this.itemsEl = div(doc, 'hud-items hud-chip');
    this.itemsEl.hidden = true;

    this.promptEl = div(doc, 'prompt');
    this.promptEl.hidden = true;
    this.toastEl = div(doc, 'toast');

    uiRoot.append(compass, day, this.dutyEl, this.objectiveEl, this.storyMeter, this.itemsEl, this.pagesText, this.hideEl, this.stamina, this.crouchEl, this.promptEl, this.toastEl);
  }

  update(s: HudState): void {
    const shown = this.shown;

    const strip = (STRIP_W / 2 - (headingDeg(s.yaw) + STRIP_SPAN / 2) * PX_PER_DEG).toFixed(1);
    if (strip !== shown.strip) this.strip.style.transform = `translateX(${(shown.strip = strip)}px)`;

    if (s.day !== shown.day) this.dayText.textContent = dayLabel((shown.day = s.day));
    const hand = (cycleFraction(s.phase, Math.min(1, Math.max(0, s.phaseProgress))) - NOON) * 360;
    const handText = hand.toFixed(1);
    if (handText !== shown.hand) this.hand.setAttribute('transform', `rotate(${(shown.hand = handText)} ${DIAL / 2} ${DIAL / 2})`);
    const moon = s.phase === 'night';
    if (moon !== shown.moon) this.orb.classList.toggle('moon', (shown.moon = moon));

    if (s.pages !== shown.pages) this.pagesText.textContent = `Pages ${(shown.pages = s.pages)} / ${CONFIG.PAGES}`;

    const stamina = s.stamina >= 1 ? 'full' : s.stamina.toFixed(3);
    if (stamina !== shown.stamina) {
      shown.stamina = stamina;
      this.stamina.classList.toggle('full', s.stamina >= 1);
      this.stamina.classList.toggle('low', s.stamina < 0.25);
      if (s.stamina < 1) this.staminaFill.style.transform = `scaleX(${stamina})`;
    }

    if (s.fed !== shown.fed) this.stamina.classList.toggle('fed', (shown.fed = s.fed));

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

    const story = s.story;
    const objective = story?.objective ?? null;
    if (objective !== shown.objective) {
      this.objectiveEl.textContent = (shown.objective = objective) ?? '';
      this.objectiveEl.hidden = objective === null;
    }
    const items = story?.items ?? null;
    if (items !== shown.items) {
      this.itemsEl.textContent = (shown.items = items) ?? '';
      this.itemsEl.hidden = items === null;
    }
    const meter = story?.meter ?? null;
    const label = meter?.label ?? null;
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
      this.promptEl.textContent = (shown.prompt = s.prompt) ?? '';
      this.promptEl.hidden = s.prompt === null;
    }

    if (s.toast !== null) this.showToast(s.toast);
  }

  private showToast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), toastMs(text));
  }
}
