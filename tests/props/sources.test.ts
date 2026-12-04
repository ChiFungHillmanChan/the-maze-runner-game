import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
// @ts-expect-error a plain .mjs build script, untyped
import { isGlb, readBalance, runJobs } from '../../scripts/props/tripoRun.mjs';

// The sources of the props: the prompts, the budget-capped generator, the ignored raw downloads, and the cleaned models.

const ROOT = join(__dirname, '..', '..');
const PROPS = join(ROOT, 'scripts', 'props');
const CLEAN = join(ROOT, 'assets', 'props', 'clean');

interface Entry { id: string; prompt: string; negative?: string; size: number; axis: 'long' | 'height'; tris: number; upright?: boolean; cell: 1 | 2 }
const entries: Entry[] = JSON.parse(readFileSync(join(PROPS, 'prompts.json'), 'utf8'));

const PART_4 = ['hoe', 'bowl', 'seedBag', 'wateringCan', 'bucket', 'sickle', 'basket', 'axe', 'knife', 'resinPot', 'ladle', 'mortar', 'hammer', 'log'];
/** Batch 2 (the spec's "Adapted to the beta world"): part 5's crops, food and goat, part 6's furniture and household things. */
const BATCH_2 = [
  'cabbage', 'beanVine', 'squash', 'basketVeg', 'grainSack', 'cookPot', 'bread', 'vegPile', 'choppingBoard', 'pan', 'goat',
  'tableLong', 'tableSmall', 'bench', 'stool', 'chair', 'cot', 'chest', 'shelfJars', 'barrel', 'hangingHerbs', 'herbRack',
  'basinStand', 'lantern', 'workbench', 'toolWall', 'sawhorse', 'grindstone', 'ropeCoil', 'scrollRack', 'writingDesk',
  'pegsClothes', 'waterJug', 'mug', 'book',
];
/** The leafy crops, instanced by the hundred in the fields: the spec's ≤ 300 for a cabbage, a little more for a vine. */
const CROPS: Readonly<Record<string, number>> = { cabbage: 300, beanVine: 600, squash: 400 };

/** An object's triangle budget: the crops' own, the goat's (one skinned body, five in the pen), furniture's, a hand tool's. */
function budget(id: string): number {
  if (id in CROPS) return CROPS[id];
  if (id === 'goat') return 6000;
  // The spec's small-thing budget, 1500; the basket's open weave is hundreds of closed strands, which the collapse
  // cannot take under 7000 (2026-12-04): one basket in one hand at a time, so it is let through at that.
  if (PART_4.includes(id)) return id === 'basket' ? 7000 : 1500;
  return 2500; // furniture: all the rooms together stay within the spec's 150k (§6.8)
}

test('every prompt names a part-4 or batch-2 object once, in that order, within its budget', () => {
  expect(entries.map((e) => e.id)).toEqual([...PART_4, ...BATCH_2]);
  // The atlas's 63 free cells (8 x 8, less the rope's): a 2 x 2 block takes four.
  expect(entries.reduce((n, e) => n + e.cell * e.cell, 0)).toBeLessThanOrEqual(63);
  const total = BATCH_2.filter((id) => !(id in CROPS) && id !== 'goat').reduce((n, id) => n + entries.find((e) => e.id === id)!.tris, 0);
  expect(total, 'all the furniture once').toBeLessThanOrEqual(60_000);
  for (const e of entries) {
    expect(e.tris, `${e.id} tris`).toBeLessThanOrEqual(budget(e.id));
    expect(e.tris, `${e.id} tris`).toBeGreaterThan(0);
    expect(e.size, `${e.id} size`).toBeGreaterThanOrEqual(0.05);
    expect(e.size, `${e.id} size`).toBeLessThanOrEqual(2.5);
    expect(['long', 'height'], `${e.id} axis`).toContain(e.axis);
    expect([1, 2], `${e.id} cell`).toContain(e.cell);
    expect(e.prompt, `${e.id} prompt`).toContain('grounded realistic');
  }
});

test('the generator reads the key from the environment and never prints it', () => {
  const gen = readFileSync(join(PROPS, 'generate.mjs'), 'utf8');
  const run = readFileSync(join(PROPS, 'tripoRun.mjs'), 'utf8');
  expect(gen).toContain('process.env.TRIPO_API_KEY');
  // No console or log call whose arguments mention the key, by any name that holds it.
  for (const line of [...gen.split('\n'), ...run.split('\n')].filter((l) => /(console\.\w+|\blog)\(/.test(l))) expect(line, line).not.toMatch(/KEY|apiKey|headers|Authorization/);
  // It refuses to run without a spending cap.
  expect(gen).toContain('--max-credits');
  expect(gen).toMatch(/Refusing to run without --max-credits/);
  // The balance is read and logged before and after each task.
  expect(run).toMatch(/balance before \$\{before\.balance\} after \$\{after\.balance\}/);
  expect(run).toMatch(/before = await balance\(\)/);
  expect(run).toMatch(/after = await balance\(\)/);
});

test('no user path is named in the scripts', () => {
  for (const f of ['generate.mjs', 'clean.mjs', 'clean.py', 'prompts.json']) {
    expect(readFileSync(join(PROPS, f), 'utf8'), f).not.toMatch(/\/Users\/|\/home\/|C:\\Users/);
  }
});

test('the raw downloads are ignored', () => {
  const lines = readFileSync(join(ROOT, '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
  expect(lines).toContain('assets/props/raw/');
});

/** The glTF JSON chunk of a GLB. */
function glbJson(file: string): { accessors: { count: number }[]; meshes: { primitives: { indices?: number }[] }[] } {
  const buf = readFileSync(file);
  expect(buf.readUInt32LE(0), 'glTF magic').toBe(0x46546c67);
  const len = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16), 'first chunk is JSON').toBe(0x4e4f534a);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

test('every cleaned file that exists is a GLB under its budget', () => {
  const files = existsSync(CLEAN) ? readdirSync(CLEAN).filter((f) => f.endsWith('.glb')) : [];
  expect(files).toContain('hoe.glb');
  expect(files).toContain('bowl.glb');
  for (const f of files) {
    const entry = entries.find((e) => `${e.id}.glb` === f);
    expect(entry, `${f} has a prompts.json entry`).toBeDefined();
    const json = glbJson(join(CLEAN, f));
    let tris = 0;
    for (const m of json.meshes) for (const p of m.primitives) tris += (json.accessors[p.indices ?? -1]?.count ?? 0) / 3;
    expect(tris, `${f} triangles`).toBeGreaterThan(0);
    expect(tris, `${f} triangles`).toBeLessThanOrEqual(entry!.tris);
    expect(statSync(join(CLEAN, f)).size, `${f} bytes`).toBeLessThan(600 * 1024);
  }
});

// The run loop against a stubbed service: the real API is never called.
describe('the run loop fails safe', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'props-run-')); dirs.push(d); return d; };

  const GLB = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(32)]);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const jobs = [{ id: 'hoe', prompt: 'p' }, { id: 'bowl', prompt: 'p' }];

  /** A stub service. `balances` is the sequence of balance replies; `taskReplies` the poll replies in turn. */
  function stub(opts: { balances: unknown[]; poll?: (n: number) => Response | Promise<Response>; download?: () => Response }) {
    const calls: string[] = [];
    let b = 0;
    let n = 0;
    const fetchFn = async (url: string, init?: { method?: string }) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/user/balance')) {
        const reply = opts.balances[Math.min(b++, opts.balances.length - 1)];
        return typeof reply === 'number' ? json({ code: 0, data: { balance: reply, frozen: 0 } }) : json(reply);
      }
      if (url.endsWith('/task') && init?.method === 'POST') return json({ code: 0, data: { task_id: `t${calls.filter((c) => c.startsWith('POST')).length}` } });
      if (/\/task\/t\d+$/.test(url)) return opts.poll ? opts.poll(n++) : json({ code: 0, data: { status: 'success', output: { pbr_model: 'https://files.test/x.glb', rendered_image: 'https://files.test/x.webp' } } });
      if (url.endsWith('.glb')) return opts.download ? opts.download() : new Response(GLB);
      return new Response(Buffer.from('img'));
    };
    return { fetchFn, calls, posts: () => calls.filter((c) => c.startsWith('POST')).length };
  }
  const base = (dir: string, fetchFn: unknown, over: object = {}) => ({
    jobs, headers: {}, cap: 100, estimate: 20, rawDir: dir, fetchFn, sleep: async () => {}, log: () => {}, pollLimit: 3, ...over,
  });
  const ledgerOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'ledger.json'), 'utf8'));

  test('a happy run records each task, spends within the cap, and writes real GLBs', async () => {
    const dir = tmp();
    const s = stub({ balances: [100, 100, 80, 80, 60, 60] });
    const r = await runJobs(base(dir, s.fetchFn));
    expect(r).toMatchObject({ spent: 40, stopped: null });
    expect(ledgerOf(dir).map((e: { id: string; cost: number }) => [e.id, e.cost])).toEqual([['hoe', 20], ['bowl', 20]]);
    expect(isGlb(readFileSync(join(dir, 'hoe.glb')))).toBe(true);
  });

  test('the cap holds when a balance read returns garbage', async () => {
    for (const garbage of [{ code: 1001, message: 'unauthorized' }, { data: { balance: 'lots' } }, { data: { balance: null } }, 'nope']) {
      const dir = tmp();
      // Garbage at the start: nothing is submitted.
      let s = stub({ balances: [garbage] });
      let r = await runJobs(base(dir, s.fetchFn));
      expect(r.stopped, JSON.stringify(garbage)).toBe('error');
      expect(s.posts()).toBe(0);
      // Garbage as the "before" read of the first task: nothing is submitted.
      s = stub({ balances: [100, garbage] });
      r = await runJobs(base(tmp(), s.fetchFn));
      expect(r.stopped).toBe('error');
      expect(s.posts()).toBe(0);
      // Garbage as the "after" read: the task's row stays, its cost is marked unknown, and no second task starts.
      const dir2 = tmp();
      s = stub({ balances: [100, 100, garbage] });
      r = await runJobs(base(dir2, s.fetchFn));
      expect(r.stopped).toBe('error');
      expect(s.posts()).toBe(1);
      expect(ledgerOf(dir2)).toMatchObject([{ id: 'hoe', task: 't1', status: 'success-unverified' }]);
    }
    expect(Number.isFinite((await readBalance(stub({ balances: [7] }).fetchFn, {})).balance)).toBe(true);
    await expect(readBalance(async () => new Response('<html>502</html>', { status: 502 }), {})).rejects.toThrow(/HTTP 502/);
    await expect(readBalance(async () => new Response('<html>ok</html>'), {})).rejects.toThrow(/not JSON/);
  });

  test('a throw mid-poll leaves a ledger row with the task id and stops the run', async () => {
    const dir = tmp();
    const s = stub({ balances: [100, 100], poll: () => { throw new TypeError('fetch failed'); } });
    const r = await runJobs(base(dir, s.fetchFn));
    expect(r.stopped).toBe('error');
    expect(r.reason).toContain('t1');
    expect(s.posts()).toBe(1); // it did not go on to pay for the bowl
    expect(ledgerOf(dir)).toMatchObject([{ id: 'hoe', task: 't1', status: 'poll-error', before: 100 }]);
  });

  test('an HTML error body mid-poll is recorded the same way', async () => {
    const dir = tmp();
    const s = stub({ balances: [100, 100], poll: () => new Response('<html>Bad gateway</html>') });
    const r = await runJobs(base(dir, s.fetchFn));
    expect(r.stopped).toBe('error');
    expect(ledgerOf(dir)[0]).toMatchObject({ task: 't1', status: 'poll-error' });
  });

  test('a poll timeout leaves a pending row and stops the run', async () => {
    const dir = tmp();
    const s = stub({ balances: [100, 100], poll: () => json({ code: 0, data: { status: 'running' } }) });
    const r = await runJobs(base(dir, s.fetchFn));
    expect(r.stopped).toBe('pending');
    expect(s.posts()).toBe(1);
    const row = ledgerOf(dir)[0];
    expect(row).toMatchObject({ id: 'hoe', task: 't1', status: 'pending' });
    expect(row.cost).toBeUndefined(); // not measured against a balance that may not be charged yet
  });

  test('a download that is not a GLB is refused, not kept, and stops the run', async () => {
    for (const download of [() => new Response('<html>expired</html>'), () => new Response('denied', { status: 403 })]) {
      const dir = tmp();
      const s = stub({ balances: [100, 100, 80], download });
      const r = await runJobs(base(dir, s.fetchFn));
      expect(r.stopped).toBe('error');
      expect(r.spent).toBe(20); // the paid-for task still counts against the cap
      expect(existsSync(join(dir, 'hoe.glb'))).toBe(false);
      expect(ledgerOf(dir)[0]).toMatchObject({ task: 't1', status: 'download-error', cost: 20 });
      expect(s.posts()).toBe(1);
    }
    expect(isGlb(Buffer.from('<html>'))).toBe(false);
    expect(isGlb(GLB_HEAD())).toBe(true);
  });

  test('a submit the service accepts (code 0) with no task id stops the run as an error, recorded, and pays for nothing more', async () => {
    for (const made of [{ code: 0, data: {} }, { code: 0 }, { code: 0, data: { task_id: '' } }]) {
      const dir = tmp();
      const s = stub({ balances: [100, 100, 80] });
      const fetchFn = async (url: string, init?: { method?: string }) =>
        url.endsWith('/task') && init?.method === 'POST' ? (await s.fetchFn(url, init), json(made)) : s.fetchFn(url, init);
      const r = await runJobs(base(dir, fetchFn));
      expect(r.stopped, JSON.stringify(made)).toBe('error');
      expect(r.reason).toMatch(/no task id/);
      expect(s.posts()).toBe(1); // it did not go on to pay for the bowl
      expect(ledgerOf(dir)).toMatchObject([{ id: 'hoe', status: 'submit-error' }]);
    }
    // A refusal (code not 0) made no task: it is recorded and the run goes on, as before.
    const dir = tmp();
    const s = stub({ balances: [100, 100, 100, 100, 80, 80] });
    let first = true;
    const fetchFn = async (url: string, init?: { method?: string }) => {
      if (url.endsWith('/task') && init?.method === 'POST' && first) {
        first = false;
        return json({ code: 2010, message: 'prompt refused' });
      }
      return s.fetchFn(url, init);
    };
    const r = await runJobs(base(dir, fetchFn));
    expect(r.stopped).toBeNull();
    expect(ledgerOf(dir).map((e: { id: string; refused?: unknown; status?: string }) => [e.id, e.refused !== undefined, e.status])).toEqual([
      ['hoe', true, undefined], ['bowl', false, 'success'],
    ]);
  });

  test('a run refuses to start while the ledger holds an unresolved row for a prop it is asked to make', async () => {
    const write = (dir: string, rows: object[]) => writeFileSync(join(dir, 'ledger.json'), JSON.stringify(rows));
    const unresolved = [
      { id: 'hoe', task: 't9', status: 'pending' }, { id: 'hoe', task: 't9', status: 'submitted' }, { id: 'hoe', task: 't9', status: 'running' },
      { id: 'hoe', task: 't9', status: 'poll-error' }, { id: 'hoe', status: 'submit-error' }, { id: 'hoe', task: 't9', status: 'download-error' },
      { id: 'hoe', task: 't9', status: 'success-unverified' }, { id: 'bowl', task: 't9' },
    ];
    for (const row of unresolved) {
      const dir = tmp();
      write(dir, [{ id: 'bowl', task: 't1', status: 'success', cost: 20 }, row]);
      const s = stub({ balances: [100] });
      const r = await runJobs(base(dir, s.fetchFn));
      expect(r.stopped, JSON.stringify(row)).toBe('error');
      expect(r.reason).toMatch(/unresolved/);
      expect(r.reason).toContain(row.id);
      expect(s.calls, JSON.stringify(row)).toEqual([]); // not even the balance is read: nothing is spent
      expect(ledgerOf(dir)).toHaveLength(2); // the ledger as it was
    }
    // Resolved rows (a final state, a refusal, or marked resolved by hand once checked), or an unresolved row for a prop
    // not asked for: the run goes ahead.
    const dir = tmp();
    write(dir, [
      { id: 'hoe', task: 't1', status: 'success', cost: 20 }, { id: 'bowl', task: 't2', status: 'failed', cost: 0 },
      { id: 'hoe', refused: { code: 2010 } }, { id: 'bowl', task: 't3', status: 'download-error', resolved: true },
      { id: 'axe', task: 't4', status: 'pending' },
    ]);
    const s = stub({ balances: [100, 100, 80, 80, 60, 60] });
    const r = await runJobs(base(dir, s.fetchFn));
    expect(r).toMatchObject({ spent: 40, stopped: null });
  });

  test('the cap stops the run before a task that could pass it', async () => {
    const dir = tmp();
    const s = stub({ balances: [100, 100, 80, 80, 60, 60] });
    const r = await runJobs(base(dir, s.fetchFn, { cap: 30 }));
    expect(r).toMatchObject({ spent: 20, stopped: 'cap' });
    expect(s.posts()).toBe(1);
  });
});

function GLB_HEAD() { return Buffer.concat([Buffer.from('glTF'), Buffer.alloc(8)]); }
