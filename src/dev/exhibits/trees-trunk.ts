import { edgeTree, forestView } from './trees';

// A broadleaf's trunk near: the standing broadleaf nearest the yard, seen from the yard's side 3.5 m off its trunk and
// 1.6 m up, looking at its trunk 1.8 m up, where its segments meet (0.9 m and 2.1 m up, times its scale). See trees.ts.
const t = edgeTree('broadleaf');
export default forestView('trees-trunk', [t.x + t.out[0] * 3.5, 1.6, t.z + t.out[1] * 3.5], [t.x, 1.8, t.z]);
