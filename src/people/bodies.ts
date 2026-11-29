// The people's bodies: the sixteen of the Quaternius Ultimate Animated Character Pack (CC0) the game ships, packed
// into public/characters/ by scripts/pack-characters.mjs, and the colours each person's figure is tinted with.

/** The sixteen bodies, each Male and Female of the pack's eight outfits. Each is `public/characters/<id>.glb`. */
export const BODY_IDS = [
  'Casual_Male', 'Casual_Female',
  'Casual2_Male', 'Casual2_Female',
  'Casual3_Male', 'Casual3_Female',
  'Worker_Male', 'Worker_Female',
  'Doctor_Male', 'Doctor_Female',
  'Chef_Male', 'Chef_Female',
  'Suit_Male', 'Suit_Female',
  'OldClassy_Male', 'OldClassy_Female',
] as const;

export type BodyId = (typeof BODY_IDS)[number];

/** A person's colours, as sRGB hex: each part of the figure takes one of them by its role (render/characters PART_ROLE). */
export interface Palette {
  skin: number;
  hair: number;
  shirt: number;
  trousers: number;
  accent: number;
}
