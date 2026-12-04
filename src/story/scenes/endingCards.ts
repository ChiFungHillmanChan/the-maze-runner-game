import { BOOK_IDS, type BookId } from '../ids';
import { readFor, type At, type Scene, type SubLine } from '../scene';
import { S5 } from '../script/s5';

// The endings' placeholder scenes (beta stage 01): every ending fires end to end before its own scene is built. Each is
// a short letterboxed shot from where you stand, the dev's lines the script gives it with no direction (S5; a line
// marked for later, "next dusk" or "not clean", is left for the stage that builds the ending), its card line, and a fade
// to black, under which the ending goes on. The stage that builds an ending's own scene replaces its entry here under the
// same id (`end.<id>`). They import from `../scene` only, never from `./index`.

const player = (over: Omit<At, 'ref'> = {}): At => ({ ref: 'player', ...over });

/** Seconds of quiet before the first line, between lines, and the card's own time and the fade after it. */
const LEAD = 0.8;
const GAP = 0.3;
const CARD_FOR = 3;
const FADE = 1;

/** An ending's lines said in its scene: those with no direction, one after another from LEAD, the dev's (no speaker). */
function said(id: BookId): SubLine[] {
  let t = LEAD;
  return S5[id].lines.filter((l) => l.note === undefined).map((l) => {
    const text = l.text.replace(/\{p2?\}/g, ' ').replace(/\s+/g, ' ').trim();
    const line: SubLine = { t, who: null, text };
    t += readFor(text) + GAP;
    return line;
  });
}

/** Ending `id`'s placeholder scene: the eye's slow push, its lines, the card, the fade to black. */
function cardScene(id: BookId): Scene {
  const lines = said(id);
  const last = lines.at(-1);
  const cardAt = last ? last.t + readFor(last.text) + GAP : LEAD;
  const length = cardAt + CARD_FOR + FADE;
  return {
    id: `end.${id}`,
    length,
    letterbox: true,
    cast: [],
    camera: [
      { t: 0, eye: player(), look: player({ fwd: 6 }), fov: 70 },
      { t: length, eye: player({ up: 0.4 }), look: player({ fwd: 6, up: 1.5 }), fov: 62 },
    ],
    marks: [],
    lines,
    cues: [
      { t: cardAt, kind: 'card', text: S5[id].card, for: CARD_FOR },
      { t: cardAt + CARD_FOR, kind: 'fade', to: 1, over: FADE },
    ],
  };
}

/** Every ending's placeholder scene, the twenty and the egg, in BOOK_IDS' order. */
export const ENDING_CARD_SCENES: readonly Scene[] = BOOK_IDS.map(cardScene);
