/* FileMaker "Spot On" import and export. Shared by the app (pasted in verbatim) and tests/filemaker.test.js.
   Reads FileMaker database files (.fmp12) directly, or FileMaker exports with field names (Merge .mer, Excel .xlsx,
   or a .csv/.tab whose first row is field names). Writes four Merge files that FileMaker's Import Records
   lines up with the Spot On setup, characters, tracking and scene list tables by field name. */
var FileMaker = (function(){
  'use strict';
  var SPOTS = 4;   // Spot On has four spots
  var CELL = [['action','Action'],['character','Character'],['location','Location'],['frame','Frame'],['size','Size'],['time','Time'],['intensity','Intensity'],['note','Description']];
  var SHOW = [['title','Show Title'],['venue','Venue'],['ld','Lighting Designer'],['ald','Assistant LD'],['associateLd','Associate LD'],['programmer','Programmer'],['prodElec','Production Electrician'],['headFront','Head Front Lt'],['producer','Producer']];
  var LOGO = ['Logo Small','Logo Large'];   // container fields: read from .fmp12 files; Merge files cannot carry pictures
  var SPOT = [['operator','Op Name'],['location','Location'],['type','Type'],['note','Note']];
  /* Spot On's field order, as File › Export Records writes it with Export All (container fields are left out).
     Used for .csv and .tab exports, which carry no field names. */
  var ORDER = {
    setup: "Assistant LD|Associate LD|Head Front Lt|Lighting Designer|Producer|Production Electrician|Programmer|Show Title|Venue|S1Dif|S1FrontFrame|S2Dif|S2FrontFrame|S3Dif|S3FrontFrame|S4Dif|S4FrontFrame|S1 Perm Color|S1Col1|S1Col2|S1Col3|S1Col4|S1Col5|S1Col6|S2 Perm Color|S2Col1|S2Col2|S2Col3|S2Col4|S2Col5|S2Col6|S3 Perm Color|S3Col1|S3Col2|S3Col3|S3Col4|S3Col5|S3Col6|S4 Perm Color|S4Col1|S4Col2|S4Col3|S4Col4|S4Col5|S4Col6|Spot 1 Location|Spot 1 Note|Spot 1 Op Name|Spot 1 Type|Spot 2 Location|Spot 2 Note|Spot 2 Op Name|Spot 2 Type|Spot 3 Location|Spot 3 Note|Spot 3 Op Name|Spot 3 Type|Spot 4 Location|Spot 4 Note|Spot 4 Op Name|Spot 4 Type|Calller Highlight Border Checkbox|Calller Highlight Full Checkbox|Number of Spots|Assistant LD Print|Associate LD Print|Lighting Designer Print",
    characters: "Actor Name|Character Name|Costume Notes|Sort Number|Spaces Sort|Current Record ID",
    scenes: "SceneLabel|Show ID|Current Record ID|Sort#|Song?|Spaces Sort|Insert Scene Calc 1|Insert Scene Calc 2|Act Break?",
    tracking: "FS Q#|LQ#|SceneSong|SceneSongJump|SceneSong Range New Storage|SceneSong Range Storage Ref #|Jump to Q Storage|Caller Notes|Reh Note|Reh Note Exists|Reh Note Given|Reh Note Recipient|Recipient Jump|Bookmark|Last Save Time|Last Save Date|Page#|Swap A|Swap B|Swap Range Storage Ref #|Current Record ID|S1Action|S2Action|S3Action|S4Action|S1Character|S2Character|S3Character|S4Character|S1Location|S2Location|S3Location|S4Location|S1Frame|S2Frame|S3Frame|S4Frame|S1Size|S2Size|S3Size|S4Size|S1Time|S2Time|S3Time|S4Time|S1Intensity|S2Intensity|S3Intensity|S4Intensity|S1Description|S2Description|S3Description|S4Description|S1 Ignore|S2 Ignore|S3 Ignore|S4 Ignore|S1 Ignore Check|S2 Ignore Check|S3 Ignore Check|S4 Ignore Check|S1 Color Alert Check|S2 Color Alert Check|S3 Color Alert Check|S4 Color Alert Check|Spot 1 Edit|Spot 2 Edit|Spot 3 Edit|Spot 4 Edit|LQ # Storage|Page # Storage|Action Storage|Character Storage|Location Storage|Frame Storage|Intenstiy Storage|Description Storage|Time Storage|Size Storage|Action Storage 2|Character Storage 2|Location Storage 2|Frame Storage 2|Intenstiy Storage 2|Description Storage 2|Time Storage 2|Size Storage 2|Track Color Storage|Insert Q Calc 1|Insert Q Calc 2|Insert Q Calc Result|Total # of Cues|Spot 1 Caller Alert Check|Spot 2 Caller Alert Check|Spot 3 Caller Alert Check|Spot 4 Caller Alert Check|All Q Action Storage S1|All Q Character Storage S1|All Q Location Storage S1|All Q Frame Storage S1|All Q Intenstiy Storage S1|All Q Description Storage S1|All Q Time Storage S1|All Q Size Storage S1|All Q Action Storage S2|All Q Character Storage S2|All Q Location Storage S2|All Q Frame Storage S2|All Q Intenstiy Storage S2|All Q Description Storage S2|All Q Time Storage S2|All Q Size Storage S2|All Q Action Storage S3|All Q Character Storage S3|All Q Location Storage S3|All Q Frame Storage S3|All Q Intenstiy Storage S3|All Q Description Storage S3|All Q Time Storage S3|All Q Size Storage S3|All Q Action Storage S4|All Q Character Storage S4|All Q Location Storage S4|All Q Frame Storage S4|All Q Intenstiy Storage S4|All Q Description Storage S4|All Q Time Storage S4|All Q Size Storage S4|Spot 1 Note Alert|Spot 2 Note Alert|Spot 3 Note Alert|Spot 4 Note Alert|Ignore Cue Check|S1 Page Break|S1thru2 Page Break|S1thru3 Page Break|S1thru4 Page Break|S2 Page Break|S3 Page Break|S4 Page Break|Color Alert Storage|Color Alert Storage 2|Ignore Check Storage|Ignore Check Storage 2|Ignore Storage|Ignore Storage 2|S1 PgBrk View|S1thru2 PgBrk View|S1thru3 PgBrk View|S1thru4 PgBrk View|S2 PgBrk View|S3 PgBrk View|S4 PgBrk View|S1 PgBrk Sort|S1thru2 PgBrk Sort|S1thru3 PgBrk Sort|S1thru4 PgBrk Sort|S2 PgBrk Sort|S3 PgBrk Sort|S4 PgBrk Sort"
  };

  /* ---------- SCSU, the Unicode compression FileMaker uses for text (unicode.org/reports/tr6) ---------- */
  var STATIC = [0x0000,0x0080,0x0100,0x0300,0x2000,0x2080,0x2100,0x3000];
  function winOffset(x){
    if (x >= 0x01 && x <= 0x67) return x * 0x80;
    if (x >= 0x68 && x <= 0xA7) return x * 0x80 + 0xAC00;
    return {0xF9:0x00C0, 0xFA:0x0250, 0xFB:0x0370, 0xFC:0x0530, 0xFD:0x3040, 0xFE:0x30A0, 0xFF:0xFF60}[x] || 0;
  }
  function scsu(b){
    var dyn = [0x0080,0x00C0,0x0400,0x0600,0x0900,0x3040,0x30A0,0xFF00], w = 0, uni = false, out = [], i = 0, n = b.length;
    function cp(c){ if (c >= 0 && c <= 0x10FFFF) out.push(String.fromCodePoint(c)); }   // binary values must not throw
    while (i < n){
      var c = b[i++];
      if (!uni){
        if (c >= 0x80) cp(dyn[w] + c - 0x80);
        else if (c >= 0x20 || c === 0 || c === 9 || c === 10 || c === 13) cp(c);
        else if (c >= 0x01 && c <= 0x08){ var q = b[i++]; cp(q < 0x80 ? STATIC[c-1] + q : dyn[c-1] + q - 0x80); }
        else if (c === 0x0B){ var h = b[i++], l = b[i++]; w = h >> 5; dyn[w] = 0x10000 + ((((h & 0x1F) << 8) | l) << 7); }
        else if (c === 0x0E){ if (i + 1 < n) out.push(String.fromCharCode((b[i] << 8) | b[i+1])); i += 2; }
        else if (c === 0x0F) uni = true;
        else if (c >= 0x10 && c <= 0x17) w = c - 0x10;
        else if (c >= 0x18 && c <= 0x1F){ w = c - 0x18; dyn[w] = winOffset(b[i++]); }
        else cp(c);   // 0x0C and other controls: keep as is
      } else {
        if (c >= 0xE0 && c <= 0xE7){ w = c - 0xE0; uni = false; }
        else if (c >= 0xE8 && c <= 0xEF){ w = c - 0xE8; dyn[w] = winOffset(b[i++]); uni = false; }
        else if (c === 0xF0){ if (i + 1 < n) out.push(String.fromCharCode((b[i] << 8) | b[i+1])); i += 2; }
        else if (c === 0xF1){ var h2 = b[i++], l2 = b[i++]; w = h2 >> 5; dyn[w] = 0x10000 + ((((h2 & 0x1F) << 8) | l2) << 7); uni = false; }
        else { if (i < n) out.push(String.fromCharCode((c << 8) | b[i])); i++; }
      }
    }
    return out.join('');
  }

  /* ---------- .fmp12: 4 KB sectors of path/key/value chunks; text is XOR 0x5A then SCSU ---------- */
  var MAGIC = [0x00,0x01,0x00,0x00,0x00,0x02,0x00,0x01,0x00,0x05,0x00,0x02,0x00,0x02,0xC0];
  function isFmp(u){ for (var i = 0; i < MAGIC.length; i++) if (u[i] !== MAGIC[i]) return false; return u[15] === 0x48 && u[16] === 0x42 && u[17] === 0x41 && u[18] === 0x4D; }
  function pint(u, a, len){
    if (len === 1) return u[a] & 0x7F;
    if (len === 2) return 128 + (((u[a] & 0x7F) << 8) | u[a+1]);
    return 128 + ((u[a+1] << 8) | u[a+2]);
  }
  function chunks(p, emit){   // decode one sector's payload; emit(path, kind, key, start, end)
    var path = [], i = 0, n = p.length, be = function(a){ return (p[a] << 8) | p[a+1]; };
    while (i < n){
      var c = p[i], pop = c >= 0xC0; if (pop) c &= 0x3F;
      if (!pop && (c === 0x80 || c === 0x88)){ i++; continue; }
      var N, K;
      switch (true){
        case c === 0x00: i += 2; break;
        case c === 0x01: emit(path, 'kv', p[i+1], i+2, i+3); i += 3; break;
        case c >= 0x02 && c <= 0x05: N = 2*(c-1); emit(path, 'kv', p[i+1], i+2, i+2+N); i += 2+N; break;
        case c === 0x06: N = p[i+2]; emit(path, 'kv', p[i+1], i+3, i+3+N); i += 3+N; break;
        case c === 0x07: N = be(i+2); emit(path, 'kv', p[i+1], i+4, i+4+N); i += 4+N; break;
        case c === 0x08: i += 3; break;
        case c === 0x09: emit(path, 'kv', pint(p, i+1, 2), i+3, i+4); i += 4; break;
        case c >= 0x0A && c <= 0x0D: N = 2*(c-9); emit(path, 'kv', pint(p, i+1, 2), i+3, i+3+N); i += 3+N; break;
        case c === 0x0E:
          if (p[i+1] === 0xFF){ i += 7; break; }
          N = p[i+3]; emit(path, 'kv', pint(p, i+1, 2), i+4, i+4+N); i += 4+N; break;
        case c === 0x0F: N = be(i+3); emit(path, 'kv', pint(p, i+1, 2), i+5, i+5+N); i += 5+N; break;
        case c === 0x10 || c === 0x11: i += 4 + (c-0x10); break;
        case c >= 0x12 && c <= 0x15: i += 2 + 2*(c-0x10); break;
        case c === 0x16: N = p[i+4]; i += 5+N; break;
        case c === 0x17: N = be(i+4); i += 6+N; break;
        case c === 0x18 || c === 0x23: N = p[i+1]; i += 2+N; break;
        case c === 0x19: N = p[i+1]; i += 3+N; break;
        case c >= 0x1A && c <= 0x1D: N = p[i+1]; i += 2+N+2*(c-0x19); break;
        case c === 0x1E: K = p[i+1]; N = p[i+2+K]; i += 3+K+N; break;
        case c === 0x1F: K = p[i+1]; N = be(i+2+K); i += 4+K+N; break;
        case c === 0x20:
          if (p[i+1] === 0xFE){ path.push(-1); i += 10; } else { path.push(p[i+1]); i += 2; } break;
        case c === 0x28: path.push(pint(p, i+1, 2)); i += 3; break;
        case c === 0x30: path.push(pint(p, i+1, 3)); i += 4; break;
        case c === 0x38: N = p[i+1]; path.push(-1); i += 2+N; break;
        case c === 0x3D || c === 0x40: path.pop(); i++; continue;
        default: return false;   // unknown code: skip the rest of this sector
      }
      if (pop) path.pop();
    }
    return true;
  }
  function readFmp(u){
    if (u[19] === 0x65) throw new Error('This FileMaker file is encrypted. Open it in FileMaker and use File › Export Records instead.');
    if (u[19] !== 0x37) throw new Error('Not a FileMaker 12 or later file. Open it in FileMaker and use File › Export Records instead.');
    var S = 4096, ns = Math.floor(u.length / S), start = 0, s;
    for (s = 1; s < ns && !start; s++){ var o = s*S, prev = (u[o+4]<<24|u[o+5]<<16|u[o+6]<<8|u[o+7])>>>0, lvl = (u[o+12]<<8)|u[o+13]; if (!u[o] && lvl === 0 && prev === 0) start = s; }
    var tables = {}, cols = {}, rows = {}, longs = {}, globals = {}, streams = {}, conts = {}, seen = {};
    var get = function(m, k){ return m[k] || (m[k] = {}); };
    var bytesOf = function(p, a, z){ var r = new Uint8Array(z - a); for (var k = 0; k < r.length; k++) r[k] = p[a+k] ^ 0x5A; return r; };
    var contRef = function(b){   // a picture stored in the file: hex stream number, then 1B 68 80
      var n = b.length; if (n < 4 || b[n-3] !== 0x1B || b[n-2] !== 0x68 || b[n-1] !== 0x80) return null;
      var h = ''; for (var k = 0; k < n - 3; k++){ var ch = String.fromCharCode(b[k]); if (!/[0-9A-Fa-f]/.test(ch)) return null; h += ch; }
      return parseInt(h, 16); };
    for (s = start; s && s < ns && !seen[s]; ){
      seen[s] = 1; var off = s*S, pay = u.subarray(off + 20, off + S);
      chunks(pay, function(path, kind, key, a, z){
        var t = path[0], L = path.length;
        if (t === 3 && L === 4 && path[1] === 16 && path[2] === 5 && key === 16) tables[path[3]] = scsu(bytesOf(pay, a, z));
        else if (t >= 128){
          if (L === 4 && path[1] === 3 && path[2] === 5 && key === 16) get(cols, t)[path[3]] = scsu(bytesOf(pay, a, z));
          else if (L === 3 && path[1] === 5){ var b = bytesOf(pay, a, z), ref = contRef(b); get(get(rows, t), path[2])[key] = scsu(b); if (ref != null) get(get(conts, t), path[2])[key] = ref; }
          else if (L === 4 && path[1] === 5 && key !== 0) get(get(get(longs, t), path[2]), path[3])[key] = bytesOf(pay, a, z);
          else if (L === 2 && path[1] === 8) get(globals, t)[key] = scsu(bytesOf(pay, a, z));   // global fields (Spot On's setup in the one-file version)
          else if (L === 3 && path[1] === 8 && key !== 0) get(get(get(longs, t), 'g'), path[2])[key] = bytesOf(pay, a, z);
          else if (L === 5 && path[1] === 31 && path[2] === 5 && key > 0) get(get(streams, t), path[3])[key] = pay.slice(a, z);   // picture data, not encoded
        }
      });
      s = (u[off+8]<<24|u[off+9]<<16|u[off+10]<<8|u[off+11])>>>0;
    }
    for (var t in longs) for (var r in longs[t]) for (var c in longs[t][r]){
      var parts = longs[t][r][c], ks = Object.keys(parts).map(Number).sort(function(a,b){ return a-b; }), len = 0, k;
      for (k = 0; k < ks.length; k++) len += parts[ks[k]].length;
      var all = new Uint8Array(len), at = 0; for (k = 0; k < ks.length; k++){ all.set(parts[ks[k]], at); at += parts[ks[k]].length; }
      if (r === 'g') get(globals, t)[c] = scsu(all); else get(get(rows, t), r)[c] = scsu(all);
      var lr = contRef(all); if (lr != null){ if (r === 'g') get(get(conts, t), 'g')[c] = lr; else get(get(conts, t), r)[c] = lr; }
    }
    var pic = function(t, id){   // stream → data: URL
      var parts = (streams[t] || {})[id]; if (!parts) return null;
      var ks = Object.keys(parts).map(Number).sort(function(a,b){ return a-b; }), bin = '';
      ks.forEach(function(k){ var p = parts[k]; for (var j = 0; j < p.length; j += 8192) bin += String.fromCharCode.apply(null, p.subarray(j, j + 8192)); });
      var mime = bin.slice(0, 4) === '\x89PNG' ? 'image/png' : bin.slice(0, 2) === '\xFF\xD8' ? 'image/jpeg' : bin.slice(0, 3) === 'GIF' ? 'image/gif' : '';
      return mime ? 'data:' + mime + ';base64,' + btoa(bin) : null; };
    for (var ct in conts) for (var cr in conts[ct]){
      if (cr === 'g'){ for (var gc in conts[ct].g){ var gu = pic(ct, conts[ct].g[gc]); if (gu) get(globals, ct)[gc] = gu; } continue; }
      for (var cc in conts[ct][cr]){ var u2 = pic(ct, conts[ct][cr][cc]); if (u2) get(get(rows, ct), cr)[cc] = u2; } }
    var ids = Object.keys(cols).map(Number).sort(function(a,b){ return a-b; });
    return ids.map(function(t){
      var cn = cols[t], cid = Object.keys(cn).map(Number).sort(function(a,b){ return a-b; });
      var recs = Object.keys(rows[t] || {}).map(Number).sort(function(a,b){ return a-b; }).map(function(r){
        var rec = {}, v = rows[t][r]; cid.forEach(function(c){ if (v[c] != null) rec[cn[c]] = v[c]; }); return rec; });
      if (globals[t]){   // global values hold for every record; with no records they are the record
        if (!recs.length) recs.push({});
        recs.forEach(function(rec){ cid.forEach(function(c){ if (globals[t][c] != null && rec[cn[c]] == null) rec[cn[c]] = globals[t][c]; }); });
      }
      return {name: tables[t] || ('Table ' + t), columns: cid.map(function(c){ return cn[c]; }), records: recs};
    });
  }

  /* ---------- text exports: Merge (.mer), or .csv/.tab with field names in the first row ---------- */
  function decodeText(u){
    var s; try { s = new TextDecoder('utf-8', {fatal: true}).decode(u); } catch (e){ s = new TextDecoder('windows-1252').decode(u); }
    return s.replace(/^﻿/, '');
  }
  function splitRows(s, sep){
    var rows = [], row = [], f = '', q = false, i = 0, n = s.length;
    for (; i < n; i++){
      var ch = s[i];
      if (q){ if (ch === '"'){ if (s[i+1] === '"'){ f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"' && f === '') q = true;
      else if (ch === sep){ row.push(f); f = ''; }
      else if (ch === '\r' || ch === '\n'){ if (ch === '\r' && s[i+1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f !== '' || row.length){ row.push(f); rows.push(row); }
    return rows.filter(function(r){ return r.length > 1 || r[0] !== ''; });
  }
  function readText(u, name){
    var s = decodeText(u), first = s.split(/\r\n|\r|\n/, 1)[0] || '', count = function(ch){ return first.split(ch).length - 1; };
    var sep = /\.tab$/i.test(name) || count('\t') > Math.max(count(','), count(';')) ? '\t' : count(';') > count(',') ? ';' : ',';
    return tableFrom(splitRows(s, sep), name);
  }
  function tableFrom(rows, name){
    var head = (rows[0] || []).map(function(h){ return String(h).trim(); });
    if (kindOf(head)) rows = rows.slice(1);
    else {   // no field names: match Spot On's own field order by the number of columns, then by the file name
      var w = rows.reduce(function(m, r){ return Math.max(m, r.length); }, 0), base = String(name || '').toLowerCase();
      var fits = Object.keys(ORDER).filter(function(k){ return ORDER[k].split('|').length === w; });
      var k = fits.length > 1 ? fits.filter(function(f){ return base.indexOf(f.slice(0, 5)) >= 0; })[0] : fits[0];
      if (!k) throw new Error(name + ' has no field names and ' + w + ' columns, which is not a Spot On table. In FileMaker, export it as Merge (.mer) or Excel instead.');
      head = ORDER[k].split('|');
    }
    var recs = rows.map(function(r){ var o = {}; head.forEach(function(h, j){ if (h && r[j] != null && r[j] !== '') o[h] = String(r[j]).replace(/\x0B/g, '\n'); }); return o; });
    return [{name: String(name || '').replace(/\.[^.]*$/, ''), columns: head, records: recs}];
  }

  /* ---------- Excel (.xlsx): first sheet, first row is field names ---------- */
  function xmlText(s){ return s.replace(/&(lt|gt|amp|quot|apos|#x[0-9a-f]+|#\d+);/gi, function(m, e){
    var k = e.toLowerCase(); return k === 'lt' ? '<' : k === 'gt' ? '>' : k === 'amp' ? '&' : k === 'quot' ? '"' : k === 'apos' ? "'" : String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1)); }); }
  async function unzip(u, want){
    var dv = new DataView(u.buffer, u.byteOffset, u.byteLength), e = u.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This Excel file looks damaged.');
    var cnt = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true), out = {};
    for (var k = 0; k < cnt; k++){
      var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      var nm = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (!want(nm)) continue;
      var d0 = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = u.subarray(d0, d0 + csize);
      if (method === 0) out[nm] = new TextDecoder().decode(raw);
      else { var ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')); out[nm] = await new Response(ds).text(); }
    }
    return out;
  }
  async function readXlsx(u, name){
    var z = await unzip(u, function(n){ return n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n); });
    var sheet = Object.keys(z).filter(function(n){ return /sheet\d+\.xml$/.test(n); }).sort()[0];
    if (!sheet) throw new Error('No worksheet found in this Excel file.');
    var shared = []; (z['xl/sharedStrings.xml'] || '').replace(/<si>([\s\S]*?)<\/si>/g, function(m, si){
      var t = ''; si.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, function(m2, x){ t += xmlText(x); return m2; }); shared.push(t); return m; });
    var rows = [];
    z[sheet].replace(/<row[^>]*>([\s\S]*?)<\/row>/g, function(m, body){
      var r = [];
      body.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, function(m2, attrs, inner){
        var ref = /\br="([A-Z]+)\d+"/.exec(attrs), t = /\bt="(\w+)"/.exec(attrs), col = 0, v = '';
        if (ref) for (var j = 0; j < ref[1].length; j++) col = col * 26 + ref[1].charCodeAt(j) - 64; else col = r.length + 1;
        inner = inner || '';
        if (t && t[1] === 's'){ var vi = /<v>([\s\S]*?)<\/v>/.exec(inner); v = vi ? shared[+vi[1]] || '' : ''; }
        else if (t && t[1] === 'inlineStr'){ inner.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, function(m3, x){ v += xmlText(x); return m3; }); }
        else { var vv = /<v>([\s\S]*?)<\/v>/.exec(inner); v = vv ? xmlText(vv[1]) : ''; }
        while (r.length < col - 1) r.push(''); r[col - 1] = v; return m2; });
      rows.push(r); return m; });
    return tableFrom(rows, name);
  }

  /* ---------- read any file: returns [{name, columns, records, kind}] ---------- */
  async function readFile(name, bytes){
    var u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), list;
    if (isFmp(u)) list = readFmp(u);
    else if (u[0] === 0x50 && u[1] === 0x4B && u[2] === 3 && u[3] === 4) list = await readXlsx(u, name);
    else if (/\.(fp7|fp5|fp3)$/i.test(name)) throw new Error('Older FileMaker files cannot be read directly. Open it in FileMaker and use File › Export Records.');
    else list = readText(u, name);
    list.forEach(function(t){ t.file = name; t.kind = kindOf(t.columns); });
    return list;
  }
  function kindOf(cols){
    var has = function(c){ return cols.indexOf(c) >= 0; };
    if (has('FS Q#') || has('S1Action') || has('LQ#')) return 'tracking';
    if (has('SceneLabel')) return 'scenes';
    if (has('Character Name')) return 'characters';
    if (has('Show Title') || has('Spot 1 Op Name') || has('S1Col1')) return 'setup';
    return null;
  }

  /* walk one spot's cues the way the cue sheet tracks them: fn(cue, cell, character carried in while the spot is up) */
  var isOff = function(c){ return /^(fade out|bump out|iris\/fade out|up & out)$/i.test(String(c.action || '').trim()) || /^0\s*%?$/.test(String(c.intensity || '').trim()); };
  function track(cues, id, fn){
    var ch = '', lit = false;
    cues.forEach(function(q){
      var c = q.cells[id], d = c || {}, off = isOff(d);
      fn(q, c, lit ? ch : '');
      if (d.character) ch = d.character;
      if (d.action && String(d.action).trim()) lit = !off; else if (off) lit = false;
      if (!lit) ch = '';
    });
  }

  /* ---------- Spot On tables → spotONgo show. env supplies the app's constructors. ---------- */
  var line = function(v){ return String(v == null ? '' : v).replace(/\/\s*[\r\n\x0B]+\s*/g, '/').replace(/\s*[\r\n\x0B]+\s*/g, ' ').trim(); };
  var para = function(v){ return String(v == null ? '' : v).replace(/\r\n?|\x0B/g, '\n').trim(); };
  var yes = function(v){ v = line(v).toLowerCase(); return !!v && v !== '0' && v !== 'no' && v !== 'false'; };
  var num = function(v){ var n = parseFloat(String(v || '').replace(/[^\d.\-]/g, '')); return isNaN(n) ? null : n; };
  function toShow(found, env){
    var pick = function(k){ for (var i = 0; i < found.length; i++) if (found[i].kind === k) return found[i]; return null; };
    var setupT = pick('setup'), charT = pick('characters'), trackT = pick('tracking'), sceneT = pick('scenes'), s = env.blankShow(), i, n;
    var su = (setupT && setupT.records[0]) || {};
    SHOW.forEach(function(f){ if (su[f[1]] != null) s.meta[f[0]] = line(su[f[1]]); });
    // the show graphic: Spot On's setup has Logo Small (printed on its sheets) and Logo Large container fields
    var logo = LOGO.map(function(f){ return String(su[f] || ''); }).filter(function(v){ return /^data:image\//.test(v); })[0];
    if (logo) s.meta.logo = logo;
    var tr = trackT ? trackT.records : [];
    var used = function(n){ var k = 'S' + n; return ['Op Name','Location','Type','Note'].some(function(f){ return line(su['Spot ' + n + ' ' + f]); })
      || tr.some(function(r){ return CELL.some(function(c){ return line(r[k + c[1]]); }); }); };
    var count = Math.min(SPOTS, Math.max(1, num(su['Number of Spots']) || 0));
    for (n = SPOTS; n > count; n--) if (used(n)){ count = n; break; }
    s.spots = [];
    for (n = 1; n <= count; n++){
      var sp = env.newSpot(n);
      SPOT.forEach(function(f){ sp[f[0]] = f[0] === 'note' ? para(su['Spot ' + n + ' ' + f[1]]) : line(su['Spot ' + n + ' ' + f[1]]); });
      sp.permColor = line(su['S' + n + ' Perm Color']); sp.frontFrame = line(su['S' + n + 'FrontFrame']); sp.diffusion = line(su['S' + n + 'Dif']);
      sp.frames = [1,2,3,4,5,6].map(function(j){ return line(su['S' + n + 'Col' + j]); });
      s.spots.push(sp);
    }
    if (charT) s.characters = charT.records.map(function(r, j){ return {r: r, j: j}; })
      .sort(function(a, b){ var x = num(a.r['Sort Number']), y = num(b.r['Sort Number']); return (x == null ? 1e9 : x) - (y == null ? 1e9 : y) || a.j - b.j; })
      .map(function(e){ var ph = String(e.r['Actor Pix'] || ''); return {id: env.uid(), character: line(e.r['Character Name']).toUpperCase(), actor: line(e.r['Actor Name']), costume: para(e.r['Costume Notes']), photo: /^data:image\//.test(ph) ? ph : ''}; })
      .filter(function(c){ return c.character || c.actor; });
    var order = tr.map(function(r, j){ return {r: r, j: j, n: num(r['FS Q#'])}; });
    order.sort(function(a, b){ return (a.n == null || b.n == null) ? a.j - b.j : a.n - b.n || a.j - b.j; });
    s.cues = order.map(function(e){
      var r = e.r, q = env.newCue(line(r['LQ#']));
      q.page = line(r['Page#']); q.scene = line(r['SceneSong']); q.callerNote = para(r['Caller Notes']); q.rehNote = para(r['Reh Note']);
      q.rehTo = String(r['Reh Note Recipient'] || '').split(/[\r\n\x0B,]+/).map(line).filter(Boolean);   // Spot On's list has "Spot 1, Spot 2" 
      q.rehGiven = yes(r['Reh Note Given']); q.bookmark = yes(r['Bookmark']);
      if (line(r['FS Q#'])) q.fsq = line(r['FS Q#']);
      s.spots.forEach(function(sp, j){ var c = {}, any = false;
        CELL.forEach(function(f){ var v = f[0] === 'note' ? line(r['S' + (j+1) + f[1]]) : line(r['S' + (j+1) + f[1]]); if (v){ c[f[0]] = v; any = true; } });
        if (any) q.cells[sp.id] = c; });
      return q;
    });
    // Spot On repeats a spot's character on every row while it is up; spotONgo carries it forward and shows it greyed
    s.spots.forEach(function(sp){ track(s.cues, sp.id, function(q, c, ch){
      if (c && !c.action && c.character && ch && c.character.toUpperCase() === ch.toUpperCase()){ delete c.character; if (!Object.keys(c).length) delete q.cells[sp.id]; } }); });
    if (!s.cues.length) s.cues.push(env.newCue());
    var add = function(list, v){ if (v && list.indexOf(v) < 0) list.push(v); };
    // the SceneList file holds the scenes in show order, with Song? and Act Break? checkboxes; then any other scene the cues use
    var scenes = [], songs = [], acts = [];
    if (sceneT) sceneT.records.map(function(r, j){ return {r: r, j: j, n: num(r['Sort#'])}; })
      .sort(function(a, b){ return (a.n == null ? 1e9 : a.n) - (b.n == null ? 1e9 : b.n) || a.j - b.j; })
      .forEach(function(e){ var v = line(e.r['SceneLabel']); if (!v) return; add(scenes, v); if (line(e.r['Song?'])) add(songs, v); if (line(e.r['Act Break?'])) add(acts, v); });
    s.cues.forEach(function(q){ add(scenes, q.scene); }); s.scenes = scenes; s.songs = songs; s.actBreaks = acts;
    var lower = s.actions.map(function(a){ return a.toLowerCase(); });
    s.cues.forEach(function(q){ for (var id in q.cells){ var a = q.cells[id].action; if (a && lower.indexOf(a.toLowerCase()) < 0){ s.actions.push(a); lower.push(a.toLowerCase()); } } });
    var codes = s.sizes.map(function(z){ return z.code.toLowerCase(); });
    s.cues.forEach(function(q){ for (var id in q.cells){ var z = q.cells[id].size; if (z && codes.indexOf(z.toLowerCase()) < 0){ s.sizes.push({code: z, desc: ''}); codes.push(z.toLowerCase()); } } });
    s.cues.forEach(function(q){ q.rehTo.forEach(function(r){ if (!s.spots.some(function(p){ return p.name === r; })) add(s.recipients, r); }); });
    var colors = []; s.spots.forEach(function(p){ p.frames.concat([p.permColor]).forEach(function(f){ add(colors, f); }); });
    s.colors = colors.map(function(c){ return {name: c, hex: '', source: 'manual'}; });
    return s;
  }

  /* ---------- spotONgo show → three Merge files ---------- */
  function mer(fields, recs){
    var cell = function(v){ return '"' + String(v == null ? '' : v).replace(/\r\n?|\n/g, '\x0B').replace(/"/g, '""') + '"'; };
    return [fields.map(cell).join(',')].concat(recs.map(function(r){ return fields.map(function(f){ return cell(r[f]); }).join(','); })).join('\r') + '\r';
  }
  function fsqNumbers(cues){   // keep imported FS Q#s; number new cues between their neighbours
    var out = [], last = 0;
    cues.forEach(function(q, i){
      var have = num(q.fsq);
      if (q.fsq && have != null && have > last){ out.push(q.fsq); last = have; return; }
      var nx = null; for (var j = i + 1; j < cues.length; j++){ var v = num(cues[j].fsq); if (cues[j].fsq && v != null && v > last){ nx = v; break; } }
      var step = nx == null || nx - last > 1 ? 1 : nx - last > 0.1 ? 0.1 : 0.01, val = Math.floor(last / step + 1e-9) * step + step;
      if (nx != null && val >= nx) val = (last + nx) / 2;
      last = +val.toFixed(4); out.push(String(last));
    });
    return out;
  }
  function fromShow(s){
    var spots = s.spots.slice(0, SPOTS), su = {}, n;
    SHOW.forEach(function(f){ su[f[1]] = s.meta[f[0]] || ''; });
    su['Number of Spots'] = String(spots.length);
    var setupF = SHOW.map(function(f){ return f[1]; }).concat(['Number of Spots']);
    for (n = 1; n <= SPOTS; n++){
      var p = spots[n-1] || {frames: []};
      SPOT.forEach(function(f){ var k = 'Spot ' + n + ' ' + f[1]; setupF.push(k); su[k] = p[f[0]] || ''; });
      [['S' + n + ' Perm Color', p.permColor], ['S' + n + 'FrontFrame', p.frontFrame], ['S' + n + 'Dif', p.diffusion]].forEach(function(e){ setupF.push(e[0]); su[e[0]] = e[1] || ''; });
      for (var j = 1; j <= 6; j++){ setupF.push('S' + n + 'Col' + j); su['S' + n + 'Col' + j] = (p.frames || [])[j-1] || ''; }
    }
    var charF = ['Character Name', 'Actor Name', 'Costume Notes', 'Sort Number'];
    var chars = (s.characters || []).map(function(c, i){ return {'Character Name': c.character, 'Actor Name': c.actor, 'Costume Notes': c.costume, 'Sort Number': String(i + 1)}; });
    var trackF = ['FS Q#', 'LQ#', 'Page#', 'SceneSong', 'Caller Notes', 'Reh Note', 'Reh Note Recipient', 'Reh Note Given', 'Bookmark'];
    for (n = 1; n <= SPOTS; n++) CELL.forEach(function(f){ trackF.push('S' + n + f[1]); });
    var fsq = fsqNumbers(s.cues);
    var carried = spots.map(function(p){ var m = {}; track(s.cues, p.id, function(q, c, ch){ if (ch && !(c && c.action)) m[q.id] = ch; }); return m; });
    var rowsOut = s.cues.map(function(q, i){
      var r = {'FS Q#': fsq[i], 'LQ#': q.lq, 'Page#': q.page, 'SceneSong': q.scene, 'Caller Notes': q.callerNote, 'Reh Note': q.rehNote,
        'Reh Note Recipient': (q.rehTo || []).join(', '), 'Reh Note Given': q.rehGiven ? 'yes' : '', 'Bookmark': q.bookmark ? 'anchor' : ''};   // Spot On's checkbox values
      spots.forEach(function(p, j){ var c = q.cells[p.id] || {}; CELL.forEach(function(f){ r['S' + (j+1) + f[1]] = c[f[0]] || ''; });
        if (!c.character && carried[j][q.id]) r['S' + (j+1) + 'Character'] = carried[j][q.id]; });
      return r;
    });
    var sceneF = ['SceneLabel', 'Sort#', 'Song?', 'Act Break?'], allScenes = [];
    (s.scenes || []).concat(s.cues.map(function(q){ return q.scene; })).forEach(function(v){ if (v && allScenes.indexOf(v) < 0) allScenes.push(v); });
    var sceneRows = allScenes.map(function(v, i){ return {'SceneLabel': v, 'Sort#': String(i + 1), 'Song?': (s.songs || []).indexOf(v) >= 0 ? 'yes' : '', 'Act Break?': (s.actBreaks || []).indexOf(v) >= 0 ? 'yes' : ''}; });
    return {setup: mer(setupF, [su]), characters: mer(charF, chars), tracking: mer(trackF, rowsOut), scenes: mer(sceneF, sceneRows), dropped: Math.max(0, s.spots.length - SPOTS),
      logo: /^data:image\//.test(s.meta.logo || '') ? s.meta.logo : ''};   // goes out as a picture file, for Insert › Picture into Logo Small and Logo Large
  }

  return {readFile: readFile, toShow: toShow, fromShow: fromShow, scsu: scsu, kindOf: kindOf, SPOTS: SPOTS};
})();
