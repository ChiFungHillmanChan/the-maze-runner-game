// Run the actual packaged entry, archive, preload and production page in the pinned Electron runtime.
// This harness isn't in the package. Never connect a test to a Steam account or an existing profile.
const { app } = require('electron');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const profile = fs.mkdtempSync(join(tmpdir(), 'unsupervised-smoke-'));
const gamepad = process.argv.includes('--gamepad');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('lang', 'en-US');
app.commandLine.appendSwitch('disable-background-networking');

async function run() {
  const bundle = resolve(process.argv[2] ?? '');
  const archive = join(bundle, process.platform === 'darwin' ? 'UNSUPERVISED.app/Contents/Resources' : 'resources', 'app.asar');
  const metadata = require(join(archive, 'package.json'));
  assert.equal(metadata.name, 'unsupervised-desktop');
  assert.equal(metadata.steamAppId, undefined, 'Smoke requires a standalone package');
  for (const file of ['specs', 'node_modules', 'web/characters', 'web/_headers', 'web/src']) {
    assert.equal(fs.existsSync(join(archive, file)), false, 'Unexpected bundled file ' + file);
  }
  const created = once(app, 'web-contents-created');
  require(join(archive, 'main.cjs'));
  const [, page] = await created;
  const errors = [];
  page.on('console-message', details => {
    if (details.level === 'error') errors.push(details.message);
  });
  page.on('preload-error', (_, _file, err) => errors.push(err.message));
  const check = expression => page.executeJavaScript(expression, !gamepad);
  async function until(expression) {
    for (let tries = 0; tries < 600; tries++) {
      if (errors.length) throw Error(errors.join('\n'));
      if (await check(expression)) return;
      await delay(100);
    }
    throw Error('Timed out waiting for ' + expression + '. Visible text: ' + await check("document.body.innerText.slice(0, 600)"));
  }
  // Sample through the production Gamepad API polling loop. Hold and release across
  // separate animation frames so no input is lost when the game skips a render.
  async function press(index) {
    await check(`(async () => {
      const button = navigator.getGamepads()[0].buttons[${index}];
      const frame = () => new Promise(requestAnimationFrame);
      for (const down of [true, false]) {
        Object.assign(button, { pressed: down, touched: down, value: Number(down) });
        await frame();
        await frame();
      }
    })()`);
    assert.equal(await check("!!document.querySelector('#ui.pad-active')"), true, 'Pad input was not received');
  }
  async function choose(label, n = 0) {
    const target = `[...document.querySelectorAll('button')].filter(b => b.getClientRects().length && !b.disabled &&
      b.textContent.trim() === ${JSON.stringify(label)})[${n}]`;
    await until('!!' + target);
    if (!gamepad) return check(target + '.click()');
    for (let i = 0; i < 20; i++) {
      if (await check('document.activeElement === ' + target)) return press(0); // A
      await press(13); // D-pad down
    }
    throw Error('Could not reach ' + label + ' by controller');
  }

  await once(page, 'did-finish-load');
  assert.equal(page.getURL(), 'unsupervised://game/');
  assert.equal(await check("typeof window.game === 'undefined' && typeof window.require === 'undefined' && isSecureContext"), true);
  if (gamepad) {
    await until('document.hasFocus()');
    await check(`(() => {
      const pad = {
        index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({length: 17}, () => ({ pressed: false, touched: false, value: 0 })),
      };
      Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] });
      window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
    })()`);
  }
  await choose('Continue');
  await choose('New Game');
  await choose('Start here', 2);
  await until("[...document.querySelectorAll('button')].some(b => b.getClientRects().length && ['Play','Start'].includes(b.textContent.trim()))");
  if (await check("[...document.querySelectorAll('button')].some(b => b.getClientRects().length && b.textContent.trim() === 'Play')")) {
    await choose('Play');
  }
  await choose('Man');
  await choose('Start');
  const slot = join(profile, 'saves', 'local', 'shiftwall.save.v2.slot3.json');
  await until("!!window.unsupervisedStorage?.getItem('shiftwall.save.v2.slot3')");
  await until("[...document.querySelectorAll('.hud-day')].some(e => e.getClientRects().length && /DAY 1/i.test(e.innerText))");
  if (gamepad) {
    const playing = "document.pointerLockElement === null && !document.querySelector('.menu-pause:not([hidden])')";
    await until(playing);
    await press(9); // Start
    await until("!!document.querySelector('.menu-pause:not([hidden])')");
    await press(9);
    await until(playing);
    console.log('Virtual controller navigated menus, paused and resumed on day 1 without pointer lock.');
  }
  const save = JSON.parse(fs.readFileSync(slot, 'utf8'));
  assert.equal(save.cycle, 0);
  assert.equal(save.v, 4);
  assert.equal(await check("localStorage.getItem('shiftwall.save.v2.slot3')"), null);
  assert.equal(await check("localStorage.getItem('shiftwall.notice.v1')"), '1');
  assert.ok(fs.readdirSync(join(profile, 'saves', 'local')).every(f => !/graphics|notice|settings/.test(f)));
  const loaded = once(page, 'did-finish-load');
  page.reload();
  await loaded;
  await until("[...document.querySelectorAll('.title-item')].some(b => b.getClientRects().length && b.textContent.startsWith('Continue') && b.textContent.includes('Slot 3'))");
  assert.equal(await check("JSON.parse(unsupervisedStorage.getItem('shiftwall.save.v2.slot3')).seed"), save.seed);
  assert.deepEqual(errors, []);
  console.log('Offline archive booted, new game saved in slot 3, Continue restored on reload.');
}

setTimeout(() => app.exit(1), 150_000);
run().then(() => app.exit(0), err => { console.error(err); app.exit(1); });
