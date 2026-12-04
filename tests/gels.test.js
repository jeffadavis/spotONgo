// node tests/gels.test.js : Rosco and Lee gel lookup.
// node tests/gels.test.js --write : rebuild the gel list in src/gels.js and src/app.html from src/gels.csv.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), at = p => path.join(root, p);

// src/gels.csv → "R01|Light Bastard Amber|FBB39A\n..."
const rows = fs.readFileSync(at('src/gels.csv'), 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(l => l.trim())
  .map(l => { const f = l.split(','); return [f[0].trim(), f.slice(1, -1).join(',').trim(), f.at(-1).trim().replace(/^#/, '').toUpperCase()]; });
rows.forEach(r => { assert(/^[RL]\d+$/.test(r[0]), 'bad gel number ' + r[0]); assert(!r[1].includes('|'), r[0]); assert(r[2] === '' || /^[0-9A-F]{6}$/.test(r[2]), 'bad hex for ' + r[0]); });
const data = JSON.stringify(rows.map(r => r.join('|')).join('\n'));
const DATA_RE = /\/\*GEL-DATA\*\/"(?:[^"\\]|\\.)*"\/\*END-GEL-DATA\*\//;
const withData = s => s.replace(DATA_RE, () => '/*GEL-DATA*/' + data + '/*END-GEL-DATA*/');

if (process.argv.includes('--write')){
  const core = withData(fs.readFileSync(at('src/gels.js'), 'utf8')); fs.writeFileSync(at('src/gels.js'), core);
  const app = fs.readFileSync(at('src/app.html'), 'utf8'), a = app.indexOf('var Gels = (function(){');
  assert(a > 0, 'src/app.html has no Gels block');
  const start = app.lastIndexOf('/* Rosco and Lee gel library.', a), end = app.indexOf('})();', a) + 5;
  fs.writeFileSync(at('src/app.html'), app.slice(0, start) + core.trim() + app.slice(end));
  console.log('wrote', rows.length, 'gels');
}

const core = fs.readFileSync(at('src/gels.js'), 'utf8');
assert(core.includes('/*GEL-DATA*/' + data + '/*END-GEL-DATA*/'), 'src/gels.js is out of date with src/gels.csv: run node tests/gels.test.js --write');
assert(fs.readFileSync(at('src/app.html'), 'utf8').includes(core.trim()), 'src/app.html does not contain the current src/gels.js block');
const Gels = new Function(core + '; return Gels;')();

assert.strictEqual(Gels.list.length, rows.length);
const code = t => (Gels.find(t) || {}).code || null;
// Rosco, any way it's typed
for (const t of ['R02', 'r2', 'R2', 'r 02', 'R-02', 'Rosco 2', 'rosco 02', 'Roscolux 2', '  R02  ', 'R02 Bastard Amber', 'r02 bastard amber']) assert.strictEqual(code(t), 'R02', t);
assert.deepStrictEqual(Gels.find('R02'), {code: 'R02', name: 'Bastard Amber', hex: '#ffd1ac'});
// Lee
for (const t of ['L201', 'l201', 'Lee 201', 'lee201', 'L 201', 'Lee #201']) assert.strictEqual(code(t), 'L201', t);
for (const t of ['L2', 'L002', 'Lee 2', 'L02']) assert.strictEqual(code(t), 'L002', t);
// names: unique ones alone, shared ones with the maker
assert.strictEqual(Gels.find('Full CT Blue').code, 'L201');
assert.strictEqual(code('Bastard Amber'), null);   // both makers have one
assert.strictEqual(code('Rosco Bastard Amber'), 'R02');
assert.strictEqual(code('lee bastard amber'), Gels.list.find(g => g.code[0] === 'L' && g.name === 'Bastard Amber').code);
// not gels
for (const t of ['', '1', '2+3', 'R', 'R9999', 'R02 Full CT Blue', 'R132.5', 'Red wash', 'Lavender pink', 'L201x', null, undefined]) assert.strictEqual(code(t), null, String(t));
// a gel with no color in the list keeps a blank hex
assert.deepStrictEqual(Gels.find('L770'), {code: 'L770', name: 'Burnt Yellow', hex: ''});
// every listed gel is found by its own number and by number + name
for (const g of Gels.list){ assert.strictEqual(Gels.find(g.code), g); assert.strictEqual(Gels.find(g.code + ' ' + g.name), g); }

console.log('gels: ok,', Gels.list.length, 'gels');
