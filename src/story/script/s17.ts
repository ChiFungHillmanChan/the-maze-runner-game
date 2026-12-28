// S17 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): the patch notes' text, by id,
// exactly as the script has it. Change a line there first. `{day}`, `{build}`, `{zone}`, `{person}`, `{husk}` and `{n}`
// are filled by story/patches. Two rows hold a second line, kept under their own id here: `patch.button.again` (every
// build after the first removal) and `patch.restored.reserve` (a full roster); `patch.empty` is the line under the
// header of a build with no changes.

export const S17 = Object.freeze({
  'patch.header': 'Patch 0.{day}.{build}',
  'patch.climb.1': 'FIXED    North wall climbable by people. Raised 2 m.',
  'patch.climb.2': 'FIXED    Spikes added to wall tops.',
  'patch.climb.3': 'FIXED    Air wall added to wall tops.',
  'patch.climb.4': 'FIXED    Chalk removed. Finished walls are now smooth.',
  'patch.climb.5': 'REMOVED  All walls.',
  'patch.texture': 'ADDED    Textures, outer ring ({zone}).',
  'patch.shortcut': 'FIXED    {zone} shortcut too easy. Sealed.',
  'patch.lines': 'ADDED    {person}: 3 more lines. ({n} interactions)',
  'patch.cut': 'REMOVED  {person}. (0 interactions, 2 days)',
  'patch.cut_late': 'REMOVED  {person}. (0 interactions by 18:00, 2 days)', // talked to since: the cut was fixed at dusk
  'patch.cut_board': 'REMOVED  {person}. (cut from the roster)',
  'patch.unnamed': 'ADDED    Unnamed character ×1',
  'patch.husk_speed': 'FIXED    Husks too slow. +10%.',
  'patch.getup': 'ADDED    TODO: Get up.',
  'patch.door': 'REMOVED  Unauthorised door.',
  'patch.vault': 'FIXED    Vault open too long.',
  'patch.doors': 'FIXED    Doors too easy to break.',
  'patch.truck': 'FIXED    Truck top speed lowered.',
  'patch.stack': 'FIXED    Max 50 items per tile.',
  'patch.chain': 'FIXED    Lift chain too easy to cut.',
  'patch.button': 'REMOVED  Lift button.',
  'patch.button.again': 'REMOVED  Lift button. (again)',
  'patch.lid': 'ADDED    Lid on the lift shaft.',
  'patch.glass': 'FIXED    Fire case glass replaced.',
  'patch.restored': 'RESTORED {husk} (from _cut/).',
  'patch.restored.reserve': 'RESTORED {husk} (reserve).',
  'patch.deleted': 'REMOVED  {husk}. (deleted)',
  'patch.known': 'KNOWN    Things changed tonight may fail at 03:00.',
  'patch.next7': 'NEXT     Night 7: empty _cut/.',
  'patch.bench': 'ADDED    Bench, north wall top.',
  'patch.pink': 'KNOWN    Outer wall, {zone}: may pass at 03:00.',
  'patch.first_old': 'REMOVED  9 characters.',
  'patch.empty': 'No changes.',
  'patch.retrain': 'FIXED    Bot ignores task prompts. Retrained.',
  // S20: the set pieces (P22–P26).
  'patch.piece.doors': 'REMOVED  Second door.',
  'patch.piece.button': 'REMOVED  Button.',
  'patch.piece.corridor': 'FIXED    Corridor looped.',
  'patch.piece.floatWall': 'REMOVED  Unfinished wall.',
  'patch.piece.desk': 'FIXED    Bot reached dev area. Desk moved.',
} as const);

export type S17Id = keyof typeof S17;
