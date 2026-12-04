import { CONFIG } from '../config';
import type { StationId } from '../people/duties';
import type { StepAt, TaskId, TaskRun } from '../people/tasks';

// The running duty task's panel (spec §6.5): what the task is, which step, what it asks now, how far along it is, and
// for a rhythm step the beat to press on. game/duties fills it every drawn frame; it shows only while a task runs.

const D = CONFIG.DUTIES;

/** What the panel shows for a task (taskPanel). */
export interface TaskPanelState {
  title: string;
  /** `Step 2 of 3`, or null for a task of one step. */
  step: string | null;
  /** What the step asks now: its own prompt, or where to carry what is carried. */
  prompt: string;
  /** Counts done of the step's, as `3 / 8`. */
  count: string;
  /** 0..1 through the step, a hold's progress toward its next count included. */
  fill: number;
  /** A rhythm step's pulse, 1 on a beat and 0 half way between; null for any other step. */
  beat: number | null;
  /** A press now would land on the beat (within DUTIES.beatWindow of one). */
  inBeat: boolean;
  /** The last count landed (`hit`) or a rhythm press missed, for a moment. */
  flash: 'hit' | 'miss' | null;
}

const TITLE: Readonly<Record<TaskId, string>> = {
  'farm.till': 'Tilling a field', 'farm.plant': 'Planting a field', 'farm.water': 'Watering a field', 'farm.harvest': 'Harvesting a field',
  'wood.fell': 'Felling a tree', 'wood.resin': 'Tapping resin', 'cook.meal': 'Cooking a meal', 'heal.herbs': 'Gathering herbs',
  'heal.bandage': 'Bandaging the hurt', 'build.repair': 'Making a repair', 'herd.feed': 'Feeding the goats', 'herd.mend': 'Mending the pen fence',
};

/** Where a step is done, as the panel (and the guide's card, game/guide) names it. */
export const PLACE: Readonly<Record<StationId, string>> = {
  bed1: 'the field', bed2: 'the field', bed3: 'the field', bed4: 'the field', board: 'the duty board', trough: 'the trough',
  store: 'the store', hearth: 'the hearth', serve: 'the serving table', woodpile: 'the woodpile', fellTree: 'the tree',
  resin: 'the tree', herbBed: 'the herb bed', healerDoor: "the healer's worktable", workbench: 'the workbench', repair: 'the repair',
  penFeed: 'the feed trough', penFence: 'the pen fence', pantry: 'the pantry', chopTable: 'the chopping table',
};

/**
 * The panel for `run`, `sinceStart` seconds after it began (the beat grid starts there, as TaskRun's does), with
 * `flash` for a count that just landed or a press that missed. `names` names a station the day decides, such as the
 * repair (`the pen gate`), over PLACE's word for it.
 */
export function taskPanel(
  run: TaskRun, sinceStart: number, flash: TaskPanelState['flash'] = null, names: Partial<Record<StationId, string>> = {},
): TaskPanelState {
  const placeName = (at: StepAt): string => (at === 'bed' ? 'the field' : names[at] ?? PLACE[at]);
  const steps = run.def.steps, s = steps[run.stepIndex], target = run.target;
  const carrying = s.gesture === 'carry' && run.carrying;
  const held = s.gesture === 'hold' ? Math.min(1, run.holding / D.hold) : 0;
  let beat: number | null = null, inBeat = false;
  if (s.gesture === 'rhythm') {
    const phase = ((sinceStart % D.beat) + D.beat) % D.beat;
    const off = Math.min(phase, D.beat - phase);
    beat = Math.round((1 - off / (D.beat / 2)) ** 2 * 1000) / 1000;
    inBeat = off <= D.beatWindow + 1e-6;
  }
  return {
    title: TITLE[run.def.id],
    step: steps.length > 1 ? `Step ${run.stepIndex + 1} of ${steps.length}` : null,
    prompt: carrying ? `Carry it to ${placeName(s.at)}` : s.prompt,
    count: `${run.progress} / ${target}`,
    fill: target > 0 ? (run.progress + held) / target : 1,
    beat,
    inBeat,
    flash,
  };
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/**
 * The task panel on the HUD, last in the top-left stack (under the day, the objective and the duty line): the task and
 * its step, the prompt, a bar with the count beside it, and for a rhythm step a dot that pulses on the beat and lights
 * while a press would count. It mounts in the HUD's `.hud-stack-tl` when the HUD is built first (GameUi builds it
 * first), else straight into `uiRoot`. show() touches the DOM only for what changed, so it is cheap every frame.
 * While the HUD's Today card shows the task (absorb), the panel stays hidden and only keeps what it was last shown
 * (`state`), which feeds the card.
 */
export class TaskHud {
  private readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly step: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly count: HTMLElement;
  private readonly beat: HTMLElement;
  /** What is on screen, as text, so unchanged values skip the DOM. */
  private readonly shown = { title: '', step: '', prompt: '', count: '', fill: '', beat: '', flash: '' };
  /** The panel's state as last shown, null while no task runs. */
  private last: TaskPanelState | null = null;
  /** The Today card shows the task: the panel stays hidden. */
  private absorbed = false;

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.root = div(doc, 'task-hud hud-chip');
    this.root.hidden = true;
    const head = this.root.appendChild(div(doc, 'task-hud-head'));
    this.title = head.appendChild(div(doc, 'task-hud-title'));
    this.step = head.appendChild(div(doc, 'task-hud-step'));
    this.prompt = this.root.appendChild(div(doc, 'task-hud-prompt'));
    const row = this.root.appendChild(div(doc, 'task-hud-row'));
    const bar = row.appendChild(div(doc, 'task-hud-bar'));
    this.fill = bar.appendChild(div(doc, 'task-hud-fill'));
    this.count = row.appendChild(div(doc, 'task-hud-count'));
    this.beat = row.appendChild(div(doc, 'task-hud-beat'));
    this.beat.hidden = true; // as shown.beat '' says: no beat until a rhythm step
    (uiRoot.querySelector<HTMLElement>(':scope > .hud-stack-tl') ?? uiRoot).append(this.root);
  }

  /** What the panel was last shown: the running task's state, or null for none. */
  get state(): TaskPanelState | null {
    return this.last;
  }

  /** The Today card shows the task (on): the panel hides, and comes back with its next show() once the card lets go. */
  absorb(on: boolean): void {
    if (on === this.absorbed) return;
    this.absorbed = on;
    this.show(this.last);
  }

  /** The panel for a running task, or null to hide it. */
  show(s: TaskPanelState | null): void {
    this.last = s;
    const hidden = s === null || this.absorbed;
    if (hidden !== this.root.hidden) this.root.hidden = hidden;
    if (!s || this.absorbed) return;
    const shown = this.shown;
    if (s.title !== shown.title) this.title.textContent = shown.title = s.title;
    const step = s.step ?? '';
    if (step !== shown.step) this.step.textContent = shown.step = step;
    if (s.prompt !== shown.prompt) this.prompt.textContent = shown.prompt = s.prompt;
    if (s.count !== shown.count) this.count.textContent = shown.count = s.count;
    const fill = Math.min(1, Math.max(0, s.fill)).toFixed(3);
    if (fill !== shown.fill) this.fill.style.transform = `scaleX(${(shown.fill = fill)})`;
    const beat = s.beat === null ? '' : `${s.beat.toFixed(2)}|${s.inBeat}`;
    if (beat !== shown.beat) {
      shown.beat = beat;
      this.beat.hidden = s.beat === null;
      if (s.beat !== null) {
        this.beat.style.opacity = (0.3 + 0.7 * s.beat).toFixed(2);
        this.beat.style.transform = `scale(${(0.6 + 0.5 * s.beat).toFixed(2)})`;
        this.beat.classList.toggle('on', s.inBeat);
      }
    }
    const flash = s.flash ?? '';
    if (flash !== shown.flash) {
      shown.flash = flash;
      this.root.classList.toggle('hit', s.flash === 'hit');
      this.root.classList.toggle('miss', s.flash === 'miss');
    }
  }
}
