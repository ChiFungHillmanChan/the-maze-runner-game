import type { PlayerBody, SaveData, Settings, ViewSetting } from '../core/save';
import { Layer, button, el } from './menus';

// The start pick (third-person spec): who comes up in the cage, and the view the run is seen from. It stands after the
// graphics card's Play, and ahead of every new run and every Continue on a save with no body yet. No Back, no Esc: a run
// always follows. The flow around it is pure and tested in Node; the layer needs a Document.

/** What the pick shows: a body not yet chosen is null (Start waits for one); the view is the one Settings holds. */
export interface PickChoice {
  body: PlayerBody | null;
  view: ViewSetting;
}
/** What Start hands on. */
export interface StartChoice {
  body: PlayerBody;
  view: ViewSetting;
}

export const PICK_COPY = {
  title: 'Who comes up in the cage?',
  man: 'Man',
  woman: 'Woman',
  third: 'Third person',
  first: 'First person',
  note: 'You can switch the view any time in Settings → Game.',
  start: 'Start',
} as const;

/** One group of buttons of which exactly one at a time is pressed (aria-pressed, as Settings' segments are). */
interface Group<T extends string> {
  row: HTMLElement;
  /** The first button, which takes the focus. */
  first: HTMLButtonElement;
  /** Presses `value`, or none for null. */
  set(value: T | null): void;
}

function group<T extends string>(doc: Document, options: readonly [T, string][], onPick: (v: T) => void): Group<T> {
  const row = el(doc, 'div', 'menu-row start-pick-group');
  row.setAttribute('role', 'group');
  const buttons = options.map(([value, text]) => ({ value, b: button(doc, text, () => onPick(value), 'menu-button start-pick-option') }));
  row.append(...buttons.map((o) => o.b));
  return { row, first: buttons[0].b, set: (value) => buttons.forEach((o) => o.b.setAttribute('aria-pressed', String(o.value === value))) };
}

/**
 * The card: Man or Woman, Third or First person, a line saying the view can change in Settings, and Start. It is a
 * Layer like the Graphics card, over the title. Start hands the pair on inside its own click, so what starts the run
 * has that click's user activation (full screen, the pointer lock).
 */
export class StartPick extends Layer {
  private body: PlayerBody | null = null;
  private view: ViewSetting = 'third';
  private done: (c: StartChoice) => void = () => {};
  private readonly bodies: Group<PlayerBody>;
  private readonly views: Group<ViewSetting>;
  private readonly startButton: HTMLButtonElement;
  private readonly uiRoot: HTMLElement;
  /** What was up under the card as it came up (the title, or the end screen), made inert until it goes (M1). */
  private under: HTMLElement[] = [];

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-card start-pick');
    this.uiRoot = uiRoot;
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box');
    this.bodies = group<PlayerBody>(doc, [['man', PICK_COPY.man], ['woman', PICK_COPY.woman]], (b) => {
      this.body = b;
      this.draw();
    });
    this.views = group<ViewSetting>(doc, [['third', PICK_COPY.third], ['first', PICK_COPY.first]], (v) => {
      this.view = v;
      this.draw();
    });
    this.startButton = button(doc, PICK_COPY.start, () => this.start(), 'menu-button menu-primary');
    box.append(
      el(doc, 'h2', 'menu-heading', PICK_COPY.title),
      this.bodies.row,
      this.views.row,
      el(doc, 'p', 'start-pick-note', PICK_COPY.note),
      this.startButton,
    );
    this.root.append(box);
  }

  /**
   * Up with `choice` as given; Start calls `done` with the pair and closes the card. Focus: Start when a body is given,
   * else the first body. What is up under it takes no focus meanwhile, and no click: Tab stays on the card (M1).
   */
  show(choice: PickChoice, done: (c: StartChoice) => void): void {
    this.body = choice.body;
    this.view = choice.view;
    this.done = done;
    this.draw();
    this.reveal();
    for (const e of Array.from(this.uiRoot.children) as HTMLElement[]) {
      if (e === this.root || e.hidden || e.inert) continue; // hidden: nothing to reach; inert: another's to give back
      e.inert = true;
      this.under.push(e);
    }
    (this.body ? this.startButton : this.bodies.first).focus();
  }

  /** Down, and what was under it can be reached again: Start, or a run or the title taking over (main.ts). */
  override hide(): void {
    super.hide();
    for (const e of this.under) e.inert = false;
    this.under = [];
  }

  private draw(): void {
    this.bodies.set(this.body);
    this.views.set(this.view);
    this.startButton.disabled = this.body === null;
  }

  private start(): void {
    if (!this.isOpen || this.body === null) return; // a second click, or one past the disabled flag
    const choice = { body: this.body, view: this.view };
    this.hide();
    this.done(choice);
  }
}

/** What the flow needs from the game around it. */
export interface PickDeps {
  pick: Pick<StartPick, 'show'>;
  /** The live Settings: Start writes the picked view into it. */
  settings: Settings;
  /** Stores the Settings (saveSettings). */
  keepSettings(): void;
  /** Stops the graphics test's measuring (flow.stopMeasuring). */
  stopMeasuring(): void;
}

/** The pick's Start: the picked view into Settings (so the pick and Settings → Game never disagree), stored. */
function keepView(d: PickDeps, c: StartChoice): void {
  d.settings.view = c.view;
  d.keepSettings();
}

/**
 * A new game: the click that opened the pick (the card's Play, New Game) stops the test's measuring, the pick asks, and
 * Start goes on with the body. `go` runs inside Start's click.
 */
export function pickForNew(d: PickDeps, go: (body: PlayerBody) => void): void {
  d.stopMeasuring();
  d.pick.show({ body: null, view: d.settings.view }, (c) => {
    keepView(d, c);
    go(c.body);
  });
}

/**
 * Continue: a save with a body goes at once (enterRun stops the measuring, as it does today); one without asks once,
 * `keep`s the body on the slot, and goes with the kept save.
 */
export function pickForSave(d: PickDeps, save: SaveData, keep: (body: PlayerBody) => SaveData, go: (save: SaveData) => void): void {
  if (save.body) return go(save);
  d.stopMeasuring();
  d.pick.show({ body: null, view: d.settings.view }, (c) => {
    keepView(d, c);
    go(keep(c.body));
  });
}
