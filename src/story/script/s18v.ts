// The beta script's S18 rows of stage 03 (the HUD clock, the dev's caption and the journal's Log tab), from
// docs/superpowers/specs/2026-12-01-beta-build-script.md. Kept apart from s18.ts (the endings' rows and the board's), so
// lanes that add S18 rows never edit the same lines. The script is the source: every string here is copied from it
// exactly; the rows marked `(added by voice)` there were added by this lane. Pure data.

export const S18V = {
  'hud.next': 'next build {time} · {mm:ss}',
  'hud.building': 'building…',
  'hud.release': 'release',
  'hud.clock': 'DAY {day} · {time}',
  'dev.prefix': 'dev ▸',
  'log.tab': 'Log',
  'log.day': 'Day {n}',
  'log.empty': 'Nothing in the log yet.',
  'settings.instant': 'Instant text',
} as const;

export type S18VId = keyof typeof S18V;
