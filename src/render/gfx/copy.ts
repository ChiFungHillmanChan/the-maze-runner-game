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
export const crashNotice = (p: Preset): string => `Shiftwall didn't start properly last time, so graphics are now ${PRESET_LABEL[p]}.`;
export const restoredNotice = (p: Preset): string => `Graphics restarted at ${PRESET_LABEL[p]}.`;
