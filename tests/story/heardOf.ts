import { heardFromLog } from '../../src/story/devLines';
import type { DevSave } from '../../src/story/devlog';
import { Heard, type HeardView } from '../../src/story/heard';

/** What was heard in a rig that writes its `said` entries by hand: what its log says, read as it stands. */
export const heardOf = (dev: DevSave): HeardView => ({ has: (t) => new Heard(heardFromLog(dev)).has(t) });
