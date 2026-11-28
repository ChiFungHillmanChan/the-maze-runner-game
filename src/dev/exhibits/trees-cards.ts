import { edgeTree, forestView } from './trees';

// A broadleaf's leaf cards near: the standing broadleaf nearest the yard, seen from the yard's side 5.5 m off its trunk
// and 4.5 m up, looking at its crown 6 m up. See trees.ts.
const t = edgeTree('broadleaf');
export default forestView('trees-cards', [t.x + t.out[0] * 5.5, 4.5, t.z + t.out[1] * 5.5], [t.x, 6, t.z]);
