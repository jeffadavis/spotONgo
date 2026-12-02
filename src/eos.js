/* ===== Eos USITT ASCII parser (streams the file; keeps only what the importer needs) ===== */
async function* eosLines(file, onProgress){
  const reader = file.stream().pipeThrough(new TextDecoderStream('utf-8')).getReader();
  let buf = '', read = 0, total = file.size || 1, last = 0;
  for (;;){
    const {value, done} = await reader.read();
    if (done) break;
    read += value.length; buf += value;
    let i, start = 0;
    while ((i = buf.indexOf('\n', start)) >= 0){ yield buf.slice(start, i).replace(/\r$/, ''); start = i + 1; }
    buf = buf.slice(start);
    if (onProgress && read - last > 1e6){ last = read; onProgress(Math.min(.99, read/total)); await new Promise(r=>setTimeout(r)); }
  }
  if (buf) yield buf;
  onProgress && onProgress(1);
}
/* Quick scan: patch and cue lists only. Stops at the first cue. */
async function eosScan(file){
  const patches = [], lists = []; let cur = null, title = '';
  for await (const line of eosLines(file)){
    if (!line || line[0]==='!') continue;
    if (line[0] !== ' ' && line[0] !== '\t'){
      const t = line.trim().split(/\s+/); cur = null;
      if (t[0]==='$Patch'){ cur = {chan:t[1], pers:'', label:'', op:'', gel:''}; patches.push(cur); }
      else if (t[0]==='$CueList'){ cur = {list:t[1], label:''}; lists.push(cur); }
      else if (t[0]==='$$Title') title = line.slice(7).trim();
      else if (t[0]==='Cue' && lists.length) break;
      continue;
    }
    if (!cur) continue;
    const m = line.trim().match(/^(\S+)\s*(.*)$/); if (!m) continue;
    if (cur.chan){ if (m[1]==='$$Pers') cur.pers = m[2]; else if (m[1]==='Text') cur.label = m[2]; else if (m[1]==='$$Text10') cur.op = m[2]; else if (m[1]==='$$TextGel') cur.gel = m[2]; }
    else if (m[1]==='Text') cur.label = m[2];
  }
  const seen = new Set(); // multi-part patches repeat a channel
  return {title, lists, patches: patches.filter(p=>!seen.has(p.chan) && seen.add(p.chan))};
}
/* Full parse for the chosen channels. Values are kept raw; decoding happens at import. */
async function eosParse(file, chans, onProgress){
  const want = new Set(chans.map(String));
  const out = {paramTypes:{}, palettes:{IP:{},FP:{},CP:{},BP:{},PR:{}}, cues:[]};
  const palKind = {'$IntensPalette':'IP','$FocusPalette':'FP','$ColorPalette':'CP','$BeamPalette':'BP'};
  let cur = null, list = '1', scene = '';
  for await (const line of eosLines(file, onProgress)){
    if (!line || line[0]==='!') continue;
    if (line[0] !== ' ' && line[0] !== '\t'){
      const t = line.trim().split(/\s+/); cur = null;
      if (t[0]==='Cue'){ cur = {type:'cue', num:t[1], list:t[2]||list, label:'', scene:'', up:'', down:'', params:{}, move:{}, time:{}, part:{up:'',down:''}}; out.cues.push(cur); }
      else if (t[0]==='$CueList'){ list = t[1]; }
      else if (palKind[t[0]]){ cur = {type:'pal', label:'', params:{}}; out.palettes[palKind[t[0]]][t[1]] = cur; }
      else if (t[0]==='$ParamType'){ out.paramTypes[t[1]] = {cat:+t[2], name:t.slice(3).join(' ')}; }
      continue;
    }
    if (!cur) continue;
    const s = line.trim(), sp = s.indexOf(' '), key = sp<0 ? s : s.slice(0,sp), rest = sp<0 ? '' : s.slice(sp+1).trim();
    if (key==='Text') { if (!cur.label) cur.label = rest; }
    else if (key==='$$Param'){
      const tok = rest.split(/\s+/), ch = tok[0]; if (!want.has(ch)) continue;
      const p = cur.params[ch] ||= {}; if (cur.type==='cue' && !cur.time[ch]) cur.time[ch] = {...cur.part};
      for (let i=1;i<tok.length;i++){ const at = tok[i].indexOf('@'); if (at>0) p[tok[i].slice(0,at)] = tok[i].slice(at+1); }
    }
    else if (cur.type!=='cue') continue;
    else if (key==='$$SceneText') cur.scene = rest;
    else if (key==='Part') cur.part = {up:'', down:''};
    else if (key==='Up'){ const v = rest.split(/\s+/)[0]; cur.part.up = v; if (!cur.up) cur.up = v; }
    else if (key==='Down'){ const v = rest.split(/\s+/)[0]; cur.part.down = v; if (!cur.down) cur.down = v; }
    else if (key==='$$ChanMove'){
      for (const tk of rest.split(/\s+/)){ const at = tk.indexOf('@'), ch = tk.slice(0,at); if (at>0 && want.has(ch)){ cur.move[ch] = tk.slice(at+1); if (!cur.time[ch]) cur.time[ch] = {...cur.part}; } }
    }
  }
  out.cues = out.cues.filter(q => q.list===q.list); // keep all lists; caller filters
  return out;
}
/* Value helpers */
function eosRef(v){ const m = /^(IP|FP|CP|BP|PR)([\d.]+)/.exec(v||''); return m ? {kind:m[1], num:m[2]} : null; }
function eosNum(v){
  if (v==null) return null; if (/^P-?[\d.]+$/.test(v)) return parseFloat(v.slice(1))/100; let s = String(v).replace(/^t/, '');
  if (s.includes('#')) s = s.slice(s.lastIndexOf('#')+1);
  if (/^H[0-9a-f]+$/i.test(s)){ const h = s.slice(1); const n = parseInt(h,16); return n / (h.length>2 ? 65535 : 255); }
  const n = parseFloat(s); if (!isFinite(n)) return null;
  return n > 255 ? n/65535 : n/255;
}
/* Approximate on-screen color for a color palette on one channel: HSI if present, else an emitter mix. */
const EMITTER = {Red:[255,0,0],Green:[0,255,0],Blue:[0,0,255],Amber:[255,176,0],White:[255,250,240],Cool_White:[225,235,255],Warm_White:[255,214,160],
  Orange:[255,120,0],Lime:[180,255,0],Royal_Blue:[50,0,255],Mint:[150,255,190],Indigo:[75,0,180],Cyan:[0,255,255],Deep_Red:[200,0,0],Deep_Blue:[0,0,180]};
function eosPaletteHex(pal, chan, types){
  const p = pal?.params?.[chan]; if (!p) return '';
  const byName = {}; for (const [id, v] of Object.entries(p)){ const t = types[id]; if (t && t.cat===3){ const n = eosNum(v); if (n!=null) byName[t.name] = n; } }
  const toHex = rgb => '#' + rgb.map(x => Math.round(Math.max(0,Math.min(255,x))).toString(16).padStart(2,'0')).join('');
  if ('Hue' in byName){ const h = byName.Hue*360, s = byName.Saturation ?? 1; const f = k => { const kk = (k + h/60) % 6; return 255*(1 - s*Math.max(0, Math.min(kk, 4-kk, 1))); }; return toHex([f(5), f(3), f(1)]); }
  if ('Cyan' in byName || 'Magenta' in byName || 'Yellow' in byName){ return toHex([255*(1-(byName.Cyan||0)), 255*(1-(byName.Magenta||0)), 255*(1-(byName.Yellow||0))]); }
  let r=0,g=0,b=0,any=false;
  for (const [name, lvl] of Object.entries(byName)){ const e = EMITTER[name]; if (!e) continue; any=true; r+=e[0]*lvl; g+=e[1]*lvl; b+=e[2]*lvl; }
  if (!any) return ''; const m = Math.max(r,g,b) || 1; return toHex([r/m*255, g/m*255, b/m*255]);
}
/* Turn parsed cues into per-spot cue rows. map: field -> 'cat:2' | 'cat:4,5,6' | 'pid:59175' | '' */
function eosParamsSeen(parsed, chans){
  const ids = new Set(); for (const q of parsed.cues) for (const ch of chans) for (const id of Object.keys(q.params[ch]||{})) ids.add(id);
  return [...ids].map(id => ({id, ...(parsed.paramTypes[id] || {cat:0, name:'Param '+id})})).sort((a,b)=>a.cat-b.cat || a.name.localeCompare(b.name));
}
function eosBuild(parsed, opt){
  const {chans, map, lists, rawColor = 'Manual'} = opt, T = parsed.paramTypes, P = parsed.palettes;
  const pick = (params, rule) => { if (!rule || !params) return undefined;
    const [k, v] = rule.split(':'), set = new Set(v.split(','));
    const ids = Object.keys(params).filter(id => k==='pid' ? set.has(id) : set.has(String(T[id]?.cat)));
    if (!ids.length) return undefined; const ref = ids.map(id=>params[id]).find(x=>eosRef(x)); return ref ?? params[ids[0]]; };
  const label = (v, field, q, ch) => { const r = eosRef(v); if (r) { const pal = P[r.kind]?.[r.num]; return pal?.label || `${r.kind} ${r.num}`; } return field==='color' ? (q.hs?.[ch] || rawColor) : ''; };
  const secs = t => !t ? '' : /^[\d.]+$/.test(t) ? t+'s' : t;
  const state = Object.fromEntries(chans.map(c=>[c,{lvl:0, character:'', color:'', size:''}]));
  const cues = [], usedColors = new Map(), lastScene = {v:''};
  for (const q of parsed.cues){
    if (lists && !lists.includes(q.list)) continue;
    if (q.scene) lastScene.v = q.scene;
    const row = {list:q.list, num:q.num, label:q.label, scene:lastScene.v, cells:{}};
    for (const ch of chans){
      const s = state[ch], prm = q.params[ch], prev = {...s};
      let lvl = null;
      if (prm && prm['1'] != null){ const r = eosRef(prm['1']); lvl = r ? eosNum(P.IP[r.num]?.params?.[ch]?.['1']) : eosNum(prm['1']); }
      else if (q.move[ch] != null) lvl = eosNum(q.move[ch]);
      for (const f of ['character','color','size']){ const v = pick(prm, map[f]); if (v !== undefined){ s[f] = label(v, f, q, ch);
        if (f==='color'){ const r = eosRef(v); if (r && r.kind==='CP' && P.CP[r.num] && !usedColors.has(s.color)) usedColors.set(s.color, eosPaletteHex(P.CP[r.num], ch, T));
          else if (!r && q.hs?.[ch] && !usedColors.has(s.color)){ const [h, sa] = q.hs[ch].split('/').map(parseFloat); usedColors.set(s.color, eosPaletteHex({params:{[ch]:{h:'P'+(h/360*100), s:'P'+sa}}}, ch, {h:{cat:3,name:'Hue'}, s:{cat:3,name:'Saturation'}})); } } } }
      if (lvl != null && Math.round(lvl*100) === 0) lvl = 0;
      if (lvl != null) s.lvl = lvl;
      const lvlMoved = lvl != null && Math.round(lvl*100) !== Math.round(prev.lvl*100);
      const changedWhileOn = prev.lvl > 0 && s.lvl > 0 && ['character','color','size'].some(f => s[f] !== prev[f]);
      const onOff = (s.lvl > 0) !== (prev.lvl > 0);
      if (!onOff && !(opt.whileOn && (lvlMoved || changedWhileOn))) continue;
      const on = s.lvl > 0, wasOn = prev.lvl > 0, up = s.lvl >= prev.lvl, tm = {up: q.time[ch]?.up || q.up, down: q.time[ch]?.down || q.down}, time = secs(up ? (tm.up || tm.down) : (tm.down || tm.up)), zero = /^0(\.0*)?s?$/.test(time);
      let action = '';
      if (on && !wasOn) action = zero ? 'Bump Up' : 'Pick Up';
      else if (!on && wasOn) action = zero ? 'Bump Out' : 'Fade Out';
      else if (on && lvlMoved) action = zero ? (up ? 'Bump Up' : 'Bump Dn') : (up ? 'Fade Up' : 'Fade Down');
      else if (on && s.character !== prev.character) action = 'Swap to';
      else if (on && s.color !== prev.color) action = 'Change Color';
      else if (on && s.size !== prev.size) action = 'Iris to ' + s.size;
      row.cells[ch] = {action, intensity: Math.round(s.lvl*100)+'%', time, character: s.character, frame: s.color, size: s.size, location:'', note:''};
    }
    cues.push(row);
  }
  return {cues, colors:[...usedColors].map(([name,hex])=>({name,hex}))};
}
