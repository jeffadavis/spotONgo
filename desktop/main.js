/*
  spotONgo desktop app (Davis Entertainment, LLC)
  A window around the same spotONgo.html the browser uses, plus:
   - the Eos helper (eos-bridge.js) runs in the background while the app is open, so no Terminal window
   - .spoton files open from Finder / Explorer (double-click or drag onto the app icon)
   - native Open and Save dialogs that save straight back to the file
  Updates: on every launch this file checks GitHub (version.json, the same file the browser copy checks)
  and downloads a newer app page and helper into the app's settings folder. It does this with the
  Node.js built into the app, which brings its own certificates, so it also works on old macOS where
  the system certificates are out of date. A version that fails to start is set aside and the one
  before it runs. New versions of this desktop wrapper are announced with a link to download them.
*/
'use strict';
const {app, BrowserWindow, Menu, dialog, ipcMain, shell} = require('electron');
const path = require('path'), fs = require('fs'), http = require('http'), https = require('https'), cp = require('child_process');

const REPO = 'jeffadavis/spotONgo';
const UPDATE_URL = process.env.SPOTONGO_UPDATE_URL || `https://raw.githubusercontent.com/${REPO}/main/version.json`;
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'dist');
const DATA = app.getPath('userData');
const SHOW_EXT = /\.(spoton|spotshow|json)$/i;

let win = null, quitting = false;
const pendingFiles = [];      // files asked for before the app page was ready
let pageReady = false;
const allowed = new Set();    // files the user picked or opened; the page may only write these

/* ---------- one app, one window ---------- */
if (!app.requestSingleInstanceLock()){ app.quit(); return; }
app.on('second-instance', (e, argv) => { fileArgs(argv).forEach(openPath); focus(); });
app.on('open-file', (e, p) => { e.preventDefault(); openPath(p); });   // macOS: double-click, drag onto the dock icon
const fileArgs = argv => argv.slice(1).filter(a => SHOW_EXT.test(a) && fs.existsSync(a));
function focus(){ if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function openPath(p){
  let text; try { text = fs.readFileSync(p, 'utf8'); } catch (e) { dialog.showErrorBox('spotONgo', `Could not open ${p}\n${e.message}`); return; }
  allowed.add(p); app.addRecentDocument(p);
  const f = {path: p, name: path.basename(p), text};
  if (win && pageReady) win.webContents.send('open-file', f); else pendingFiles.push(f);
  focus();
}

/* ---------- window ---------- */
const BOUNDS = path.join(DATA, 'window.json');
function createWindow(){
  let b = {width: 1440, height: 920}; try { b = Object.assign(b, JSON.parse(fs.readFileSync(BOUNDS, 'utf8'))); } catch (e) {}
  win = new BrowserWindow({x: b.x, y: b.y, width: b.width, height: b.height, minWidth: 800, minHeight: 500, title: 'spotONgo', show: false,
    backgroundColor: '#f4f4f2', webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true}});
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => { try { fs.writeFileSync(BOUNDS, JSON.stringify(Object.assign(win.getNormalBounds(), {maximized: win.isMaximized()}))); } catch (e) {} });
  win.on('closed', () => { win = null; });
  const wc = win.webContents;
  wc.on('did-start-loading', () => { pageReady = false; });
  // the page asks before closing with unsaved changes; Electron needs us to show that question
  wc.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, {type: 'question', buttons: ['Discard changes', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'This show has unsaved changes.', detail: 'Close it anyway and lose the changes?'});
    if (r === 0) e.preventDefault(); else quitting = false;
  });
  // links open in the normal browser; the window itself never leaves the app
  wc.setWindowOpenHandler(({url}) => { if (/^https?:/.test(url)) shell.openExternal(url); return {action: 'deny'}; });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith('file:')){ e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  wc.on('did-finish-load', () => { if (!/^file:/.test(wc.getURL())) return;
    setTimeout(() => checkStarted().catch(() => {}), 2500); });
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(BOOT_PAGE('Starting spotONgo…')));
}
const BOOT_PAGE = msg => `<!DOCTYPE html><html><head><title>spotONgo</title><style>html,body{margin:0;height:100%;background:#f4f4f2;font:16px "Gill Sans","Gill Sans MT",Calibri,sans-serif;color:#555;display:grid;place-items:center}</style></head><body>${msg}</body></html>`;
function bootMessage(msg){ return win ? win.webContents.executeJavaScript(`if (location.protocol === 'data:') document.body.textContent = ${JSON.stringify(msg)}`).catch(() => {}) : Promise.resolve(); }

/* ---------- the app page: the newest of the copy built into this app and the one downloaded here ---------- */
const BUILTIN_APP = path.join(RES, 'app.html'), UPDATED_APP = path.join(DATA, 'app.html'), STATE = path.join(DATA, 'app-update.json');
const appVersionOf = f => { try { const m = /const APP_VERSION = '([\d.]+)'/.exec(fs.readFileSync(f, 'utf8')); return m ? m[1] : '0'; } catch (e) { return '0'; } };
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) || {}; } catch (e) { return {}; } };
const writeState = st => { try { fs.mkdirSync(DATA, {recursive: true}); fs.writeFileSync(STATE, JSON.stringify(st)); } catch (e) {} };
// a version that failed to start is skipped for a day, then tried again (a newer version is always tried)
const isBad = v => { const b = readState().bad; return !!(b && b.v === v && Date.now() - b.at < 864e5); };
function pickApp(){
  const u = appVersionOf(UPDATED_APP), b = appVersionOf(BUILTIN_APP);
  if (vcmp(u, b) > 0 && !isBad(u)) return {file: UPDATED_APP, version: u, from: 'cache'};
  return {file: BUILTIN_APP, version: b, from: 'builtin'};
}
let current = null;
function loadApp(){ current = pickApp(); if (win) win.loadFile(current.file); }
ipcMain.on('launch-info', e => { e.returnValue = current ? {version: current.version, from: current.from} : null; });
// the app fills in its status bar when it has started; if it has not, set this version aside and run the previous one
async function checkStarted(){
  if (!win || !current) return;
  const wc = win.webContents;
  const ok = await wc.executeJavaScript(`(document.getElementById('status') || {}).textContent.indexOf('app ${current.version}') >= 0`).catch(() => false);
  const off = await wc.executeJavaScript(`(function(){ try { return localStorage.getItem('spotongo.autoupdate') === 'off'; } catch (e) { return false; } })()`).catch(() => false);
  const st = readState(); st.off = !!off;
  if (!ok && current.from === 'cache'){ st.bad = {v: current.version, at: Date.now()}; writeState(st); loadApp(); return; }
  writeState(st);
}

/* ---------- what the page can ask for (see preload.js) ---------- */
const FILTERS = [{name: 'spotONgo show', extensions: ['spoton']}];
let lastDir = app.getPath('documents');
ipcMain.on('open-ready', e => { if (!win || e.sender !== win.webContents) return; pageReady = true;
  while (pendingFiles.length) win.webContents.send('open-file', pendingFiles.shift()); });
ipcMain.handle('open-dialog', async () => {
  const r = await dialog.showOpenDialog(win, {defaultPath: lastDir, properties: ['openFile'],
    filters: [{name: 'spotONgo show', extensions: ['spoton', 'spotshow', 'json']}]});
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0]; lastDir = path.dirname(p); allowed.add(p); app.addRecentDocument(p);
  return {path: p, name: path.basename(p), text: fs.readFileSync(p, 'utf8')};
});
ipcMain.handle('save-dialog', async (e, name) => {
  name = String(name || 'Untitled show.spoton').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Untitled show.spoton';
  if (!/\.spoton$/i.test(name)) name = name.replace(/\.(spotshow|json)$/i, '') + '.spoton';
  const r = await dialog.showSaveDialog(win, {defaultPath: path.join(lastDir, name), filters: FILTERS});
  if (r.canceled || !r.filePath) return null;
  let p = r.filePath; if (!/\.spoton$/i.test(p)) p += '.spoton';
  lastDir = path.dirname(p); allowed.add(p);
  return {path: p, name: path.basename(p)};
});
ipcMain.handle('write-file', async (e, p, text) => {
  if (!allowed.has(p)) throw new Error('Use Save As to choose where to save.');
  const tmp = p + '.saving';
  fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, p);   // never leaves a half-written show file
  app.addRecentDocument(p);
  return true;
});

/* ---------- Eos helper ---------- */
const LOG = path.join(DATA, 'eos-helper.log');
const fileVersion = f => { try { const m = /const BRIDGE_VERSION = '([\d.]+)'/.exec(fs.readFileSync(f, 'utf8')); return m ? m[1] : '0'; } catch (e) { return '0'; } };
const vcmp = (a, b) => { a = String(a).split('.').map(Number); b = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++){ const d = (a[i] || 0) - (b[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; };
const BUILTIN_BRIDGE = path.join(RES, 'eos-bridge.js'), UPDATED_BRIDGE = path.join(DATA, 'eos-bridge.js');
const bridgeFile = () => vcmp(fileVersion(UPDATED_BRIDGE), fileVersion(BUILTIN_BRIDGE)) > 0 ? UPDATED_BRIDGE : BUILTIN_BRIDGE;
let bridge = null, restarts = 0;
function startBridge(){
  const file = bridgeFile();
  try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 1e6) fs.renameSync(LOG, LOG + '.old'); } catch (e) {}
  const out = fs.openSync(LOG, 'a');
  fs.writeSync(out, `\n--- ${new Date().toISOString()} starting helper ${fileVersion(file)} from ${file}\n`);
  // runs with the Node.js built into the app: nothing to install
  bridge = cp.spawn(process.execPath, [file, '--no-update'], {env: Object.assign({}, process.env, {ELECTRON_RUN_AS_NODE: '1'}),
    stdio: ['ignore', out, out], windowsHide: true});
  const started = Date.now();
  bridge.on('exit', code => { bridge = null; fs.closeSync(out);
    if (quitting || code === 0) return;            // 0: another helper is already running (e.g. from Terminal); the app uses that one
    if (Date.now() - started > 60000) restarts = 0;
    if (++restarts <= 5) setTimeout(startBridge, 2000 * restarts); });
}
function stopBridge(){ if (bridge){ try { bridge.kill(); } catch (e) {} bridge = null; } }

/* ---------- updates ---------- */
function get(url, ms){ return new Promise(resolve => {
  const req = (/^http:/.test(url) ? http : https).get(url, {headers: {'User-Agent': 'spotONgo-desktop', 'Accept': 'application/json'}}, res => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location){ res.resume(); get(res.headers.location, ms).then(resolve); return; }
    if (res.statusCode !== 200){ res.resume(); resolve(null); return; }
    const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => resolve(Buffer.concat(parts))); });
  req.on('error', () => resolve(null)); req.setTimeout(ms, () => { req.destroy(); resolve(null); }); }); }
const json = b => { try { return JSON.parse(b.toString('utf8')); } catch (e) { return null; } };

// newer app page and helper from GitHub: saved next to the app's settings (the app bundle is never modified)
async function download(info, key, file, versionOf, marker){
  if (!info[key] || vcmp(info.version, versionOf(file)) <= 0) return false;
  const url = /^https?:/.test(info[key]) ? info[key] : UPDATE_URL.replace(/[^/]*$/, '') + info[key];
  const data = await get(url + '?t=' + Date.now(), 20000);
  if (!data || data.length < 1000 || data.toString('utf8').indexOf(marker) < 0) return false;
  fs.mkdirSync(DATA, {recursive: true}); fs.writeFileSync(file + '.new', data); fs.renameSync(file + '.new', file);
  return true;
}
async function updateAll(){
  if (readState().off) return;                     // auto-update turned off in the status bar
  const info = json(await get(UPDATE_URL + '?t=' + Date.now(), 5000) || '');
  if (!info || !info.version) return;
  const newerApp = vcmp(info.version, pickApp().version) > 0 && !isBad(info.version);
  if (newerApp) await bootMessage(`Updating spotONgo to ${info.version}…`);
  await Promise.all([
    newerApp ? download(info, 'app', UPDATED_APP, appVersionOf, "const APP_VERSION = '").catch(() => false) : false,
    vcmp(info.version, fileVersion(bridgeFile())) > 0 ? download(info, 'bridge', UPDATED_BRIDGE, fileVersion, "const BRIDGE_VERSION = '").catch(() => false) : false]);
}
// a new desktop wrapper: say so once per version, with a link to the download page
async function checkDesktop(){
  const rel = json(await get(RELEASES_API, 6000) || '');
  const v = rel && /(\d+\.\d+\.\d+)/.exec(rel.tag_name || '');
  if (!v || vcmp(v[1], app.getVersion()) <= 0 || !win) return;
  const SEEN = path.join(DATA, 'desktop-update-seen.txt');
  try { if (fs.readFileSync(SEEN, 'utf8') === v[1]) return; } catch (e) {}
  const r = await dialog.showMessageBox(win, {type: 'info', buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1,
    message: `spotONgo desktop ${v[1]} is available.`,
    detail: `You have ${app.getVersion()}. The show editor already updates by itself; this is a new version of the desktop app around it.`});
  try { fs.writeFileSync(SEEN, v[1]); } catch (e) {}
  if (r.response === 0) shell.openExternal(rel.html_url || `https://github.com/${REPO}/releases/latest`);
}

/* ---------- menu ---------- */
function showOperatorAddresses(){
  const nets = require('os').networkInterfaces();
  const ips = [].concat(...Object.values(nets)).filter(n => n && n.family === 'IPv4' && !n.internal).map(n => `http://${n.address}:8742/`);
  dialog.showMessageBox(win, {type: 'info', message: 'Operator screens',
    detail: ips.length ? `On a phone or iPad on the same network as this computer, open:\n\n${ips.join('\n')}\n\nOther computers can view and edit this show at:\n\n${ips.map(u => u + 'app').join('\n')}` : 'This computer is not on a network yet.'});
}
function buildMenu(){
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{role: 'appMenu'}] : []),
    // New, Open and Save live in the app's toolbar and keyboard shortcuts (Cmd/Ctrl+O, S, Shift+S)
    {label: 'File', submenu: [{role: 'recentDocuments', visible: mac, submenu: [{role: 'clearRecentDocuments'}]}, ...(mac ? [{role: 'close'}] : [{role: 'quit'}])].filter(i => i.visible !== false)},
    {role: 'editMenu'},
    {label: 'View', submenu: [{role: 'reload'}, {role: 'toggleDevTools'}, {type: 'separator'},
      {role: 'resetZoom'}, {role: 'zoomIn'}, {role: 'zoomOut'}, {type: 'separator'}, {role: 'togglefullscreen'}]},
    {role: 'windowMenu'},
    {role: 'help', submenu: [
      {label: 'Operator Screen Addresses…', click: showOperatorAddresses},
      {label: 'Eos Helper Log', click: () => shell.openPath(LOG)},
      {label: 'Restart Eos Helper', click: () => { stopBridge(); restarts = 0; setTimeout(startBridge, 500); }},
      {type: 'separator'},
      {label: 'spotONgo on GitHub', click: () => shell.openExternal(`https://github.com/${REPO}`)},
      {label: 'Check for Desktop Updates', click: () => { try { fs.unlinkSync(path.join(DATA, 'desktop-update-seen.txt')); } catch (e) {} checkDesktop(); }}]}
  ]));
}

/* ---------- start and stop ---------- */
app.whenReady().then(async () => {
  buildMenu();
  createWindow();
  fileArgs(process.argv).forEach(openPath);       // Windows: the file that was double-clicked
  await updateAll().catch(() => {});               // a few seconds at most; offline it skips straight on
  loadApp();
  startBridge();
  setTimeout(() => checkDesktop().catch(() => {}), 5000);
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => app.quit());     // closing the window quits, which stops the helper
app.on('will-quit', stopBridge);
process.on('exit', stopBridge);
