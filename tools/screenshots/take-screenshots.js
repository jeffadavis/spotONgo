#!/usr/bin/env node
/*
  Takes the website screenshots of spotONgo into docs/screenshots, always under the same names,
  so the download page (which loads them from GitHub) picks up new ones after a push.

    cd tools/screenshots && npm install && npx playwright install chromium   (once)
    node take-screenshots.js

  Needs ffmpeg on the PATH (images and the command line GIF). Uses dist/, so run python3 build.py first.
  Quit spotONgo and its helper first: this runs its own helper on port 8742, plus a stand-in Eos console
  on 127.0.0.1:3037. The sample show (The Lamplighter) is fictional. Nothing on this computer is changed.
*/
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), cp = require('child_process');
const {chromium, devices} = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..'), OUT = path.join(ROOT, 'docs', 'screenshots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'spotongo-shots-')), RAW = path.join(TMP, 'raw');
const PORT = 8742, EOS_PORT = 3037;
fs.mkdirSync(RAW, {recursive: true}); fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ff = (...a) => cp.execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], {stdio: 'inherit'});

/* the app, opening on the sample show */
const app = fs.readFileSync(path.join(ROOT, 'dist', 'app.html'), 'utf8');
const START = "let show = blankShow(), fileName = 'Not saved yet'";
if (!app.includes(START)) throw new Error('Could not find the start-up show line in dist/app.html');
fs.writeFileSync(path.join(TMP, 'spotONgo.html'), app.replace(START, "let show = sampleShow(), fileName = 'The Lamplighter.spoton'"));
fs.copyFileSync(path.join(ROOT, 'dist', 'eos-bridge.js'), path.join(TMP, 'eos-bridge.js'));
const APP_URL = 'file://' + path.join(TMP, 'spotONgo.html').replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:');

/* an address other computers would use: operator screens and joined computers must not be "this computer" */
const IP = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address;
if (!IP) throw new Error('No network address found. Connect to a network (any will do) and try again.');

/* stand-in Eos console: Q 17 is live, Q 18 is pending */
function fakeEos(){
  const pad = n => (4 - (n % 4)) % 4, str = s => { const b = Buffer.from(s + '\0'); return Buffer.concat([b, Buffer.alloc(pad(b.length))]); };
  const osc = (a, args) => Buffer.concat([str(a), str(',' + 's'.repeat(args.length)), ...args.map(str)]);
  const slip = b => { const o = [0xC0]; for (const c of b){ if (c === 0xC0) o.push(0xDB, 0xDC); else if (c === 0xDB) o.push(0xDB, 0xDD); else o.push(c); } o.push(0xC0); return Buffer.from(o); };
  const srv = net.createServer(s => { s.on('error', () => {}); s.on('data', () => {});
    const send = () => { if (s.destroyed) return; s.write(slip(osc('/eos/out/active/cue/1/17', ['1/17 Song top 2.0 100%']))); s.write(slip(osc('/eos/out/pending/cue/1/18', ['1/18 Bridge 3.0']))); };
    setTimeout(send, 300); const t = setInterval(send, 2000); s.on('close', () => clearInterval(t)); });
  return new Promise((res, rej) => { srv.on('error', rej); srv.listen(EOS_PORT, '127.0.0.1', () => res(srv)); });
}

(async () => {
  const eos = await fakeEos();
  const env = Object.assign({}, process.env, {HOME: TMP, USERPROFILE: TMP});   // the helper keeps its settings here, not in your home folder
  const helper = cp.spawn(process.execPath, ['eos-bridge.js', '127.0.0.1', '--no-update'], {cwd: TMP, env, stdio: ['ignore', 'pipe', 'pipe']});
  let hlog = ''; helper.stdout.on('data', d => hlog += d); helper.stderr.on('data', d => hlog += d);
  await sleep(1500);
  if (/already running/.test(hlog) || helper.exitCode != null) throw new Error('Port ' + PORT + ' is in use. Quit spotONgo and its helper, then try again.\n' + hlog);

  const benv = Object.assign({}, process.env); for (const k of Object.keys(benv)) if (/proxy/i.test(k)) delete benv[k];
  const browser = await chromium.launch({env: benv, args: ['--no-proxy-server']});
  const quiet = p => p.evaluate(() => { const b = document.querySelector('#banner'); if (b) b.hidden = true; });
  const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({path: path.join(RAW, name + '.png')}); };

  try {
    /* 1. host computer, light: follow Eos and share */
    const hc = await browser.newContext({viewport: {width: 1440, height: 900}, deviceScaleFactor: 2, colorScheme: 'light'});
    const h = await hc.newPage(); await h.goto(APP_URL); await h.waitForTimeout(800); await quiet(h);
    await h.click('#conn'); await h.click('#connpop [data-act=liveToggle]'); await h.waitForTimeout(1500);
    await h.click('#connpop [data-act=shareToggle]'); await h.waitForTimeout(4500);              // let the toast go
    await shot(h, 'share-panel');
    await h.click('#conn'); await h.waitForTimeout(4500);                                     // close the panel, let the toast go
    await shot(h, 'cue-sheet');
    await h.click('nav.tabs button[data-v=print]'); await h.waitForTimeout(1500); await shot(h, 'print-sheets');
    await h.click('nav.tabs button[data-v=fm]'); await h.waitForTimeout(800);
    await h.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'Show.fmp12')); window.dispatchEvent(new DragEvent('dragenter', {dataTransfer: dt, bubbles: true})); });
    await shot(h, 'filemaker-drop');
    await h.evaluate(() => window.dispatchEvent(new DragEvent('dragleave', {bubbles: true})));
    await h.click('nav.tabs button[data-v=cues]');

    /* 2. a second computer, dark: joins the host and edits */
    const rc = await browser.newContext({viewport: {width: 1440, height: 900}, deviceScaleFactor: 2, colorScheme: 'dark'});
    const r = await rc.newPage(); await r.goto(`http://${IP}:${PORT}/app`); await r.waitForTimeout(2500);
    const edit = r.locator('header button', {hasText: /^Edit$/}); if (await edit.count()){ await edit.first().click(); await r.waitForTimeout(1500); }
    await r.click('#conn'); await r.click('#connpop [data-act=liveToggle]'); await r.waitForTimeout(1500); await r.click('#conn');   // follow the host's console
    await quiet(r); await r.waitForTimeout(4000); await shot(r, 'shared-editing-dark');

    /* 3. operator screens */
    const ic = await browser.newContext(devices['iPad Pro 11 landscape']); const ip = await ic.newPage();
    await ip.goto(`http://${IP}:${PORT}/`); await ip.waitForTimeout(3000); await shot(ip, 'operator-ipad');
    const pc = await browser.newContext(devices['iPhone 15']); const ph = await pc.newPage();
    await ph.goto(`http://${IP}:${PORT}/`); await ph.waitForTimeout(2500);
    const s2 = ph.locator('button', {hasText: 'Spot 2'}); if (await s2.count()){ await s2.first().click(); await ph.waitForTimeout(1000); }
    await shot(ph, 'operator-iphone');
    await Promise.all([hc, rc, ic, pc].map(c => c.close()));

    /* 4. the command line, typed for real and recorded */
    const vc = await browser.newContext({viewport: {width: 1280, height: 760}, colorScheme: 'light', recordVideo: {dir: TMP, size: {width: 1280, height: 760}}});
    const v = await vc.newPage(); await v.goto(APP_URL); await v.waitForTimeout(600); await quiet(v); await v.waitForTimeout(1200);
    const type = async (s, wait) => { await v.keyboard.type(s, {delay: 150}); await v.waitForTimeout(wait); };
    const key = async (k, wait) => { await v.keyboard.press(k); await v.waitForTimeout(wait); };
    await key('Backquote', 900);
    await type('Q 12', 500); await key('Enter', 1000);
    await type('a5i2', 900); await type(' W hol', 1100); await key('Tab', 1000); await key('Enter', 1600);   // Tab takes the suggestion
    await type('L DSR', 900); await key('Enter', 600); await key('Enter', 1600);                          // Enter ends the text, Enter again commits
    await type('a3i4', 1000); await key('Enter', 1600);
    await type('O', 900); await key('Enter', 2600);
    const video = await v.video().path(); await vc.close();
    ff('-ss', '1.0', '-i', video, '-vf', 'fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', path.join(OUT, 'spotongo-command-line.gif'));
  } finally {
    await browser.close(); helper.kill(); eos.close();
  }

  /* web-sized copies, same names every time */
  const jpg = (name, w, crop) => ff('-i', path.join(RAW, name + '.png'), '-vf', (crop ? 'crop=' + crop + ',' : '') + `scale='min(${w},iw)':-2:flags=lanczos`, '-q:v', '3', path.join(OUT, 'spotongo-' + name + '.jpg'));
  jpg('cue-sheet', 1600); jpg('shared-editing-dark', 1600); jpg('share-panel', 1600); jpg('filemaker-drop', 1600);
  jpg('operator-ipad', 1400); jpg('operator-iphone', 600);
  jpg('print-sheets', 1200, 'iw*0.59:ih*0.70:iw*0.21:ih*0.245');
  ff('-i', path.join(ROOT, 'desktop', 'build', 'icon.png'), '-vf', 'scale=256:256:flags=lanczos', path.join(OUT, 'spotongo-icon.png'));
  fs.rmSync(TMP, {recursive: true, force: true});
  console.log('Screenshots written to ' + path.relative(process.cwd(), OUT) + ':\n  ' + fs.readdirSync(OUT).join('\n  '));
})().catch(e => { console.error(e.message || e); process.exit(1); });
