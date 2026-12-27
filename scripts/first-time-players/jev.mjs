// Decisions by Jev, TypeSafe's System One model: every choice, and how the player feels, comes from its API. The key is
// read from TYPESAFE_API_KEY and is never printed. TYPESAFE_API_URL points the calls elsewhere, to try a run on a stand-in.
export const MODEL = 'jev-1.16.0';
const API = process.env.TYPESAFE_API_URL ?? 'https://api.typesafe.ai/v1/systemone';
const AT_ONCE = 40, TRIES = 8;
export const usage = { calls: 0, tokens: 0, retries: 0 };

/** The API will not go on at all (no credits, no key): the run ends, and can be started again later. */
export class Stopped extends Error { constructor(reason, message) { super(message); this.reason = reason; } }
let stopped = null;

let active = 0;
const queue = [];
const enter = () => (active < AT_ONCE ? (active++, null) : new Promise((ok) => queue.push(ok)));
const leave = () => { const next = queue.shift(); if (next) next(); else active--; };

async function ask(state, questions) {
  await enter();
  try {
    for (let k = 0; ; k++) {
      if (stopped) throw stopped;
      const r = await fetch(API, {
        method: 'POST', headers: { Authorization: `Bearer ${process.env.TYPESAFE_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, state, questions }), signal: AbortSignal.timeout(30000),
      }).catch(() => null);
      if (r?.ok) {
        const body = await r.json();
        usage.calls++;
        usage.tokens += body.usage?.input_tokens ?? 0;
        return body.answers;
      }
      if (r?.status === 402) throw stopped = new Stopped('credits', 'TypeSafe credits ran out (402).');
      if (r?.status === 401 || r?.status === 403) throw stopped = new Stopped('key', `TypeSafe refused the key in TYPESAFE_API_KEY (${r.status}).`);
      if (r && r.status < 500 && r.status !== 429 && r.status !== 408) throw new Error(`TypeSafe answered ${r.status}: ${(await r.text()).replaceAll(process.env.TYPESAFE_API_KEY, '(key)').slice(0, 300)}`);
      if (k + 1 >= TRIES) throw new Error(`TypeSafe did not answer in ${TRIES} tries`);
      usage.retries++;
      const wait = +(r?.headers.get('retry-after') ?? 0);
      await new Promise((ok) => setTimeout(ok, wait ? wait * 1000 : 400 * 2 ** k * (0.7 + Math.random() * 0.6)));
    }
  } finally { leave(); }
}

export const jev = { name: 'jev', judges: true, ask };
