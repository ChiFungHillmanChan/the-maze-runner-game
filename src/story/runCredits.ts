import type { SaveData } from '../core/save';
import { newRoster } from '../people/roster';
import { credits, type CreditsView } from './credits';
import { newDev } from './devlog';
import { endingDef, isEndingId } from './endings';
import type { BookId } from './ids';

// The special credits of a run that ended (beta spec §14, S15; beta stage 13): after every Reinstall ending, written
// from the run's save as it stood at the end (main's onRestart reads it before the reinstall wipes it). The dev's log,
// the roster, the test's number, the name you typed, Mara's trust with page 1 read; after Co-Developer, your name on the
// "Developed by" line too. None after an ending that rolls back or goes back to day 1, nor after the egg. Pure.

/** The credits after ending `ending` of the run `save` was, or null when that ending is no Reinstall. */
export function runCredits(save: Readonly<SaveData>, ending: BookId): CreditsView | null {
  if (!isEndingId(ending) || endingDef(ending).after !== 'reinstall') return null;
  return credits({
    dev: save.dev ?? newDev(),
    roster: save.people.roster ?? newRoster(),
    test: save.story?.test ?? 0,
    name: save.story?.name ?? null,
    maraTrust: save.people.trust.mara,
    pageOneRead: save.pages[0] === true,
    coDeveloper: ending === 'coop',
  });
}
