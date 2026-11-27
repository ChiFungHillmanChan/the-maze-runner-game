import type { Preset, SettingKey } from './settings';

// The words the graphics settings use on screen: the names of settings and presets, and the notices the game gives.

export const SETTING_LABEL: Record<SettingKey, string> = {
  dynamicRes: 'Dynamic resolution',
  resScale: 'Resolution scale',
  fpsLimit: 'Frame rate limit',
  shadows: 'Shadows',
  ao: 'Soft corner shadows',
  grass: 'Grass',
  detail: 'Detail distance',
  glow: 'Glow & colour',
  textures: 'Textures',
  smoothing: 'Smoothing',
  fx: 'Fog, smoke & fireflies',
  faces: 'Faces',
  autoSmooth: 'Keep it smooth',
  showFps: 'Show frame rate',
};

export const PRESET_LABEL: Record<Preset, string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

export const stepNotice = (k: SettingKey): string => `Graphics: ${SETTING_LABEL[k]} turned down to keep the game smooth. Undo it in Settings → Graphics.`;
export const streakNotice = (p: Preset): string => `The game has often needed lowering. The ${PRESET_LABEL[p]} preset may run better.`;
/**
 * Where a lowering left the graphics, for its notice: the preset now drawn; for a Custom mix, which has no preset to
 * name, 'custom' when it came down and 'lowest' when nothing could go lower (R22i).
 */
export type LoweredTo = Preset | 'custom' | 'lowest';

export function crashNotice(to: LoweredTo): string {
  if (to === 'lowest') return "Shiftwall didn't start properly last time. Graphics are already at their lowest.";
  if (to === 'custom') return "Shiftwall didn't start properly last time, so your Custom graphics are now turned down.";
  return `Shiftwall didn't start properly last time, so graphics are now ${PRESET_LABEL[to]}.`;
}

/** After a run whose build threw: said while the player is there, so not "last time". */
export function buildFailedNotice(to: LoweredTo): string {
  if (to === 'lowest') return "The run couldn't be set up. Graphics are already at their lowest.";
  if (to === 'custom') return "The run couldn't be set up, so your Custom graphics are now turned down. Try again.";
  return `The run couldn't be set up, so graphics are now ${PRESET_LABEL[to]}. Try again.`;
}

/** After a lost graphics context: where it restarted; null when nothing was lowered and there is no preset to name. */
export function restoredNotice(to: LoweredTo | null): string {
  if (to === null) return 'Graphics restarted.';
  if (to === 'lowest') return 'Graphics restarted. They are already at their lowest.';
  if (to === 'custom') return 'Graphics restarted, with your Custom graphics turned down.';
  return `Graphics restarted at ${PRESET_LABEL[to]}.`;
}
