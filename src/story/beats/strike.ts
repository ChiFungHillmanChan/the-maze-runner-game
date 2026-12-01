import { placeSpot } from '../../people/places';
import { ROSTER_START, rosterOf } from '../../people/roster';
import type { Beat, StageCall } from '../beat';
import { strikeReady, strikers } from '../lastNights';

// The Strike's stand (beta spec §11.3; beta stage 12). When enough of the ten were told "Don't move tonight." today
// (castLines: trust 70 or more), they leave what they do at dusk and stand at the fire, each in the ring's even seat
// that its scene gives them (scenes/endingsStay's ring), still, all night. At 21:00 the build is held if you stand
// with them, and three still seconds later the build fails (game/lastNights).

export function strikeBeat(): Beat {
  return {
    id: 'strike',
    step() {},
    stage(c) {
      const { tp } = c;
      if (tp.phase !== 'dusk' && tp.phase !== 'night') return [];
      const flags = c.people.story.flags, r = rosterOf(c.people);
      if (!strikeReady(flags, r, tp.day)) return [];
      return strikers(flags, r, tp.day).map((id): StageCall => ({
        id, role: { kind: 'hold', spot: placeSpot('campfire', ROSTER_START.indexOf(id) * 2), motion: 'idle' },
      }));
    },
  };
}
