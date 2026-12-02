/* ===== Eos CSV export parser (File > Export > CSV). Produces the same shape as eosParse. ===== */
function csvSplit(line){
  if (line.indexOf('"') < 0) return line.split(',');
  const out = []; let cur = '', q = false;
  for (let i=0;i<line.length;i++){ const c = line[i];
    if (q){ if (c==='"'){ if (line[i+1]==='"'){ cur+='"'; i++; } else q = false; } else cur += c; }
    else if (c==='"') q = true; else if (c===','){ out.push(cur); cur=''; } else cur += c; }
  out.push(cur); return out;
}
async function eosIsCSV(file){ const head = await file.slice(0, 64).text(); return /^﻿?START_[A-Z]+/.test(head); }
/* The patch, targets and fixtures sit at the end of the file, so the scan reads only the tail. */
async function csvTail(file, marker){
  for (let n = 4e6; ; n *= 2){ const start = Math.max(0, file.size - n), text = await file.slice(start).text();
    const i = text.indexOf(marker); if (i >= 0) return text.slice(i); if (start === 0) return ''; }
}
function csvSections(text){ const sec = {}; let name = null, head = null;
  for (const raw of text.split('\n')){ const line = raw.replace(/\r$/, ''); if (!line) continue;
    if (line.startsWith('START_')){ name = line.slice(6).replace(/,+$/,''); sec[name] = []; head = null; continue; }
    if (line.startsWith('END_')){ name = null; continue; }
    if (!name) continue; const f = csvSplit(line); if (!head){ head = f; continue; }
    sec[name].push(Object.fromEntries(head.map((h,i)=>[h, f[i] ?? '']))); }
  return sec; }
async function csvScan(file){
  const sec = csvSections(await csvTail(file, 'START_TARGETS'));
  const lists = [], ls = new Set(); for (const r of sec.TARGETS||[]) if (r.TARGET_TYPE_AS_TEXT==='Cue_List' && !ls.has(r.TARGET_ID)){ ls.add(r.TARGET_ID); lists.push({list:r.TARGET_ID, label:r.LABEL}); }
  const seen = new Set(), patches = [];
  for (const r of sec.CHANNELS||[]){ if (seen.has(r.CHANNEL)) continue; seen.add(r.CHANNEL);
    patches.push({chan:r.CHANNEL, pers:r.FIXTURE_TYPE, label:r.LABEL, op:r.TEXT10, gel:r.GEL}); }
  return {title: lists[0]?.label || '', lists, patches, fmt:'csv'};
}
const CSV_KIND = {Intensity_Palette:'IP', Focus_Palette:'FP', Color_Palette:'CP', Beam_Palette:'BP', Preset:'PR'};
const CSV_REF_LIST = {'1':'IP','2':'FP','3':'CP','4':'BP'};
async function csvParse(file, chans, onProgress){
  const want = new Set(chans.map(String));
  const out = {paramTypes:{}, palettes:{IP:{},FP:{},CP:{},BP:{},PR:{}}, cues:[], fmt:'csv'};
  const cueLv = new Map(); let inLevels = false;
  for await (const line of eosLines(file, onProgress)){
    if (line.startsWith('START_LEVELS')){ inLevels = true; continue; }
    if (line.startsWith('END_LEVELS')) break;
    if (!inLevels) continue;
    const f = line.indexOf('"') < 0 ? line.split(',') : csvSplit(line);
    if (!want.has(f[5])) continue;
    const type = f[1], pid = f[6], ch = f[5];
    if (!out.paramTypes[pid]) out.paramTypes[pid] = {cat:0, name:f[7]};
    const refKind = f[10]==='Preset' ? 'PR' : f[10] && f[10].endsWith('_Palette') ? (CSV_REF_LIST[f[11]] || CSV_KIND[f[10]]) : '';
    let val = f[8]; const num = parseFloat(val);
    const enc = refKind ? refKind + f[12] : isFinite(num) ? 'P' + (pid==='7' ? num/360*100 : num) : val;
    if (type==='Cue'){
      const key = f[2]+'/'+f[3]; let c = cueLv.get(key); if (!c) cueLv.set(key, c = {params:{}, part:{}, fade:{}, hs:{}});
      (c.params[ch] ||= {})[pid] = enc;
      if (pid==='1' || !(ch in c.part)) c.part[ch] = f[4];
      if (pid==='1' && f[13]) c.fade[ch] = f[13];
      if (!refKind && (pid==='7' || pid==='8')) (c.hs[ch] ||= {})[pid] = val;
    } else if (CSV_KIND[type]){
      const pal = out.palettes[CSV_KIND[type]][f[3]] ||= {label:'', params:{}};
      (pal.params[ch] ||= {})[pid] = isFinite(num) ? 'P' + (pid==='7' ? num/360*100 : num) : val;
    }
  }
  const sec = csvSections(await csvTail(file, 'START_TARGETS'));
  for (const r of sec.FIXTURES||[]){ const t = out.paramTypes[r.PARAMETER_TYPE]; if (t) t.cat = +r.PARAMETER_CATEGORY; }
  const parts = new Map();
  for (const r of sec.TARGETS||[]){
    const kind = CSV_KIND[r.TARGET_TYPE_AS_TEXT];
    if (kind){ (out.palettes[kind][r.TARGET_ID] ||= {label:'', params:{}}).label = r.LABEL; continue; }
    if (r.TARGET_TYPE_AS_TEXT!=='Cue') continue;
    const key = r.TARGET_LIST_NUMBER+'/'+r.TARGET_ID;
    if (r.PART_NUMBER){ parts.set(key+'#'+r.PART_NUMBER, {up:r.TIME_DATA, down:r.DOWN_TIME || r.TIME_DATA}); continue; }
    const lv = cueLv.get(key) || {params:{}, part:{}, fade:{}, hs:{}};
    const q = {type:'cue', num:r.TARGET_ID, list:r.TARGET_LIST_NUMBER, label:r.LABEL, scene:r.SCENE_TEXT, up:r.TIME_DATA, down:r.DOWN_TIME || r.TIME_DATA, params:lv.params, move:{}, time:{}, hs:{}, _parts:lv.part, _fade:lv.fade};
    for (const [ch, h] of Object.entries(lv.hs)) if (h['7'] && h['8']) q.hs[ch] = `${h['7']} / ${h['8']}`;
    out.cues.push(q);
  }
  for (const q of out.cues){
    for (const ch of Object.keys(q.params)){
      const p = q._parts[ch] ? parts.get(q.list+'/'+q.num+'#'+q._parts[ch]) : null;
      q.time[ch] = q._fade[ch] ? {up:q._fade[ch], down:q._fade[ch]} : p ? {...p} : {up:q.up, down:q.down};
    }
    delete q._parts; delete q._fade;
  }
  return out;
}
