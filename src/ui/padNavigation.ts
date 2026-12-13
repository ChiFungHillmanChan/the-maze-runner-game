import { pad, type MenuAction } from '../game/gamepad';

const panels = ':is(.menu,.dialogue,.exit-panel,.journal,.mission-board,.grey-arcade):not([hidden],[inert])';
const choices = 'button:enabled,input[type=range]:enabled,input[type=checkbox]:enabled,select:enabled';

function key(doc: Document, code: string): void {
  for (const type of ['keydown', 'keyup']) doc.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
}

/** Button order follows greyArcade.controls. Timed games take the direction at once. */
export function arcadePad(game: string, action: MenuAction, selected: number, done: boolean):
  'leave' | 'replay' | { click: number } | { focus: number } | null {
  if (action === 'back' || action === 'start') return 'leave';
  if (done) return action === 'ok' ? 'replay' : null;
  if (game === 'jump') return action === 'ok' ? { click: 0 } : null;
  if (game === 'pal' || game === 'signal') {
    if (action === 'ok') return selected < 0 ? { focus: 0 } : { click: selected };
    if (action === 'left' || action === 'up') return { focus: selected <= 0 ? 2 : selected - 1 };
    if (action === 'right' || action === 'down') return { focus: (selected + 1) % 3 };
    return null;
  }
  const directions = game === 'rally' ? ['left', 'right'] : ['left', 'up', 'down', 'right'];
  const index = directions.indexOf(action);
  return index < 0 ? null : { click: index };
}

/** Only the front panel receives presses. Leave native keyboard and pointer handling in place. */
export function navigate(root: HTMLElement, action?: MenuAction): boolean {
  const doc = root.ownerDocument;
  const layers = root.querySelectorAll<HTMLElement>(panels);
  if (!layers.length) return false;
  if (!action) return true;
  const panel = [...layers].filter(el => !el.closest('[hidden],[inert]'))
    .sort((a, b) => (parseInt(getComputedStyle(a).zIndex) || 0) - (parseInt(getComputedStyle(b).zIndex) || 0)).at(-1);
  if (!panel) return false;
  if (panel.matches('.grey-arcade')) {
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('.grey-action')];
    const retry = panel.querySelector<HTMLButtonElement>('.grey-replay');
    const move = arcadePad(panel.dataset.game ?? '', action, buttons.findIndex(b => doc.activeElement === b), retry?.hidden === false);
    if (move === 'leave') panel.querySelector<HTMLButtonElement>('.grey-leave')?.click();
    else if (move === 'replay') retry?.click();
    else if (move && 'click' in move) buttons[move.click]?.click();
    else if (move) buttons[move.focus]?.focus();
    return true;
  }
  const items = [...panel.querySelectorAll<HTMLElement>(choices)].filter(el => el.getClientRects().length && !el.closest('[inert]'));
  const i = items.findIndex(el => doc.activeElement === el);
  const target = items[i];
  if (panel.matches('.journal')) {
    if (action === 'view' || action === 'back') {
      key(doc, panel.matches('.drawing') ? 'KeyM' : 'KeyJ');
      return true;
    }
    if (action === 'next') { key(doc, 'KeyQ'); return true; }
  }
  if (action === 'back' || action === 'start') {
    const close = items.find(el => el.matches('.menu-confirm button:last-child,.title-back,.mission-board-close,.menu-settings .menu-box > button.menu-primary'));
    if (close) close.click();
    else if (panel.matches('.menu-pause')) items[0]?.click();
    else if (action === 'back') key(doc, 'Escape');
    return true;
  }
  if (action === 'use' && panel.matches('.mission-board,.exit-panel')) {
    key(doc, 'KeyE');
    return true;
  }
  if (action === 'ok') {
    if (target) target.click();
    else items[0]?.focus();
    return true;
  }
  if (!items.length || action === 'next' || action === 'view' || action === 'use') return true;
  const dir = action === 'left' || action === 'up' ? -1 : 1;
  if (action === 'left' || action === 'right') {
    if (panel.matches('.menu-endings') || panel.querySelector('.endings-book')?.getClientRects().length) return true;
    if (target instanceof HTMLInputElement && target.type === 'range') {
      target.stepUp(dir);
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (target instanceof HTMLSelectElement) {
      target.selectedIndex = Math.max(0, Math.min(target.options.length - 1, target.selectedIndex + dir));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
  }
  const next = items[i < 0 ? (dir > 0 ? 0 : items.length - 1) : (i + dir + items.length) % items.length];
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

/** A blocked Gamepad API in an embedded browser is fine. No polling loop without a connected pad. */
export function installGamepad(root: HTMLElement): void {
  if (!navigator.getGamepads) return;
  let index = -1, raf = 0;
  function stop(): void {
    pad.disconnect();
    root.classList.remove('pad-active');
    cancelAnimationFrame(raf);
    index = -1;
    raf = 0;
  }
  function poll(time: number): void {
    raf = 0;
    if (document.hidden || !document.hasFocus()) return stop();
    let pads: (Gamepad | null)[];
    try { pads = navigator.getGamepads(); } catch { return stop(); }
    const p = index < 0 ? pads.find(g => g?.mapping === 'standard' && g.connected) : pads[index];
    if (!p?.connected) return stop();
    index = p.index;
    pad.read(p, time, action => {
      if (!root.classList.contains('pad-active')) root.classList.add('pad-active');
      if (!action && pad.engaged) return false;
      return navigate(root, action);
    });
    raf = requestAnimationFrame(poll);
  }
  const start = () => { if (!raf) raf = requestAnimationFrame(poll); };
  window.addEventListener('gamepadconnected', start);
  window.addEventListener('gamepaddisconnected', e => { if (e.gamepad.index === index) { stop(); start(); } });
  window.addEventListener('blur', stop);
  window.addEventListener('focus', start);
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  document.addEventListener('pointerdown', () => {
    pad.active = false;
    root.classList.remove('pad-active');
    pad.release();
  }, true);
  start();
}
