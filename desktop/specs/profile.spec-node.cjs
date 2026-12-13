const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createSaves } = require('../saves.cjs');
const { openSteam, syncAchievements } = require('../steam.cjs');

const profile = () => fs.mkdtempSync(join(tmpdir(), 'unsupervised-test-'));
const slot = 'shiftwall.save.v2.slot3';
const marks = 'shiftwall.marks.v2.slot3';
const ending = 'shiftwall.endings.v2';
const account = '76561198000000000';

test('independent files survive restart, removal is scoped to one key and profiles never mix', () => {
  const root = profile();
  const store = createSaves(root, account);
  const keys = [
    slot, marks, ending, 'shiftwall.routes.v1', 'shiftwall.names.v1', 'shiftwall.room.v1',
    'shiftwall.test.v1', 'shiftwall.played.v1', 'shiftwall.save.v2.slot1', 'shiftwall.save.v2.slot2',
    'shiftwall.marks.v2.slot1', 'shiftwall.marks.v2.slot2',
  ];
  for (const key of keys) store.setItem(key, JSON.stringify({ key }));
  const reopened = createSaves(root, account);
  for (const key of keys) assert.equal(reopened.getItem(key), JSON.stringify({ key }));
  assert.equal(createSaves(root, 'local').getItem(slot), null);
  assert.equal(createSaves(root, '76561198000000001').getItem(slot), null);
  reopened.removeItem(slot);
  assert.equal(reopened.getItem(slot), null);
  assert.ok(reopened.getItem(marks));
  assert.ok(reopened.getItem(ending));
});

test('only fixed portable keys can ever name a file', () => {
  const root = profile();
  assert.throws(() => createSaves(root, '../elsewhere'));
  const store = createSaves(root, 'local');
  for (const key of ['../slot', '__proto__', [slot], 'shiftwall.save.v2.slot4',
    'shiftwall.settings.v1', 'shiftwall.graphics.v1', 'shiftwall.notice.v1',
    'shiftwall.building.v1', 'shiftwall.gfxstart.v1']) {
    assert.throws(() => store.getItem(key));
    assert.throws(() => store.setItem(key, '{}'));
    assert.throws(() => store.removeItem(key));
  }
});

test('bad writes leave the previous file intact and corrupt slots stay visibly occupied', () => {
  const root = profile();
  const store = createSaves(root, 'local');
  store.setItem(slot, '{"cycle":1}');
  store.setItem(slot, '{"cycle":2}');
  assert.throws(() => store.setItem(slot, 'broken'));
  assert.throws(() => store.setItem(slot, null));
  assert.throws(() => store.setItem(slot, '"'+ 'a'.repeat(17_000_000) + '"'));
  const dir = join(root, 'saves', 'local');
  assert.deepEqual(fs.readdirSync(dir), [slot + '.json']);
  const file = join(dir, slot + '.json');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"cycle":2}');
  fs.writeFileSync(file, '');
  assert.ok(createSaves(root, 'local').getItem(slot));
});

test('a linked save cannot reveal a file outside the profile', { skip: process.platform === 'win32' }, () => {
  const root = profile();
  const store = createSaves(root, 'local');
  store.setItem(marks, '{}');
  const other = join(root, 'outside');
  fs.writeFileSync(other, 'sensitive');
  fs.symlinkSync(other, join(root, 'saves', 'local', slot + '.json'));
  assert.throws(() => store.getItem(slot));
  assert.throws(() => store.setItem(slot, '{}'));
  assert.equal(fs.readFileSync(other, 'utf8'), 'sensitive');
});

test('without a configured AppID, even loading the native module is skipped', () => {
  let loaded = false;
  const load = () => { loaded = true; throw Error('unavailable'); };
  assert.equal(openSteam(undefined, load), null);
  assert.equal(loaded, false);
  assert.equal(openSteam(123456, load), null);
});

test('a mismatched Steam AppID never selects a player profile', () => {
  const client = { utils: { getAppId: () => 123456 }, localplayer: { getSteamId: () => ({ steamId64: BigInt(account) }) } };
  const load = () => ({ init: () => client });
  assert.equal(openSteam(123457, load), null);
  assert.equal(openSteam(123456, load).account, account);
});

test('achievement reconciliation ignores malformed entries and retries offline progress', () => {
  const book = JSON.stringify({ all: { firstDay: 3, times: 1 }, late: { firstDay: 0, times: 1 }, unknown: {} });
  const awards = new Set();
  let writes = 0;
  let offline = true;
  const client = {
    achievement: {
      isActivated: id => awards.has(id),
      activate(id) {
        if (offline) throw Error('offline');
        awards.add(id);
        return true;
      },
    },
    stats: { store() { writes++; return true; } },
  };
  syncAchievements(client, book);
  assert.equal(writes, 0);
  offline = false;
  for (const raw of ['bad data', 'null', book, book]) syncAchievements(client, raw);
  assert.deepEqual([...awards], ['END_EVERYONE']);
  assert.equal(writes, 1);
});
