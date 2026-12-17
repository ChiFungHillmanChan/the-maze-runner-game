const { app, BrowserWindow, ipcMain, Menu, protocol, session } = require('electron');
const { join } = require('node:path');
const { BOOK, createSaves, portable } = require('./saves.cjs');
const { openSteam, syncAchievements } = require('./steam.cjs');
const { bundled, steamAppId } = require('./package.json');

const home = 'unsupervised://game/';
const web = bundled ? join(__dirname, 'web') : join(__dirname, '..', 'dist');
const headers = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
    "media-src 'self' blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
};
// codeCache: V8 keeps the compiled JS of this scheme's scripts between launches, as it does for http(s), so the game's
// 3 MB of JS is not compiled from scratch at every start (it needs `standard`).
protocol.registerSchemesAsPrivileged([{
  scheme: 'unsupervised', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
}]);

function start() {
  const steam = openSteam(steamAppId);
  const saves = createSaves(app.getPath('userData'), steam?.account ?? 'local');
  // A directory route supports Vite's root-relative imports, workers, fonts and media without a web server.
  protocol.registerSource('unsupervised', {
    routes: [{ match: { host: 'game' }, source: { type: 'directory', root: web, headers } }],
  });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
  ]) : null);
  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 800, minHeight: 500,
    title: 'UNSUPERVISED', backgroundColor: '#0d0c0a',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, spellcheck: false, devTools: !bundled,
    },
  });
  const page = window.webContents;
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', event => event.preventDefault());
  page.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && !input.isAutoRepeat && input.key === 'F11') {
      event.preventDefault();
      window.setFullScreen(!window.isFullScreen());
    }
  });
  const allowed = (sender, permission) => sender === page && page.getURL() === home &&
    ['pointerLock', 'fullscreen', 'clipboard-sanitized-write'].includes(permission);
  const ses = session.defaultSession;
  ses.setPermissionCheckHandler(allowed);
  ses.setPermissionRequestHandler((sender, permission, respond) => respond(allowed(sender, permission)));
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, respond) => respond({ cancel: true }));

  // Match the game's synchronous KV contract. A refused write must reach its existing save warning.
  ipcMain.on('profile', (event, action, key, raw) => {
    if (event.sender !== page || event.senderFrame !== page.mainFrame || event.senderFrame.url !== home) {
      event.returnValue = null;
      return;
    }
    let result = null;
    try {
      if (action === 'keys') result = [...portable];
      else if (action === 'get') result = saves.getItem(key);
      else if (action === 'set') {
        saves.setItem(key, raw);
        result = true;
        if (key === BOOK) syncAchievements(steam?.client, raw);
      } else if (action === 'remove') {
        saves.removeItem(key);
        result = true;
      }
    } catch {
      console.warn('Could not access the requested save.');
    }
    event.returnValue = result;
  });
  if (steam) {
    try { syncAchievements(steam.client, saves.getItem(BOOK)); }
    catch { console.warn('Could not read the endings book.'); }
  }
  app.on('second-instance', () => { if (window.isMinimized()) window.restore(); window.focus(); });
  return window.loadURL(home);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch(error => {
    console.error('Unable to launch UNSUPERVISED. Build the production game first.', error);
    app.exit(1);
  });
}
