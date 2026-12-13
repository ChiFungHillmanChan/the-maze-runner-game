const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { join } = require('node:path');

// A file per key preserves core/save's existing separate writes for the run and its marks.
// Unknown keys, graphics, crash recovery and the notice stay in the machine's localStorage.
const BOOK = 'shiftwall.endings.v2';
const portable = new Set([
  BOOK, 'shiftwall.names.v1', 'shiftwall.room.v1', 'shiftwall.test.v1',
  'shiftwall.played.v1', 'shiftwall.routes.v1',
  ...[1, 2, 3].flatMap(n => ['shiftwall.save.v2.slot' + n, 'shiftwall.marks.v2.slot' + n]),
]);
const maxBytes = 16 * 1024 * 1024;

function createSaves(root, account) {
  if (account !== 'local' && (typeof account !== 'string' || !/^\d{17}$/.test(account))) throw Error('Unknown profile');
  const saves = join(root, 'saves');
  const dir = join(saves, account);
  const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

  function location(key) {
    if (!portable.has(key)) throw Error('Unknown save key');
    for (const folder of [saves, dir]) {
      if (!stat(folder)) fs.mkdirSync(folder, { mode: 0o700 });
      if (!stat(folder).isDirectory()) throw Error('Invalid save directory');
    }
    const file = join(dir, key + '.json');
    const info = stat(file);
    if (info && !info.isFile()) throw Error('Invalid save file');
    return { file, info };
  }

  return {
    getItem(key) {
      const { file, info } = location(key);
      if (!info) return null;
      // Keep unreadable slots nonempty so the game still asks before replacing one.
      if (info.size > maxBytes || info.size === 0) return '!';
      return fs.readFileSync(file, 'utf8');
    },
    setItem(key, raw) {
      const { file } = location(key);
      if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxBytes) throw Error('Invalid save size');
      JSON.parse(raw); // refuse truncated data before touching the previous file
      const temp = file + '.' + randomUUID() + '.tmp';
      fs.writeFileSync(temp, raw, { flag: 'wx', mode: 0o600, flush: true });
      fs.renameSync(temp, file);
    },
    removeItem(key) {
      const { file, info } = location(key);
      if (info) fs.unlinkSync(file);
    },
  };
}

module.exports = { BOOK, portable, createSaves };
