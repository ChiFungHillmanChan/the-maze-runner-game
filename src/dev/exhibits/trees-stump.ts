import { TREES } from '../../core/baseLayout';
import { FELL_ORDER } from '../../people/duties';
import { forestView } from './trees';

// A stump near: the third tree of FELL_ORDER (in the afternoon sun, another stump behind it), seen from 1.6 m off toward
// the yard's middle, 1.3 m up, looking at its cut face. See trees.ts.
const t = TREES[FELL_ORDER[2]], d = Math.hypot(t.x, t.z);
export default forestView('trees-stump', [t.x - (t.x / d) * 1.6, 1.3, t.z - (t.z / d) * 1.6], [t.x, 0.3, t.z]);
