import { tr } from '../core/i18n';
import type { SpeechPort } from '../game/devVoice';
import type { GreyPlay } from '../game/grey';
import { drawGreyGame } from '../render/grey/greyGames';
import { greyWorld, type GreyGameId } from '../story/grey';
import { arcadeAction, arcadeTick, finished, makeGame, NEEDS, type GreyGame } from '../story/greyGames';
import { GREY_TEXT } from '../story/script/s5grey';
import { button, el } from './menus';
import './greyArcade.css';

const RADIO_HINT = 'Turn the three wires to connect the radio.';
const RADIO_MEMORY = 'I recorded this at three in the morning.';
const INSTRUCTION: Record<GreyGameId, string> = {
  jump: 'Jump when the needle is in the yellow strip.',
  rally: 'Change lanes to dodge the cones for one lap.',
  pal: 'Give your old friend what they ask for.',
  signal: RADIO_HINT,
  untitled: 'Collect the three pieces of yourself.',
};

const MEMORY: Record<GreyGameId, string> = {
  jump: 'Mum drew that bun on my lunch bag.',
  rally: 'I traced my bus route home. I left out the last stop.',
  pal: 'I set a reminder to feed you. It still goes off.',
  signal: RADIO_MEMORY,
  untitled: 'That blank face was my first self-portrait.',
};
// The same recording the developer sends in reply to a note. Captioned even with speech off.
const MESSAGE = 'Thank you. For staying.';
const CARE = ['Feed', 'Play ball', 'Pet'];
const ARROWS = ['←', '↑', '↓', '→'];

function controls(id: GreyGameId): string[] {
  switch (id) {
    case 'jump': return [[tr('Space'), tr('Jump')].join(' · ')];
    case 'rally': return ['←', '→'];
    case 'pal': return CARE.map((name, i) => [i + 1, tr(name)].join(' · '));
    case 'signal': return ['1 ↻', '2 ↻', '3 ↻'];
    case 'untitled': return ARROWS;
  }
}

/** Each on-screen button has a keyboard equivalent. Arrow keys and WASD use the same index as a tap. */
export function greyKey(id: GreyGameId, code: string): number {
  if (id === 'jump') return code === 'Space' ? 0 : -1;
  if (id === 'signal' || id === 'pal') return ['Digit1', 'Digit2', 'Digit3'].indexOf(code);
  const arrow = ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'].indexOf(code);
  const i = arrow >= 0 ? arrow : ['KeyA', 'KeyW', 'KeyS', 'KeyD'].indexOf(code);
  return id === 'untitled' || i === 0 ? i : i === 3 ? 1 : -1;
}

interface ArcadeSound {
  pickup(): void;
  buzz(): void;
}

/** Mounted only for an optional play. The run's own draw clock drives it, with no extra loop or timers. */
export function openGreyGame(
  root: HTMLElement, id: GreyGameId, owned: boolean, win: () => void, leave: () => void,
  sound: ArcadeSound, speech?: SpeechPort | null,
): GreyPlay {
  const doc = root.ownerDocument, from = doc.activeElement;
  const layer = el(doc, 'div', 'grey-arcade'), panel = el(doc, 'div', 'grey-console');
  layer.dataset.game = id;
  const name = tr(GREY_TEXT[id].name);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', name);
  panel.tabIndex = -1;
  const head = el(doc, 'header', 'grey-heading');
  const title = el(doc, 'h2', 'grey-title', name);
  const year = el(doc, 'span', 'grey-year', String(greyWorld(id).year));
  const back = button(doc, tr('Leave'), leave, 'grey-leave');
  head.append(year, title, back);
  const canvas = el(doc, 'canvas', 'grey-screen');
  canvas.width = 240;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;
  const hint = el(doc, 'div', 'grey-hint');
  hint.setAttribute('aria-live', 'polite');
  const keys = el(doc, 'div', 'grey-controls');
  const note = el(doc, 'div', 'grey-memory');
  note.setAttribute('role', 'status');
  const recording = id === 'signal' ? speech?.prepare(MESSAGE, {}) : null;
  let game: GreyGame = makeGame(id);
  let pending = false, playing = false, error = 0;
  const retry = button(doc, tr('Replay'), () => {
    game = makeGame(id);
    pending = false;
    if (playing) speech?.stop();
    playing = false;
    error = 0;
    update();
    panel.focus();
  }, 'grey-replay');
  function update(): void {
    const done = finished(game);
    keys.hidden = done;
    retry.hidden = !done;
    hint.hidden = done;
    hint.textContent = game.id === 'pal' && !done
      ? [tr(INSTRUCTION.pal), tr(CARE[NEEDS[game.hearts]])].join(' · ') : tr(INSTRUCTION[id]);
    note.hidden = !owned;
    if (owned) note.textContent = [tr(MEMORY[id]), id === 'signal' ? '“' + tr(MESSAGE) + '”' : ''].join(' ').trim();
    drawGreyGame(ctx, game, error > 0);
  }
  function feedback(success: boolean): void {
    error = success ? 0 : .3;
    if (finished(game)) {
      owned = true;
      win();
      pending = !!recording;
      sound.pickup();
      panel.focus();
    } else if (!success) sound.buzz();
    else if (id !== 'untitled' && id !== 'rally' && id !== 'jump') sound.pickup();
    update();
  }
  function press(i: number): void {
    if (finished(game) || (game.id === 'jump' && game.air)) return;
    const pieces = game.id === 'untitled' ? game.pieces : 0;
    const valid = arcadeAction(game, i);
    if (game.id === 'untitled' && game.pieces !== pieces && !finished(game)) sound.pickup();
    feedback(valid);
  }
  const buttons = controls(id).map((label, i) => button(doc, label, () => press(i), 'grey-action'));
  keys.append(...buttons);
  panel.append(head, canvas, hint, keys, note, retry);
  layer.append(panel);
  root.append(layer);
  update();
  panel.focus();
  function keydown(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.code === 'Escape') {
      e.preventDefault();
      leave();
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      const targets = finished(game) ? [retry, back] : [...buttons, back];
      const pos = targets.findIndex(b => b === doc.activeElement);
      targets[((pos < 0 ? (e.shiftKey ? 0 : -1) : pos) + (e.shiftKey ? -1 : 1) + targets.length) % targets.length].focus();
      return;
    }
    if (e.code === 'Space' && doc.activeElement === back) return;
    const i = greyKey(id, e.code);
    if (i < 0 || finished(game)) return;
    e.preventDefault();
    if (!e.repeat) press(i);
  }
  const keyup = (e: KeyboardEvent): void => e.stopPropagation();
  doc.addEventListener('keydown', keydown, true);
  doc.addEventListener('keyup', keyup, true);
  return {
    draw(dt) {
      if (pending && recording && recording.state !== 'loading') {
        pending = false;
        playing = recording.state === 'ready' && (speech?.say(recording) ?? 0) > 0;
      }
      if (finished(game)) return;
      const event = arcadeTick(game, dt);
      if (event) {
        if (event === 'advance' && !finished(game)) sound.pickup();
        feedback(event === 'advance');
      } else if (error > 0 || game.id === 'jump' || (game.id === 'rally' && game.started)) {
        error = Math.max(0, error - dt);
        drawGreyGame(ctx, game, error > 0);
      }
    },
    dispose() {
      doc.removeEventListener('keydown', keydown, true);
      doc.removeEventListener('keyup', keyup, true);
      if (playing) speech?.stop();
      layer.remove();
      (from as HTMLElement | null)?.focus?.();
    },
  };
}
