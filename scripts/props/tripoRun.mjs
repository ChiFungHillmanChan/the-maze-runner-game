// The Tripo run loop, kept apart from the command line (generate.mjs) so it can be tested with a stubbed fetch.
// It spends real credits, so it fails safe:
// - a task's id is written to the ledger the moment the service gives it, before anything else can go wrong;
// - any error, a poll that times out, an unreadable balance or a bad download records what is known and STOPS the run
//   (it never goes on to pay for the next task);
// - a balance that is not a finite number aborts at once, so the cap can never be defeated by NaN;
// - a submit the service accepts (code 0) with no task id is an error too: a task may exist and be billed;
// - it will not start while the ledger holds an unresolved row for a prop it is asked to make (R1): a rerun over a task
//   whose end is unknown could pay for the same model twice.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const API = 'https://api.tripo3d.ai/v2/openapi';
const TERMINAL = ['success', 'failed', 'cancelled', 'banned', 'expired'];

/**
 * Whether a ledger row is settled: a refusal (no task was made), a task in a final state (TERMINAL), or a row a human
 * marked `resolved: true` once they had checked it against the service's task list. Anything else (submitted, pending,
 * still running, an *-error, an *-unverified, no status) is unresolved.
 */
function settled(row) {
  if (row?.resolved === true) return true;
  if (row?.refused !== undefined && row?.task === undefined) return true;
  return TERMINAL.includes(row?.status);
}

/** A GLB starts with the ASCII bytes "glTF". */
export function isGlb(bytes) {
  return bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
}

/** The account's balance, or a thrown Error naming what was wrong (never the key). */
export async function readBalance(fetchFn, headers, api = API) {
  const res = await fetchFn(`${api}/user/balance`, { headers });
  if (!res.ok) throw new Error(`balance read refused: HTTP ${res.status}`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error('balance read gave a body that is not JSON');
  }
  const balance = body?.data?.balance;
  if (typeof balance !== 'number' || !Number.isFinite(balance)) throw new Error('balance read gave no finite balance');
  return { balance, frozen: body.data.frozen ?? 0 };
}

/**
 * Make each job's model. Returns { spent, stopped, reason }: `stopped` is 'cap' (a normal end), 'error' or 'pending'
 * (both need a human to look at the ledger), or null when every job ran.
 */
export async function runJobs({ jobs, headers, cap, estimate, rawDir, fetchFn = fetch, sleep, log = console.log, api = API, pollLimit = 180, pollMs = 5000, settleMs = 3000 }) {
  const ledgerPath = join(rawDir, 'ledger.json');
  mkdirSync(rawDir, { recursive: true });
  const ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : [];
  const save = () => writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2));
  const balance = () => readBalance(fetchFn, headers, api);
  const stop = (stopped, reason) => {
    log(`STOP (${stopped}): ${reason}`);
    return { spent, stopped, reason };
  };

  let spent = 0;
  const asked = new Set(jobs.map((j) => j.id));
  const open = ledger.filter((row) => asked.has(row?.id) && !settled(row));
  if (open.length > 0) {
    const rows = open.map((row) => `${row.id} (task ${row.task ?? 'unknown'}, ${row.status ?? 'no status'})`).join('; ');
    return stop('error', `the ledger has unresolved rows: ${rows}. Check each against the service's task list and the balance, then set its status to the task's final state or add "resolved": true, before a rerun`);
  }
  let start;
  try {
    start = await balance();
  } catch (e) {
    return stop('error', `cannot read the balance before starting: ${e.message}`);
  }
  log(`balance at start: ${start.balance} (frozen ${start.frozen}); cap for this run: ${cap} credits`);

  for (const job of jobs) {
    if (spent + estimate > cap) return stop('cap', `before ${job.id}: spent ${spent}, one more task could pass the cap of ${cap}`);
    let before;
    try {
      before = await balance();
    } catch (e) {
      return stop('error', `cannot read the balance before ${job.id}: ${e.message}; nothing was submitted for it`);
    }

    // Submit. If this throws we cannot know whether a task was made, so say so and stop.
    let made;
    try {
      const body = {
        type: 'text_to_model',
        prompt: job.prompt,
        negative_prompt: job.negative ?? 'text, logo, base plate, pedestal, ground, multiple objects',
        model_version: 'v3.1-20260211',
        texture: true,
        pbr: true,
      };
      const res = await fetchFn(`${api}/task`, { method: 'POST', headers, body: JSON.stringify(body) });
      made = await res.json();
    } catch (e) {
      ledger.push({ id: job.id, status: 'submit-error', error: String(e.message ?? e), before: before.balance, at: new Date().toISOString() });
      save();
      return stop('error', `${job.id}: the submit call failed (${e.message}); a task may or may not exist, check the service's task list and the balance`);
    }
    const task = made?.data?.task_id;
    if (made?.code === 0 && !task) {
      // Accepted, but with no id to follow: a task may exist and be billed. Never go on to pay for the next.
      ledger.push({ id: job.id, status: 'submit-error', error: 'accepted (code 0) with no task id', made, before: before.balance, at: new Date().toISOString() });
      save();
      return stop('error', `${job.id}: the service accepted the task (code 0) but gave no task id; a task may exist and be billed, check the service's task list and the balance`);
    }
    if (made?.code !== 0) {
      log(`${job.id}: REFUSED ${JSON.stringify(made).slice(0, 300)}`);
      ledger.push({ id: job.id, refused: made, at: new Date().toISOString() });
      save();
      continue;
    }

    // The task is paid for from here. Record its id first.
    const row = { id: job.id, task, status: 'submitted', before: before.balance, at: new Date().toISOString() };
    ledger.push(row);
    save();

    let t;
    try {
      for (let i = 0; i < pollLimit; i++) {
        await sleep(pollMs);
        const res = await fetchFn(`${api}/task/${task}`, { headers });
        t = (await res.json()).data;
        row.status = t?.status ?? row.status;
        if (t && TERMINAL.includes(t.status)) break;
      }
    } catch (e) {
      row.status = 'poll-error';
      row.error = String(e.message ?? e);
      save();
      return stop('error', `${job.id}: task ${task} was submitted but polling failed (${e.message}); it may still be billed, check it before a rerun`);
    }
    if (!t || !TERMINAL.includes(t.status)) {
      row.status = 'pending';
      save();
      return stop('pending', `${job.id}: task ${task} did not finish in time; it may still be billed, check it before a rerun`);
    }

    await sleep(settleMs); // let the charge settle before reading the balance afterwards
    let after;
    try {
      after = await balance();
    } catch (e) {
      row.status = `${t.status}-unverified`;
      row.error = String(e.message ?? e);
      save();
      return stop('error', `${job.id}: task ${task} finished (${t.status}) but the balance afterwards is unreadable (${e.message}); its cost is unknown`);
    }
    const cost = before.balance - after.balance;
    spent += cost;
    Object.assign(row, { status: t.status, cost, after: after.balance });
    save();

    // Download, refusing anything that is not what it should be.
    const out = t.output ?? {};
    const files = {};
    try {
      for (const [kind, url] of Object.entries({ model: out.pbr_model ?? out.model, image: out.rendered_image })) {
        if (!url) continue;
        const res = await fetchFn(url);
        if (!res.ok) throw new Error(`${kind} download refused: HTTP ${res.status}`);
        const bytes = Buffer.from(await res.arrayBuffer());
        if (kind === 'model' && !isGlb(bytes)) throw new Error('model download is not a GLB (no glTF magic bytes)');
        const ext = kind === 'model' ? 'glb' : url.split('?')[0].split('.').pop() || 'webp';
        const file = `${job.id}.${ext}`;
        writeFileSync(join(rawDir, file), bytes);
        files[kind] = file;
      }
    } catch (e) {
      row.status = 'download-error';
      row.error = String(e.message ?? e);
      row.files = files;
      save();
      return stop('error', `${job.id}: task ${task} succeeded and was paid for, but ${e.message}; nothing was kept for the bad file`);
    }
    row.files = files;
    save();
    log(`${job.id}: ${t.status}  cost ${cost} credits  balance before ${before.balance} after ${after.balance}  ${files.model ? 'glb ok' : 'no glb'}`);
  }
  let end;
  try {
    end = await balance();
    log(`balance at end: ${end.balance}; this run spent ${start.balance - end.balance} credits`);
  } catch (e) {
    log(`balance at end unreadable (${e.message}); this run's measured spend was ${spent} credits`);
  }
  return { spent, stopped: null, reason: null };
}
