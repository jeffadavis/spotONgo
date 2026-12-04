// node tests/filemaker.test.js : FileMaker Spot On import and export.
// Set SPOTON_FMP=/path/to/folder to also read real setup/characters/tracking .fmp12 files from that folder.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), assert = require('assert');
const root = path.join(__dirname, '..'), core = fs.readFileSync(path.join(root, 'src/filemaker.js'), 'utf8');
assert(fs.readFileSync(path.join(root, 'src/app.html'), 'utf8').includes(core), 'src/app.html does not contain the current src/filemaker.js block');
const FileMaker = new Function(core + '; return FileMaker;')();

let n = 0; const uid = () => 'id' + (n++);
const newSpot = i => ({id: uid(), name: 'Spot ' + i, operator: '', channel: '', location: '', type: '', note: '', permColor: '', frontFrame: '', diffusion: '', frames: ['', '', '', '', '', '']});
const newCue = (lq = '') => ({id: uid(), lq, label: '', page: '', scene: '', bookmark: false, callerNote: '', rehNote: '', rehTo: [], rehGiven: false, cells: {}});
const blankShow = () => ({meta: {}, spots: [newSpot(1), newSpot(2)], characters: [], scenes: [], actions: ['Pick Up', 'Fade Out'], sizes: [{code: 'HB', desc: ''}], recipients: ['ALD'], colors: [], cues: [newCue()]});
const env = {uid, blankShow, newSpot, newCue};
const enc = s => new TextEncoder().encode(s);
const plain = s => JSON.parse(JSON.stringify(s, (k, v) => k === 'id' ? undefined : v));
const cellsBySpot = s => s.cues.map(q => s.spots.map(p => q.cells[p.id] || null));

(async () => {
  // SCSU text, as FileMaker stores it: quote from a static window, a dynamic window, and an emoji
  assert.strictEqual(FileMaker.scsu(Uint8Array.from([0x4B, 0x49, 0x54, 0x05, 0x19, 0x53])), 'KIT’S');
  assert.strictEqual(FileMaker.scsu(Uint8Array.from([0x41, 0x20, 0x1B, 0x43, 0xE9])), 'A ⇩');
  assert.strictEqual(FileMaker.scsu(Uint8Array.from([0x0B, 0x61, 0xED, 0xC1])), '\u{1F6C1}');

  // a small show → three Merge files → back
  const s = blankShow();
  Object.assign(s.meta, {title: 'Test Show', venue: 'Main Stage', ld: 'Pat Lee', ald: 'Sam Roe'});
  Object.assign(s.spots[0], {operator: 'Ana', type: 'Lycian 1295', frames: ['R132', 'L151', '', '', '', '']});
  Object.assign(s.spots[1], {operator: 'Bo', location: 'Booth R', note: 'Line one\nline two'});
  s.characters = [{id: uid(), character: 'NELL', actor: 'Ana Ruiz', costume: 'Yellow "coat"', photo: ''}, {id: uid(), character: 'TOM', actor: 'Eli, Jr.', costume: '', photo: ''}];
  const q1 = newCue('1'), q2 = newCue('2'), q3 = newCue('2.5'), q4 = newCue('3');
  q1.scene = 'PROLOGUE'; q1.page = '4'; q1.fsq = '1'; q1.cells[s.spots[0].id] = {action: 'Pick Up', intensity: '50%', character: 'NELL', size: 'HB', note: 'Thru “scrim”'};
  q2.scene = 'PROLOGUE'; q2.fsq = '2'; q2.cells[s.spots[0].id] = {action: 'Fade Down', intensity: '30%'}; q2.rehNote = 'Late\non this'; q2.rehTo = ['Spot 1', 'ALD']; q2.bookmark = true;
  q3.scene = 'SONG'; q3.cells[s.spots[1].id] = {action: 'Pick Up', character: 'TOM', frame: '1+2'};
  q4.scene = 'SONG'; q4.fsq = '3'; q4.cells[s.spots[0].id] = {action: 'Fade Out', intensity: '0%'}; q4.rehGiven = true; q4.callerNote = 'Warn';
  s.cues = [q1, q2, q3, q4];
  s.scenes = ['ACT I', 'PROLOGUE']; s.songs = ['SONG']; s.actBreaks = ['ACT I'];
  const out = FileMaker.fromShow(s);
  assert(out.setup.startsWith('"Show Title","Venue"'), 'setup header');
  assert(out.tracking.includes('"Late\x0Bon this"'), 'returns in a field are vertical tabs');
  assert(out.tracking.includes('\r"2.1","2.5",'), 'a new cue is numbered between its neighbours');
  const found = [];
  for (const k of ['setup', 'characters', 'tracking', 'scenes']) found.push(...await FileMaker.readFile('Test Show ' + k + '.mer', enc(out[k])));
  assert.deepStrictEqual(found.map(t => t.kind), ['setup', 'characters', 'tracking', 'scenes']);
  const back = FileMaker.toShow(found, env);
  assert.deepStrictEqual(plain(back.meta), {title: 'Test Show', venue: 'Main Stage', ld: 'Pat Lee', ald: 'Sam Roe'});
  assert.deepStrictEqual(plain(back.spots), plain(s.spots).map(p => ({...p, frames: p.frames})));
  assert.deepStrictEqual(plain(back.characters), plain(s.characters));
  assert.deepStrictEqual(back.cues.map(q => [q.lq, q.fsq, q.scene, q.page, q.rehNote, q.rehTo, q.bookmark, q.rehGiven, q.callerNote]),
    [['1', '1', 'PROLOGUE', '4', '', [], false, false, ''], ['2', '2', 'PROLOGUE', '', 'Late\non this', ['Spot 1', 'ALD'], true, false, ''],
     ['2.5', '2.1', 'SONG', '', '', [], false, false, ''], ['3', '3', 'SONG', '', '', [], false, true, 'Warn']]);
  assert.deepStrictEqual(cellsBySpot(back), cellsBySpot(s));
  assert.deepStrictEqual(back.scenes, ['ACT I', 'PROLOGUE', 'SONG'], 'scene list order, then scenes only the cues use');
  assert.deepStrictEqual([back.songs, back.actBreaks], [['SONG'], ['ACT I']], 'Song? and Act Break? checkboxes');
  assert(back.actions.includes('Fade Down') && back.sizes.some(z => z.code === 'HB'));

  // Spot On repeats a spot's character while it is up: it comes in carried (greyed), and goes back out filled in
  const lines = out.tracking.split('\r'), f3 = lines[3].split('","'); f3[10] = 'NELL'; lines[3] = f3.join('","');   // cue 2.5: spot 1 is still up
  const back2 = FileMaker.toShow([found[0], found[1], ...await FileMaker.readFile('t.mer', enc(lines.join('\r')))], env);
  assert.strictEqual(back2.cues[2].cells[back2.spots[0].id], undefined, 'repeated character is carried, not typed');
  assert(FileMaker.fromShow(back2).tracking.split('\r')[3].split('","')[10] === 'NELL', 'carried character goes back to FileMaker');
  assert(FileMaker.fromShow(s).tracking.split('\r')[4].split('","')[10] === '', 'nothing carried once the spot is out');

  // show graphic: Spot On's Logo Small (else Logo Large) container field becomes the show graphic, and goes back out as a picture
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const jpg = 'data:image/jpeg;base64,/9j/4AAQ';
  const withLogo = rec => FileMaker.toShow([{kind: 'setup', columns: Object.keys(rec), records: [rec]}], env).meta.logo;
  assert.strictEqual(withLogo({'Show Title': 'L', 'Logo Large': jpg, 'Logo Small': png}), png, 'Logo Small is the show graphic');
  assert.strictEqual(withLogo({'Show Title': 'L', 'Logo Large': jpg}), jpg, 'Logo Large when there is no Logo Small');
  assert.strictEqual(withLogo({'Show Title': 'L', 'Logo Small': '1B6880'}), undefined, 'a container that is not a picture is left out');
  assert.strictEqual(FileMaker.fromShow({...s, meta: {...s.meta, logo: png}}).logo, png, 'export hands back the show graphic');
  assert.strictEqual(out.logo, '', 'no show graphic, no picture file');
  assert(!out.setup.includes('Logo'), 'Merge files leave the logo fields alone');

  // .csv with no field names: Spot On's own field order, picked by column count
  const csvRow = (k, vals) => { const cols = { characters: 6, setup: 67, tracking: 160 }[k], r = Array(cols).fill(''); for (const [i, v] of Object.entries(vals)) r[i] = v; return r.map(v => '"' + v + '"').join(','); };
  const plainCsv = [
    ...await FileMaker.readFile('character.csv', enc(csvRow('characters', {0: 'ANA RUIZ', 1: 'NELL', 3: '1'}) + '\r\n')),
    ...await FileMaker.readFile('setup.csv', enc(csvRow('setup', {7: 'CSV Show', 63: '1'}) + '\r\n')),
    ...await FileMaker.readFile('tracking.csv', enc(csvRow('tracking', {0: '1', 1: '12', 2: 'ACT 1', 21: 'Pick Up', 25: 'NELL', 45: '40%'}) + '\r\n'))];
  assert.deepStrictEqual(plainCsv.map(t => t.kind), ['characters', 'setup', 'tracking']);
  const fromCsv = FileMaker.toShow(plainCsv, env);
  assert.strictEqual(fromCsv.meta.title, 'CSV Show');
  assert.strictEqual(fromCsv.spots.length, 1);
  assert.deepStrictEqual(plain(fromCsv.cues[0].cells[fromCsv.spots[0].id]), {action: 'Pick Up', character: 'NELL', intensity: '40%'});
  await assert.rejects(FileMaker.readFile('other.csv', enc('"a","b","c"\r\n')), /not a Spot On table/);

  // Excel export with field names in the first row
  const xlsx = makeXlsx([['Character Name', 'Actor Name', 'Sort Number'], ['TOM', 'Eli & Co', 2], ['NELL', 'Ana', 1]]);
  const xt = await FileMaker.readFile('characters.xlsx', xlsx);
  assert.strictEqual(xt[0].kind, 'characters');
  assert.deepStrictEqual(FileMaker.toShow(xt, env).characters.map(c => [c.character, c.actor]), [['NELL', 'Ana'], ['TOM', 'Eli & Co']]);

  // real Spot On files, when given
  const dir = process.env.SPOTON_FMP;
  if (dir){
    const files = fs.readdirSync(dir).filter(f => /\.(fmp12|mer|csv|xlsx)$/i.test(f)), all = [];
    for (const f of files) all.push(...await FileMaker.readFile(f, fs.readFileSync(path.join(dir, f))));
    const real = FileMaker.toShow(all, env);
    console.log(`  ${dir}: ${real.meta.title || '(no title)'}, ${real.spots.length} spots, ${real.characters.length} characters, ${real.cues.length} cues${real.meta.logo ? ', show graphic ' + Math.round(real.meta.logo.length * 3 / 4 / 1024) + ' KB' : ''}`);
    const again = FileMaker.toShow(await Promise.all(Object.entries(FileMaker.fromShow(real)).filter(([k]) => k !== 'dropped' && k !== 'logo').map(([k, t]) => FileMaker.readFile(k + '.mer', enc(t)))).then(l => l.flat()), env);
    assert.deepStrictEqual(cellsBySpot(again).map(r => r.map(c => c && plain(c))), cellsBySpot(real).map(r => r.map(c => c && plain(c))), 'real show survives export and import');
  }
  console.log('filemaker tests passed');
})().catch(e => { console.error(e); process.exit(1); });

function makeXlsx(rows){   // minimal workbook: inline strings and numbers in sheet1
  const col = i => String.fromCharCode(65 + i), x = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const sheet = '<?xml version="1.0"?><worksheet><sheetData>' + rows.map((r, i) => `<row r="${i + 1}">` + r.map((v, j) => typeof v === 'number'
    ? `<c r="${col(j)}${i + 1}"><v>${v}</v></c>` : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t>${x(v)}</t></is></c>`).join('') + '</row>').join('') + '</sheetData></worksheet>';
  const files = [['xl/worksheets/sheet1.xml', Buffer.from(sheet)]], local = [], central = []; let off = 0;
  for (const [name, data] of files){
    const z = zlib.deflateRawSync(data), nm = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, nm, z); central.push(c, nm); off += 30 + nm.length + z.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...local, cd, e]));
}
