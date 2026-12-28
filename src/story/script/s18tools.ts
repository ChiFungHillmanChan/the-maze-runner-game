// The delete tool's and its box's strings from S18 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md),
// by id, exactly as the script has them: `gun.label` and `box.board` are the script's own, the rest were added by
// tools (beta stage 10). Pure data.

export const TOOL_UI = Object.freeze({
  /** S18 gun.label: the grip's label, on the tool's HUD. */
  label: 'delete_tool (placeholder model)',
  /** S18 box.key: the box's Use. */
  key: { prompt: 'Key a password into the box', verb: 'Key' },
  /** S18 box.pad: the keypad's head and hint. */
  padTitle: 'The box',
  padHint: 'Four letters. Type them, or tap them.',
  /** S18 box.wrong: the dev's line on a wrong code (the build's caught line). */
  wrong: 'Away from the box. Now.',
  /** S18 box.locked: a Use on the box after a wrong code, till tomorrow. */
  locked: 'Locked. Try again tomorrow.',
  /** S18 tool.shots: `{n}` is the shots left. */
  shots: 'shots {n}',
  /** S18 tool.raise / tool.lower: the HUD's hint on a keyboard, the touch button's word. */
  raise: { hint: 'X · raise', touch: 'Raise' },
  lower: { hint: 'X · lower', touch: 'Lower' },
  /** S18 tool.fire: the hint while raised on a keyboard, the touch button's word. */
  fire: { hint: 'Click to delete', touch: 'Delete' },
  /** S18 tool.miss: a shot at a thing: it is names that the tool deletes. */
  miss: 'Nothing here has a name to delete.',
  /** A name deleted, said at once: `{name}` is boxes by then (ui/scrub). */
  gone: '{name} is deleted.',
  /** S18 tool.keys: the Settings key table's two rows. */
  keys: { raise: 'Raise or lower the delete tool', fire: 'Delete what the ring is on' },
  /** S18 deleted.name: one of these for each letter of a deleted name. */
  blank: '□',
} as const);

/**
 * S5.2 late.board: A Week Late's seven slips on the duty board's Patch notes tab, `Patch 0.7.1` … `Patch 0.7.7`, the
 * last with the line the script gives it (two spaces after REMOVED, as every patch line has). The six before it are
 * headers only: the script gives them no lines.
 */
export const LATE_SLIPS: readonly { header: string; lines: { text: string; mine: boolean }[] }[] = Object.freeze(
  [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    header: `Patch 0.7.${n}`,
    lines: n === 7 ? [{ text: 'REMOVED  Test bot (unresponsive 7 days).', mine: false }] : [],
  })),
);
