'use strict';
/* ---------- 업체 중복 점검·합치기 (11/14) ----------
   같은 회사가 두 번 등록되는 일(예: Drive 자료로 만든 약칭 업체 + 사업자등록증 반영으로 만든 정식 상호 업체)을 찾아 하나로 합친다.
   후보 근거(강한 순):
     biz   사업자번호 같음 / ecm 통관고유부호 같음                                   — 확실
     dom   회사 메일 도메인이 같음(검색어 '@도메인'·담당자 주소, 무료 메일·세 곳 이상에 나오는 도메인 제외) — 거의 확실
     name  상호가 같거나 한쪽이 다른 쪽을 포함('(주)'·'주식회사'·업종 꼬리말 뗀 뒤), 한쪽 검색어가 다른 쪽 이름 — 확인 필요
   사업자번호가 둘 다 있고 서로 다르면 같은 업체로 보지 않는다(이름까지 똑같으면 '지점·공장일 수 있음'으로만 보임).
   '다른 업체임'은 settings.clientNotDup에 남겨 다시 묻지 않는다.
   합치기(mergeClients): 남길 업체를 고르고, 없어질 업체를 가리키던 모든 자료(기록·절차·품목·세관 질의·KC·견적·알림·메일 업체 지정·미분류 자료 등)를
   남길 업체로 옮긴다. 없어질 업체 이름은 남길 업체의 검색어로 넣고, 빈 칸·담당자·검색어는 채우거나 합친다.
   db.clientMerged[없어진 id] = 남은 id 를 남겨, 동기화 전 다른 PC가 옛 업체로 만든 자료도 Drive 합칠 때 자동으로 옮긴다(tidyMerged → applyClientMerged).
   db.clientMergeLog에 되돌리기 정보(없어진 업체 원본, 남은 업체의 바뀐 칸, 옮긴 자료 목록)를 남겨 업체 화면에서 되돌릴 수 있다. */
const DUP_TAIL = /(해운항공|해운|항공|로지스틱스|로지스|물류|일렉트로닉스|일렉트로닉|전자|산업기계|산업|기계|정공|물산|통상|상사|무역|인터내셔널|글로벌|코리아|테크|엠앤디|에스티|이앤비|에프앤비|네트웍스|기업|유기농|화학|케미칼|메디칼|엔지니어링|시스템|솔루션|korea|logistics|trading|international|global)+$/i;
function dupNameKey(s){ return nameKey(s).replace(/[\s.,·\-_&()]/g, ''); }
function dupCore(s){ const k = dupNameKey(s), t = k.replace(DUP_TAIL, ''); return t.length >= 2 ? t : k; }
function dupDomains(c){
  const out = new Set();
  kwList(c).filter(k => k.startsWith('@')).forEach(k => out.add(k.slice(1)));
  confirmedContacts(c).forEach(p => { const d = String(p.email || '').toLowerCase().split('@')[1]; if(d) out.add(d.trim()); });
  return [...out].filter(d => d && !FREE_MAIL.includes(d) && !/(^|\.)bsgc\.co\.kr$/.test(d));
}
function dupPairKey(a, b){ return [a, b].sort().join('|'); }
/* 12/28 ① 영문 약자 = 한글 읽기(TDF = 티디에프, 'tdf'와 '티디에프코리아'), 필증 사업자번호로 같은 업체 찾기 */
const LETTER_KO = {A:'에이', B:'비', C:'씨', D:'디', E:'이', F:'에프', G:'지', H:'에이치', I:'아이', J:'제이', K:'케이', L:'엘', M:'엠', N:'엔', O:'오', P:'피', Q:'큐', R:'알', S:'에스', T:'티', U:'유', V:'브이', W:'더블유', X:'엑스', Y:'와이', Z:'지'};
function acroKo(s){ const t = String(s || '').trim().toUpperCase().replace(/[\s.&()\-,]/g, '').replace(/(CO|LTD|INC|CORP|KOREA)+$/, ''); return /^[A-Z]{2,6}$/.test(t) ? t.split('').map(ch => LETTER_KO[ch]).join('') : ''; }
/* 기록에 붙은 필증의 주 역할(수입자·수출화주) 사업자번호가 다른 업체 번호와 같은 기록 수: Map(업체 id → Map(다른 업체 id → 건수)) */
function certBizLinks(){
  const out = new Map(); if(typeof certPrimOf !== 'function') return out;
  db.records.forEach(r => (r.certs || []).forEach(c => { const p = certPrimOf(c); if(!p || !p.biz) return; const o = clientByBiz(p.biz); if(!o || o.id === r.clientId) return;
    if(!out.has(r.clientId)) out.set(r.clientId, new Map()); const m = out.get(r.clientId); m.set(o.id, (m.get(o.id) || 0) + 1); }));
  return out;
}
function dupCandidates(){
  const notDup = new Set(db.settings.clientNotDup || []), cs = db.clients, out = [], cbl = certBizLinks();
  const domCount = new Map();
  const doms = new Map(cs.map(c => { const d = dupDomains(c); d.forEach(x => domCount.set(x, (domCount.get(x) || 0) + 1)); return [c.id, d]; }));
  const info = new Map(cs.map(c => [c.id, {k:dupNameKey(c.name), core:dupCore(c.name), biz:bizDigits(c.bizNo), ecm:String(c.ecm || '').replace(/\s/g, '').toUpperCase(), kws:[...kwList(c).filter(k => !k.startsWith('@')), ...(c.aliases || [])].map(dupNameKey)}]));   // 11/16 e 별칭도
  for(let i = 0; i < cs.length; i++) for(let j = i + 1; j < cs.length; j++){
    const a = cs[i], b = cs[j], A = info.get(a.id), B = info.get(b.id);
    if(notDup.has(dupPairKey(a.id, b.id))) continue;
    const why = [];
    let lvl = 0;                                                          // 3 확실 · 2 거의 확실 · 1 확인 필요
    const bizDiff = A.biz.length === 10 && B.biz.length === 10 && A.biz !== B.biz;
    if(A.biz.length === 10 && A.biz === B.biz){ why.push('사업자번호 같음'); lvl = 3; }
    if(A.ecm && A.ecm === B.ecm){ why.push('통관고유부호 같음'); lvl = 3; }
    const sd = doms.get(a.id).filter(d => doms.get(b.id).includes(d) && domCount.get(d) <= 2);
    if(sd.length){ why.push(`메일 도메인 같음 (${sd[0]})`); lvl = Math.max(lvl, 2); }
    const contains = (x, y) => x.length >= 2 && y.length >= 2 && x !== y && (x.length <= 2 ? y.startsWith(x) : y.includes(x));
    if(A.k && A.k === B.k){ why.push('상호 같음'); lvl = Math.max(lvl, 2); }
    else if(contains(A.k, B.k) || contains(B.k, A.k)){ why.push('한쪽 상호가 다른 쪽을 포함'); lvl = Math.max(lvl, 1); }
    else if(A.core.length >= 2 && A.core === B.core){ why.push('업종 꼬리말 뺀 이름 같음'); lvl = Math.max(lvl, 1); }
    if(A.kws.some(k => k.length >= 2 && k === B.k) || B.kws.some(k => k.length >= 2 && k === A.k)){ why.push('검색어에 상대 업체 이름'); lvl = Math.max(lvl, 2); }
    { const ka = acroKo(a.name), kb = acroKo(b.name);                     // 12/28 ① 영문 약자 = 한글 읽기
      if((ka && (ka === B.core || ka === B.k)) || (kb && (kb === A.core || kb === A.k))){ why.push(`영문 약자 = 한글 읽기(${ka ? a.name + ' = ' + (ka) : b.name + ' = ' + kb})`); lvl = Math.max(lvl, 2); } }
    { const nA = (cbl.get(a.id) || new Map()).get(b.id) || 0, nB = (cbl.get(b.id) || new Map()).get(a.id) || 0;   // 12/28 ① 필증 사업자번호
      if(nA && !(B.biz.length === 10 && A.biz.length === 10)){ why.push(`${a.name} 기록 ${nA}건의 필증 화주 사업자번호가 ${b.name}`); lvl = Math.max(lvl, A.biz.length === 10 ? 2 : 3); }
      if(nB && !(B.biz.length === 10 && A.biz.length === 10)){ why.push(`${b.name} 기록 ${nB}건의 필증 화주 사업자번호가 ${a.name}`); lvl = Math.max(lvl, B.biz.length === 10 ? 2 : 3); } }
    if(!why.length) continue;
    if(bizDiff){ if(A.k !== B.k) continue; why.push('사업자번호 다름 — 지점·공장일 수 있음'); lvl = 1; }
    out.push({a, b, why, lvl});
  }
  return out.sort((x, y) => y.lvl - x.lvl || x.a.name.localeCompare(y.a.name, 'ko'));
}
/* 남길 업체 추천: 사업자번호·사업자등록증 있는 쪽 → 기록이 많은 쪽 → 먼저 만든 쪽 */
function dupKeepFirst(a, b){
  const sc = c => (bizDigits(c.bizNo).length === 10 ? 4 : 0) + (c.bizDoc ? 2 : 0) + (c.ecm ? 1 : 0);
  const n = c => db.records.filter(r => r.clientId === c.id).length;
  return sc(b) - sc(a) || n(b) - n(a) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || 0;
}
function dupStats(c){ return {rec:db.records.filter(r => r.clientId === c.id).length, item:db.items.filter(i => i.clientId === c.id).length, proc:db.procedures.filter(p => p.clientId === c.id).length}; }

/* 자료 안의 업체 id를 찾아 바꿈(값이 같은 문자열, 또는 업체 id를 키로 쓰는 표). 업체 id는 무작위 문자열이라 다른 값과 겹치지 않는다. */
function refSwap(o, from, to){
  let hit = false;
  if(Array.isArray(o)){ o.forEach((v, i) => { if(v === from){ o[i] = to; hit = true; } else if(v && typeof v === 'object' && refSwap(v, from, to)) hit = true; }); return hit; }
  Object.keys(o).forEach(k => {
    const v = o[k];
    if(k === from){ if(!(to in o)) o[to] = v; delete o[k]; hit = true; return; }
    if(v === from){ o[k] = to; hit = true; }
    else if(v && typeof v === 'object' && refSwap(v, from, to)) hit = true;
  });
  return hit;
}
const MERGE_SKIP = new Set(['clients', 'meta', 'clientMergeLog', 'clientMerged', 'mailSeen', 'mailIgnored', 'intakeOff', 'collectSeen']);
function entKey(x, i){ return x && typeof x === 'object' && x.id ? 'id:' + x.id + (x.declNo ? '|' + x.declNo : '') : 'i:' + i + ':' + jstr(x).slice(0, 200); }
function mergeClients(keepId, goneId){
  const keep = db.clients.find(c => c.id === keepId), gone = db.clients.find(c => c.id === goneId);
  if(!keep || !gone || keep === gone) return null;
  const log = {id:uid(), at:nowIso(), by:me ? me.id : '', keep:keep.id, keepName:keep.name, gone:clone(gone), keepBefore:{}, moved:{}};
  // ① 업체 칸 합치기: 빈 칸은 채우고, 검색어·담당자·학습 주소는 합침, 없어질 이름은 검색어로
  const setK = (k, v) => { if(!(k in log.keepBefore)) log.keepBefore[k] = clone(keep[k]); keep[k] = v; };
  Object.keys(gone).forEach(k => {
    if(['id', 'name', 'createdAt', 'updatedAt', 'keyword', 'contacts', 'learned', 'notes', 'recentWork', 'aliases', 'archived'].includes(k)) return;
    const v = gone[k], cur = keep[k];
    if(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return;
    if(cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && !cur.length) || (typeof cur === 'object' && !Array.isArray(cur) && !Object.keys(cur).length)) setK(k, clone(v));
  });
  const kws = [...new Set([...String(keep.keyword || '').split(/[,;\n]/), ...String(gone.keyword || '').split(/[,;\n]/), gone.name].map(x => String(x || '').trim()).filter(Boolean))]
    .filter(x => dupNameKey(x) !== dupNameKey(keep.name));
  if(kws.join(', ') !== String(keep.keyword || '')) setK('keyword', kws.join(', '));
  const people = [...(keep.contacts || [])];
  (gone.contacts || []).forEach(p => { const e = String(p.email || '').toLowerCase(); if(!people.some(q => (e && String(q.email || '').toLowerCase() === e) || (!e && q.name === p.name))) people.push(clone(p)); });
  if(people.length !== (keep.contacts || []).length) setK('contacts', people);
  if((gone.learned || []).length) setK('learned', [...(keep.learned || []), ...gone.learned].slice(-30));
  if((gone.recentWork || []).length) setK('recentWork', [...(keep.recentWork || []), ...gone.recentWork].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 10));
  if(gone.notes && !String(keep.notes || '').includes(gone.notes)) setK('notes', [keep.notes, `[합친 업체 ‘${gone.name}’ 메모] ${gone.notes}`].filter(Boolean).join('\n'));
  { const al = [...new Set([...(keep.aliases || []), gone.name, ...(gone.aliases || [])].map(x => String(x || '').trim()).filter(Boolean))].filter(x => dupNameKey(x) !== dupNameKey(keep.name));   // 11/16 e 없어지는 이름은 별칭으로
    if(al.join('|') !== (keep.aliases || []).join('|')) setK('aliases', al); }
  keep.updatedAt = nowIso();
  // ② 자료 옮기기
  Object.keys(db).forEach(k => {
    if(MERGE_SKIP.has(k)) return;
    const v = db[k];
    if(Array.isArray(v)) v.forEach((x, i) => { if(x && typeof x === 'object' && refSwap(x, gone.id, keep.id)){ (log.moved[k] = log.moved[k] || []).push(entKey(x, i)); if(x.updatedAt !== undefined && k === 'records') x.updatedAt = nowIso(); } });
    else if(v && typeof v === 'object'){                                    // 표(업체 id를 키로 쓰거나 값으로 가진 것): 바꾼 칸만 기억
      const mv = [];
      Object.keys(v).forEach(k2 => {
        if(k2 === gone.id){ const had = keep.id in v; mv.push(['key', k2, had, had ? clone(v[k2]) : null]); if(!had) v[keep.id] = v[k2]; delete v[k2]; return; }
        const x = v[k2];
        if(x === gone.id){ v[k2] = keep.id; mv.push(['val', k2]); }
        else if(x && typeof x === 'object' && refSwap(x, gone.id, keep.id)) mv.push(['val', k2]);
      });
      if(mv.length) (log.maps = log.maps || {})[k] = mv;
    }
    else if(v === gone.id){ db[k] = keep.id; log.moved[k] = ['=']; }
  });
  db.records.filter(r => r.clientId === keep.id && (log.moved.records || []).includes(entKey(r))).forEach(r => addHist(r, `업체 합치기: ‘${gone.name}’ → ‘${keep.name}’`));
  db.clients = db.clients.filter(c => c.id !== gone.id);
  db.clientMerged = {...(db.clientMerged || {}), [gone.id]:keep.id};
  Object.keys(db.clientMerged).forEach(k => { if(db.clientMerged[k] === gone.id) db.clientMerged[k] = keep.id; });   // 예전에 gone으로 합친 것도 keep으로
  db.clientMergeLog = [...(db.clientMergeLog || []), log].slice(-30);
  return log;
}
/* 되돌리기: 없어진 업체를 다시 만들고, 그때 옮긴 자료만 되돌린다. 합친 뒤 새로 생긴 자료는 남은 업체에 그대로 있다. */
function unmergeClients(logId){
  const log = (db.clientMergeLog || []).find(x => x.id === logId);
  if(!log) return false;
  const keep = db.clients.find(c => c.id === log.keep);
  if(db.clients.some(c => c.id === log.gone.id)) return false;
  db.clients.push(clone(log.gone));
  if(keep){ Object.keys(log.keepBefore).forEach(k => { if(log.keepBefore[k] === undefined) delete keep[k]; else keep[k] = clone(log.keepBefore[k]); }); keep.updatedAt = nowIso(); }
  Object.keys(log.maps || {}).forEach(k => {
    const v = db[k]; if(!v || typeof v !== 'object') return;
    log.maps[k].forEach(([t, k2, had, val]) => {
      if(t === 'key'){ if(had) v[k2] = clone(val); else if(log.keep in v){ v[k2] = v[log.keep]; delete v[log.keep]; } }
      else if(t === 'val'){ if(v[k2] === log.keep) v[k2] = log.gone.id; else if(v[k2] && typeof v[k2] === 'object') refSwap(v[k2], log.keep, log.gone.id); }
    });
  });
  Object.keys(log.moved).forEach(k => {
    if(log.moved[k][0] === '='){ if(db[k] === log.keep) db[k] = log.gone.id; return; }
    const v = db[k], keys = new Set(log.moved[k]);
    if(Array.isArray(v)) v.forEach((x, i) => { if(x && typeof x === 'object' && (keys.has(entKey(x, i)) || [...keys].some(q => q.startsWith('id:') && x.id && q.split('|')[0] === 'id:' + x.id))) refSwap(x, log.keep, log.gone.id); });
  });
  db.records.filter(r => r.clientId === log.gone.id).forEach(r => addHist(r, `업체 합치기 되돌림: ‘${log.keepName}’ → ‘${log.gone.name}’`));
  if(db.clientMerged) delete db.clientMerged[log.gone.id];
  db.clientMergeLog = db.clientMergeLog.filter(x => x.id !== logId);
  db.settings.clientNotDup = [...new Set([...(db.settings.clientNotDup || []), dupPairKey(log.keep, log.gone.id)])];   // 되돌린 쌍은 다시 후보로 묻지 않음
  return true;
}
/* Drive 동기화로 합쳐진 자료에 옛 업체 id가 남아 있으면 남은 업체로 (sync.js tidyMerged에서 먼저 부름) */
function applyClientMerged(d){
  const m = d.clientMerged || {};
  const ids = Object.keys(m);
  if(!ids.length) return d;
  const live = new Set(d.clients.map(c => c.id));
  const target = id => { let t = m[id], n = 0; while(m[t] && n++ < 10) t = m[t]; return t; };
  const map = new Map(ids.map(id => [id, target(id)]).filter(([, t]) => live.has(t)));
  if(!map.size) return d;
  d.clients = d.clients.filter(c => !map.has(c.id));                     // 다른 PC가 되살린 옛 업체는 뺌(남은 업체가 있을 때만)
  const walk = o => {                                                     // 한 번 훑으며 옛 id → 남은 id
    if(Array.isArray(o)){ o.forEach((v, i) => { if(typeof v === 'string'){ if(map.has(v)) o[i] = map.get(v); } else if(v && typeof v === 'object') walk(v); }); return; }
    Object.keys(o).forEach(k => {
      const v = o[k];
      if(map.has(k)){ const t = map.get(k); if(!(t in o)) o[t] = v; delete o[k]; }
      if(typeof v === 'string'){ if(map.has(v)) o[map.has(k) ? map.get(k) : k] = map.get(v); }
      else if(v && typeof v === 'object') walk(v);
    });
  };
  Object.keys(d).forEach(k => { if(MERGE_SKIP.has(k)) return; const v = d[k]; if(v && typeof v === 'object') walk(v); });
  return d;
}

/* ---------- 화면 ---------- */
function openClientDup(){
  const list = dupCandidates();
  const lv = ['', '확인 필요', '거의 확실', '확실'], lc = ['', 'chk', 'prog', 'act'];
  const card = (c, stt) => `<div><strong>${esc(c.name)}</strong>${c.bizNo ? `<div class="hint">${esc(c.bizNo)}${c.bizDoc ? ' · 등록증' : ''}</div>` : '<div class="hint">사업자번호 없음</div>'}<div class="hint">기록 ${stt.rec} · 품목 ${stt.item} · 절차 ${stt.proc}${c.createdAt ? ` · ${esc(String(c.createdAt).slice(0, 10))} 등록` : ''}</div></div>`;
  const row = (x, i) => { const [k, g] = dupKeepFirst(x.a, x.b) <= 0 ? [x.a, x.b] : [x.b, x.a];
    return `<tr data-x-dup-row="${i}"><td><span class="tag lv-${lc[x.lvl]}">${lv[x.lvl]}</span><div class="hint">${esc(x.why.join(' · '))}</div></td>
      <td><label class="check"><input type="radio" name="keep${i}" value="${esc(k.id)}" checked> 남김</label>${card(k, dupStats(k))}</td>
      <td><label class="check"><input type="radio" name="keep${i}" value="${esc(g.id)}"> 남김</label>${card(g, dupStats(g))}</td>
      <td><button type="button" class="mini strong" data-x-dup-merge="${i}">합치기</button> <button type="button" class="mini" data-x-dup-no="${i}">다른 업체임</button></td></tr>`; };
  openDialog({title:`업체 중복 점검 — 후보 ${list.length}쌍`, saveLabel:'닫기',
    body:`<p class="hint">같은 회사가 두 번 등록된 것으로 보이는 쌍입니다. <b>남길 업체</b>를 고르고 <b>합치기</b>를 누르면, 다른 쪽의 기록·절차·품목·세관 질의·KC·견적·알림·메일 업체 지정을 모두 옮기고 그 이름은 남길 업체의 검색어로 넣습니다. 합친 뒤에도 남은 업체 화면에서 <b>되돌리기</b>를 할 수 있습니다. 같은 회사가 아니면 <b>다른 업체임</b> — 다시 묻지 않습니다.</p>
      ${list.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>근거</th><th>업체 1</th><th>업체 2</th><th>처리</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : '<p class="empty">중복으로 보이는 업체가 없습니다.</p>'}
      <p class="hint">사업자번호가 둘 다 있고 서로 다르면 다른 회사로 봅니다(이름까지 같으면 지점·공장일 수 있어 ‘확인 필요’로만 보입니다).</p>`,
    onSave(){ return true; },
    onOpen(f){
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-x-dup-merge],[data-x-dup-no]'); if(!b) return;
        e.preventDefault();
        const i = Number(b.dataset.xDupMerge ?? b.dataset.xDupNo), x = list[i], tr = b.closest('tr');
        if(!x) return;
        if('xDupNo' in b.dataset){
          db.settings.clientNotDup = [...new Set([...(db.settings.clientNotDup || []), dupPairKey(x.a.id, x.b.id)])];
          commit(); tr.style.opacity = .4; tr.lastElementChild.innerHTML = '<span class="hint">다른 업체로 표시</span>'; return;
        }
        const keepId = (f.querySelector(`input[name="keep${i}"]:checked`) || {}).value, gone = keepId === x.a.id ? x.b : x.a, keep = keepId === x.a.id ? x.a : x.b;
        if(!db.clients.includes(gone) || !db.clients.includes(keep)){ toast('이미 다른 쌍에서 합친 업체입니다. 창을 닫고 다시 여세요.'); return; }
        const st = dupStats(gone);
        if(!confirm(`‘${gone.name}’을(를) ‘${keep.name}’에 합칩니다.\n기록 ${st.rec}건 · 품목 ${st.item}개 · 절차 ${st.proc}건이 ‘${keep.name}’으로 옮겨지고 ‘${gone.name}’은 검색어로 남습니다.\n(남은 업체 화면에서 되돌릴 수 있습니다)`)) return;
        const log = mergeClients(keep.id, gone.id);
        if(!log){ toast('합치지 못했습니다.'); return; }
        commit();
        tr.style.opacity = .5; tr.lastElementChild.innerHTML = `<span class="hint">‘${esc(keep.name)}’으로 합침</span>`;
        f.querySelectorAll('tr[data-x-dup-row]').forEach(o => { const y = list[Number(o.dataset.xDupRow)]; if(o !== tr && y && (y.a.id === gone.id || y.b.id === gone.id) && o.style.opacity !== '0.5'){ o.style.opacity = .4; o.lastElementChild.innerHTML = '<span class="hint">합친 업체 — 다시 점검</span>'; } });
        toast(`‘${gone.name}’을(를) ‘${keep.name}’에 합쳤습니다.`);
      });
    }});
}
/* 업체 화면: 이 업체로 합친 이력과 되돌리기 */
function clientMergedHTML(c){
  const logs = (db.clientMergeLog || []).filter(x => x.keep === c.id);
  if(!logs.length) return '';
  return `<p class="hint merged-from">합친 업체: ${logs.map(x => `‘${esc(x.gone.name)}’ (${esc(String(x.at).slice(0, 10))}) <button class="mini" data-client-unmerge="${esc(x.id)}" title="이 업체를 다시 나누고, 그때 옮긴 기록·품목 등을 되돌립니다">되돌리기</button>`).join(' · ')}</p>`;
}
/* 새 업체를 만들기 전에 비슷한 업체 찾기 (업체 추가·사업자등록증 반영·업체 미인식 점검의 '새 업체') */
function similarClients(name, biz, exceptId){
  const k = dupNameKey(name), core = dupCore(name), b = bizDigits(biz);
  const notDup = new Set(db.settings.clientNotDup || []);
  return db.clients.filter(c => c.id !== exceptId && !(exceptId && notDup.has(dupPairKey(c.id, exceptId)))).map(c => {
    const ck = dupNameKey(c.name), cb = bizDigits(c.bizNo);
    if(b.length === 10 && cb === b) return {c, why:'사업자번호 같음', lvl:3};
    if(b.length === 10 && cb.length === 10) return null;
    if(!k || !ck) return null;
    if(ck === k) return {c, why:'상호 같음', lvl:2};
    if((c.aliases || []).some(w => dupNameKey(w) === k)) return {c, why:'별칭에 같은 이름', lvl:3};   // 11/16 e
    if(kwList(c).some(w => !w.startsWith('@') && dupNameKey(w) === k)) return {c, why:'검색어에 같은 이름', lvl:2};
    const contains = (x, y) => x.length >= 2 && y.length >= 2 && (x.length <= 2 ? y.startsWith(x) : y.includes(x));
    if(contains(ck, k) || contains(k, ck)) return {c, why:'한쪽 상호가 다른 쪽을 포함', lvl:1};
    if(core.length >= 2 && dupCore(c.name) === core) return {c, why:'업종 꼬리말 뺀 이름 같음', lvl:1};
    return null;
  }).filter(Boolean).sort((x, y) => y.lvl - x.lvl);
}
function dupCount(){ try{ return dupCandidates().length; }catch(e){ return 0; } }

/* ---------- 기록 중복 점검·합치기 (11/14 P2) ----------
   같은 업체에 같은 신고번호 기록이 둘 이상(확실), 또는 같은 B/L이고 신고번호가 한쪽만 있거나 같고 수입·수출 구분이 같은 기록(확인 필요).
   신고번호가 둘 다 있고 다르면 분할·정정 신고라 다른 건으로 본다. '다른 건'은 settings.recNotDup.
   합치기: 먼저 만든 기록(케이스 번호가 있는 쪽 우선)에 메일·자료·식별번호·체크리스트·서류·기한·태그·이력을 합치고, 빈 칸을 채우며,
   다른 쪽을 가리키던 자료(메일 대화 연결·연결 기록·검토·질의·알림)를 옮긴다. db.recMergeLog로 되돌린다(합친 기록은 합치기 직전 상태로). */
function recDupCandidates(){
  const not = new Set(db.settings.recNotDup || []), out = [], seen = new Set();
  const tail = s => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const groups = new Map();
  const put = (k, r) => { if(!groups.has(k)) groups.set(k, []); groups.get(k).push(r); };
  const ivNo = {};
  db.records.forEach(r => {
    if(!r.clientId) return;
    const d = tail(r.refNo); if(d.length >= 10) put(r.clientId + '|d|' + d, r);
    const b = tail(r.bl); if(b.length >= 6 && !(typeof BOGUS_REF !== 'undefined' && BOGUS_REF.test(b))) put(r.clientId + '|b|' + b, r);
    if(typeof labelRefs === 'function'){                                    // 12/20 ①: 이름표 붙은 인보이스 번호(제목·메일 제목·첨부 이름)
      const iv = new Map(); [r.title, ...(r.mails || []).map(m => m.subject), ...(r.mails || []).flatMap(m => m.files || [])].forEach(x => labelRefs(x).forEach(y => { if(y.kind === 'IV' && !iv.has(y.key)) iv.set(y.key, y.no); }));
      iv.forEach((no, k) => { put(r.clientId + '|i|' + k, r); ivNo[k] = ivNo[k] || no; });
    }
  });
  groups.forEach((rs, k) => {
    if(rs.length < 2) return;
    const byDecl = k.includes('|d|'), byInv = k.includes('|i|');
    for(let i = 0; i < rs.length; i++) for(let j = i + 1; j < rs.length; j++){
      const a = rs[i], b = rs[j], pk = dupPairKey(a.id, b.id);
      if(seen.has(pk) || not.has(pk)) continue;
      if(!byDecl){
        const da = tail(a.refNo), dbb = tail(b.refNo);
        if(da && dbb && da !== dbb) continue;                                   // 분할·정정: 신고번호가 다름
        if(typeof caseCode === 'function' && caseCode(a.type) !== caseCode(b.type)) continue;
      }
      seen.add(pk);
      if(byInv){ const ba = tail(a.bl), bb = tail(b.bl); if(ba && bb && ba !== bb) continue; }   // 인보이스가 같아도 B/L이 다르면 분할 선적
      out.push({a, b, lvl:byDecl ? 3 : 1, why:byDecl ? `신고번호 같음 (${a.refNo})` : byInv ? `인보이스 번호 같음 (${ivNo[k.split('|i|')[1]] || ''})` : `B/L 같음 (${a.bl})`});
    }
  });
  return out.sort((x, y) => y.lvl - x.lvl);
}
function recKeepFirst(a, b){ return (b.caseNo ? 1 : 0) - (a.caseNo ? 1 : 0) || String(a.createdAt || a.startDate || '').localeCompare(String(b.createdAt || b.startDate || '')); }
function mergeRecords(keepId, goneId){
  const keep = db.records.find(r => r.id === keepId), gone = db.records.find(r => r.id === goneId);
  if(!keep || !gone || keep === gone) return null;
  const log = {id:uid(), at:nowIso(), by:me ? me.id : '', keep:keep.id, keepBefore:clone(keep), gone:clone(gone), moved:{}};
  const uniq = (a, b, key) => { const m = new Map((a || []).map(x => [key(x), x])); (b || []).forEach(x => { if(!m.has(key(x))) m.set(key(x), clone(x)); }); return [...m.values()]; };
  keep.mails = uniq(keep.mails, gone.mails, x => x.id).sort((x, y) => String(x.date).localeCompare(String(y.date)));
  keep.files = uniq(keep.files, gone.files, x => x.id || x.name);
  keep.refs = uniq(keep.refs, gone.refs, x => String(x.no).toUpperCase());
  keep.tags = [...new Set([...(keep.tags || []), ...(gone.tags || [])])];
  keep.links = [...new Set([...(keep.links || []), ...(gone.links || [])])];
  const mergeCk = (a, b) => { const m = new Map((a || []).map(x => [x.text, x])); (b || []).forEach(x => { const y = m.get(x.text); if(!y) m.set(x.text, clone(x)); else if(x.done && !y.done){ y.done = true; if(x.doneAt) y.doneAt = x.doneAt; } }); return [...m.values()]; };
  keep.checklist = mergeCk(keep.checklist, gone.checklist); keep.docs = mergeCk(keep.docs, gone.docs);
  keep.deadlines = uniq(keep.deadlines, gone.deadlines, x => x.kind + '|' + x.due);
  keep.history = [...(keep.history || []), ...(gone.history || []).map(h => ({...h, text:`[합친 기록] ${h.text}`}))].sort((x, y) => String(x.at).localeCompare(String(y.at))).slice(-60);
  keep.certRead = {...(gone.certRead || {}), ...(keep.certRead || {})};
  keep.stage = {...(gone.stage || {}), ...(keep.stage || {})};
  ['bl', 'refNo', 'itemId', 'summary', 'assignee', 'fee', 'via', 'billTo', 'procId', 'cargoNo', 'unipass', 'lawSnap'].forEach(k => { if((keep[k] === undefined || keep[k] === null || keep[k] === '') && gone[k]) keep[k] = clone(gone[k]); });
  if(gone.special && !keep.special){ keep.special = true; keep.specialNote = gone.specialNote || keep.specialNote; }
  else if(gone.specialNote && keep.specialNote !== gone.specialNote && keep.special) keep.specialNote = [keep.specialNote, gone.specialNote].filter(Boolean).join('\n');
  if(keep.status !== '완료' && gone.status === '완료'){ keep.status = '완료'; keep.date = gone.date || keep.date; }
  if(gone.startDate && (!keep.startDate || gone.startDate < keep.startDate)) keep.startDate = gone.startDate;
  addHist(keep, `기록 합침: ‘${gone.caseNo ? gone.caseNo + ' ' : ''}${gone.title}’ (같은 ${String(gone.refNo || '').length && gone.refNo === keep.refNo ? '신고번호' : 'B/L'})`);
  keep.updatedAt = nowIso();
  db.records = db.records.filter(r => r.id !== gone.id);
  Object.keys(db).forEach(k => {
    if(k === 'records' || MERGE_SKIP.has(k) || k === 'recMergeLog') return;
    const v = db[k];
    if(Array.isArray(v)) v.forEach((x, i) => { if(x && typeof x === 'object' && refSwap(x, gone.id, keep.id)) (log.moved[k] = log.moved[k] || []).push(entKey(x, i)); });
    else if(v && typeof v === 'object'){ const mv = []; Object.keys(v).forEach(k2 => { const x = v[k2]; if(x === gone.id){ v[k2] = keep.id; mv.push(k2); } else if(x && typeof x === 'object' && refSwap(x, gone.id, keep.id)) mv.push(k2); }); if(mv.length) (log.maps = log.maps || {})[k] = mv; }
  });
  db.records.forEach(r => { if(r !== keep && refSwap(r, gone.id, keep.id)) (log.moved.records = log.moved.records || []).push('id:' + r.id); });   // 다른 기록의 연결(linkTo·linkFrom)
  db.recMergeLog = [...(db.recMergeLog || []), log].slice(-30);
  if(typeof autoLog === 'function') autoLog('recmerge', 1);
  if(typeof addAlert === 'function') addAlert({key:'recmerge-' + log.id, kind:'recmerge', ttype:'rec', tid:keep.id, logId:log.id, title:`기록 합침: ${keep.caseNo || ''} ${keep.title}`.slice(0, 120), text:`‘${gone.title}’을(를) 합쳤습니다. 단계·신고번호·수수료가 맞는지 확인하세요. 잘못 합쳤으면 되돌리기.`});
  return log;
}
function unmergeRecords(logId){
  const log = (db.recMergeLog || []).find(x => x.id === logId);
  if(!log || db.records.some(r => r.id === log.gone.id)) return false;
  const i = db.records.findIndex(r => r.id === log.keep);
  if(i >= 0) db.records[i] = clone(log.keepBefore); else db.records.push(clone(log.keepBefore));
  db.records.push(clone(log.gone));
  Object.keys(log.moved).forEach(k => {
    const v = k === 'records' ? db.records : db[k], keys = new Set(log.moved[k]);
    if(Array.isArray(v)) v.forEach((x, j) => { if(x && typeof x === 'object' && x.id !== log.keep && x.id !== log.gone.id && (keys.has(entKey(x, j)) || (x.id && [...keys].some(q => q.split('|')[0] === 'id:' + x.id)))) refSwap(x, log.keep, log.gone.id); });
  });
  Object.keys(log.maps || {}).forEach(k => { const v = db[k]; if(!v) return; log.maps[k].forEach(k2 => { if(v[k2] === log.keep) v[k2] = log.gone.id; else if(v[k2] && typeof v[k2] === 'object') refSwap(v[k2], log.keep, log.gone.id); }); });
  db.recMergeLog = db.recMergeLog.filter(x => x.id !== logId);
  db.settings.recNotDup = [...new Set([...(db.settings.recNotDup || []), dupPairKey(log.keep, log.gone.id)])];
  (db.alerts || []).forEach(a => { if(a.logId === logId) a.status = 'done'; });
  return true;
}

/* ---------- 11/16 업체 판별 규칙 (A1) ----------
   사업자번호는 숫자 10자리로 비교하고 검증식으로 형식만 확인(실제 업체 확인은 아님).
   번호 같음 → 그 업체(same: 정보도 같음 / update: 상호·주소 등이 다름)
   상호 같고 번호 다름 → 자동으로 합치지 않음(conflict: 별도 업체 후보)
   상호 같고 한쪽 번호 없음 → 연결 후보(link)
   번호가 검증식에 안 맞음 → check(확인 필요) · 모두 새로움 → new */
function bizKey(s){ const d = String(s || '').replace(/[^0-9]/g, ''); return d.length === 10 ? d : ''; }
function bizValid(s){
  const d = bizKey(s); if(!d) return false;
  const n = d.split('').map(Number), w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = w.reduce((a, x, i) => a + x * n[i], 0); sum += Math.floor(n[8] * 5 / 10);
  return (10 - sum % 10) % 10 === n[9];
}
function bizFmt(s){ const d = bizKey(s); return d ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : String(s || ''); }
function bizMatch(it){
  const bk = bizKey(it.biz), nk = normName(it.name || '');
  if(it.biz && bk && !bizValid(bk)) {
    const byB = db.clients.find(c => bizKey(c.bizNo) === bk);
    return {kind:'check', c:byB || null, why:'사업자번호 검증식 불일치 — 글자 인식 오류일 수 있음'};
  }
  if(bk){ const c = db.clients.find(x => bizKey(x.bizNo) === bk); if(c) return {kind:nk && normName(c.name) !== nk ? 'update' : 'same', c, why:'사업자번호 일치'}; }
  const byName = nk ? db.clients.filter(c => normName(c.name) === nk) : [];
  if(byName.length){
    const noBiz = byName.find(c => !bizKey(c.bizNo));
    if(noBiz || !bk) return {kind:'link', c:noBiz || byName[0], why:'상호 같음 · 한쪽 사업자번호 없음'};
    return {kind:'conflict', c:byName[0], why:`상호 같지만 사업자번호 다름(${bizFmt(byName[0].bizNo)}) — 다른 업체·지점일 수 있음`};
  }
  return {kind:'new', c:null, why:''};
}

/* ---------- 11/16 담당자 확정·후보 (A4) ----------
   p.st 'cand' = 메일에서 찾았지만 소속 미확인(빈도는 정렬에만). 확정 담당자만 업체 알아보기(clientCands)의 강한 근거로 씀. */
function contactOk(p){ return p && p.st !== 'cand'; }
function confirmedContacts(c){ return ((c && c.contacts) || []).filter(contactOk); }
function clientOwnDomains(c){ return kwList(c).filter(k => k.startsWith('@')).map(k => k.slice(1).toLowerCase()); }
/* 메일 스캔 결과를 넣을 때: 업체 도메인 주소·검색어에 든 주소·직접 고른 것만 확정, 나머지는 후보 */
function contactStatus(c, email, picked){
  const e = String(email || '').toLowerCase(), d = e.split('@')[1] || '';
  if(picked) return 'ok';
  if(clientOwnDomains(c).includes(d) || kwList(c).map(k => k.toLowerCase()).includes(e)) return 'ok';
  return 'cand';
}
/* 한 번 정리(11/16): 예전에 자동으로 들어간 담당자 중 다른 업체 도메인·포워더 도메인·여러 업체에 같이 있는 주소는 후보로 내림 */
function demoteContacts(){
  if(db.settings.ccTrim === '20261116') return 0;
  const domOwner = new Map(), addrN = new Map();
  db.clients.forEach(c => { clientOwnDomains(c).forEach(d => { if(!domOwner.has(d)) domOwner.set(d, new Set()); domOwner.get(d).add(c.id); });
    (c.contacts || []).forEach(p => { const e = String(p.email || '').toLowerCase(); if(e) addrN.set(e, (addrN.get(e) || 0) + 1); }); });
  const fwdDoms = new Set(db.clients.filter(c => typeof isFwd === 'function' && isFwd(c)).flatMap(clientOwnDomains));
  let n = 0;
  db.clients.forEach(c => (c.contacts || []).forEach(p => {
    if(p.st) return;
    const e = String(p.email || '').toLowerCase(), d = e.split('@')[1] || '';
    const own = clientOwnDomains(c).includes(d), other = domOwner.has(d) && !domOwner.get(d).has(c.id);
    if(!own && (other || (fwdDoms.has(d) && !(typeof isFwd === 'function' && isFwd(c))) || (addrN.get(e) || 0) > 1)){ p.st = 'cand'; n++; }
  }));
  db.settings.ccTrim = '20261116';
  return n;
}

/* ---------- 11/16 e 업체 정리 (업체등록-정리방안 A·B·E): 상태(확정·임시·보관)·별칭·문제별 정리·기준 목록 CSV ---------- */
let clientClean = false, ccTab = 'all', ccPage = 0;
const CL_STATE = {ok:'확정', temp:'임시', arch:'보관'};
const CC_ISSUE = {nobiz:'사업자번호 없음', badbiz:'번호 검증 오류', samebiz:'같은 번호 2곳 이상', name:'상호 불일치', ntsv:'국세청 진위 불일치', similar:'이름 비슷(중복 후보)', closed:'휴·폐업', role:'역할 미정(의뢰처로 쓰임)', norec:'기록 0건'};
/* 11/17 공식 상호: UNI-PASS 통관고유부호 등록 상호(c.ext.conm) 또는 국세청 진위확인(상호만 다름)과 지금 이름이 다르면 '상호 불일치'. '지금 이름 유지'는 c.nameOk에 그때 공식 상호를 기억 */
function officialName(c){ return String(((c.ext || {}).conm) || '').trim(); }
function nameMismatch(c){ const o = officialName(c), v = (c.ext || {}).ntsv || {};
  if(o && dupNameKey(o) !== dupNameKey(c.name) && c.nameOk !== o) return true;
  return v.nameOk === false && (v.sent || {}).n === c.name && c.nameOk !== 'nts:' + c.name; }
function clientState(c){ if(c.archived) return 'arch'; if(c.role === 'buyer') return 'ok'; return (bizKey(c.bizNo) && bizValid(c.bizNo)) || String(c.ecm || '').trim() ? 'ok' : 'temp'; }
function clientCleanCtx(){
  const bizCount = new Map(), recN = new Map(), last = new Map(), viaIds = new Set(), dup = new Map();
  db.clients.forEach(c => { const k = bizKey(c.bizNo); if(k && !c.archived) bizCount.set(k, (bizCount.get(k) || 0) + 1); });
  db.records.forEach(r => { recN.set(r.clientId, (recN.get(r.clientId) || 0) + 1); const d = r.date || r.startDate || ''; if(d > (last.get(r.clientId) || '')) last.set(r.clientId, d); if(r.via) viaIds.add(r.via); });
  try{ dupCandidates().forEach(x => { if(x.a.archived || x.b.archived) return; [[x.a, x.b], [x.b, x.a]].forEach(([p, q]) => { if(!dup.has(p.id)) dup.set(p.id, []); dup.get(p.id).push({c:q, why:x.why.join(' · '), lvl:x.lvl}); }); }); }catch(e){}
  return {bizCount, recN, last, viaIds, dup};
}
function clientIssues(c, X){
  if(c.archived) return [];
  const out = [], k = bizKey(c.bizNo), nts = ((c.ext || {}).nts || {}).cd;
  if(c.role === 'buyer') return X.dup.has(c.id) ? ['similar'] : [];      // 12/20 P2-2 해외 바이어: 국내 사업자번호·기록 없음이 정상
  if(!k) out.push('nobiz'); else if(!bizValid(c.bizNo)) out.push('badbiz');
  if(k && X.bizCount.get(k) > 1) out.push('samebiz');
  if(nameMismatch(c)) out.push('name');
  if(((c.ext || {}).ntsv || {}).valid === '02') out.push('ntsv');
  if(X.dup.has(c.id)) out.push('similar');
  if(nts === '02' || nts === '03') out.push('closed');
  if(!c.role && X.viaIds.has(c.id) && !isFwd(c)) out.push('role');
  if(!X.recN.get(c.id)) out.push('norec');
  return out;
}
function clientCleanHTML(){
  const X = clientCleanCtx(), all = sortedClients(), rows = all.map(c => ({c, st:clientState(c), is:clientIssues(c, X)}));
  const n = k => k === 'all' ? rows.filter(x => x.st !== 'arch').length : k === 'arch' ? rows.filter(x => x.st === 'arch').length : k === 'temp' ? rows.filter(x => x.st === 'temp').length : rows.filter(x => x.is.includes(k)).length;
  const tabs = [['all', '전체'], ['temp', '임시(번호 없음·미확인)'], ...Object.entries(CC_ISSUE).filter(([k]) => k !== 'nobiz'), ['arch', '보관']];
  if(ccTab !== 'all' && !n(ccTab)) ccTab = 'all';
  const list = rows.filter(x => ccTab === 'all' ? x.st !== 'arch' : ccTab === 'arch' ? x.st === 'arch' : ccTab === 'temp' ? x.st === 'temp' : x.is.includes(ccTab))
    .sort((a, b) => b.is.length - a.is.length || a.c.name.localeCompare(b.c.name, 'ko'));
  if(ccPage * 20 >= list.length) ccPage = Math.max(0, Math.ceil(list.length / 20) - 1);
  const st = {ok:'', temp:' warn', arch:''};
  const btn = (attr, id, l, strong) => `<button class="mini${strong ? ' strong' : ''}" data-${attr}="${esc(id)}">${l}</button>`;
  const row = ({c, st:s, is}) => {
    const d = X.dup.get(c.id) || [], acts = [];
    if(s === 'arch') acts.push(btn('cc-unarch', c.id, '보관 해제'));
    else {
      if(is.includes('nobiz') || is.includes('badbiz')) acts.push(btn('biz-pick', c.id, '등록증에서 채우기', true) + btn('cc-biz', c.id, '번호 입력'));   // 11/20 파일 이름 검색 → 그 파일만 읽기
      if(is.includes('name')){ if(officialName(c) && dupNameKey(officialName(c)) !== dupNameKey(c.name)) acts.push(btn('cc-offname', c.id, '공식 상호로', true)); acts.push(btn('cc-nameok', c.id, '지금 이름 유지')); }
      if(is.includes('samebiz') || is.includes('similar') || is.includes('norec')) acts.push(btn('cc-merge', c.id, '다른 업체에 합치기', is.includes('samebiz')));
      if(is.includes('role')) acts.push(btn('cc-role', c.id + '|fwd', '포워더') + btn('cc-role', c.id + '|shipper', '화주'));
      if(is.includes('norec') || is.includes('closed')) acts.push(btn('cc-arch', c.id, '보관'));
    }
    if(isAdmin() && clientEmpty(c)) acts.push(`<button class="mini danger-lite" data-cc-del="${esc(c.id)}" title="기록·품목·절차·견적이 하나도 없는 업체만 삭제할 수 있습니다">삭제</button>`);
    acts.push(`<button class="mini" data-edit-client="${esc(c.id)}">수정</button>`);
    return `<tr><td><button class="linkish" data-go="client" data-id="${esc(c.id)}"><b>${esc(c.name)}</b></button>${officialName(c) && dupNameKey(officialName(c)) !== dupNameKey(c.name) ? `<div class="hint">공식 상호(UNI-PASS) <b>${esc(officialName(c))}</b></div>` : ''}${((c.ext || {}).ntsv || {}).nameOk === false && (c.ext.ntsv.sent || {}).n === c.name ? '<div class="hint">국세청: 상호만 다름(사업자번호·대표자·개업일 일치)</div>' : ((c.ext || {}).ntsv || {}).valid === '02' ? '<div class="hint">국세청: 대표자·개업일 불일치</div>' : ((c.ext || {}).ntsv || {}).valid === '01' ? '<div class="hint">국세청 진위 일치</div>' : ''}${(c.aliases || []).length ? `<div class="hint">별칭 ${esc(c.aliases.join(', '))}</div>` : ''}${d.length ? `<div class="hint">비슷: ${d.slice(0, 2).map(x => esc(x.c.name)).join(', ')}</div>` : ''}</td>
      <td>${c.bizNo ? `${esc(bizFmt(c.bizNo))}${bizKey(c.bizNo) && bizValid(c.bizNo) ? '' : ' <span class="kc-chip bad">검증 오류</span>'}` : '<span class="hint">-</span>'}${c.ecm ? `<div class="hint">통관부호 ${esc(c.ecm)}</div>` : ''}</td>
      <td><span class="kc-chip${st[s]}">${CL_STATE[s]}</span></td><td>${c.role === 'fwd' || (!c.role && isFwd(c)) ? '포워더' : c.role === 'shipper' ? '화주' : c.role === 'buyer' ? '해외 바이어' : '<span class="hint">-</span>'}</td>
      <td>${X.recN.get(c.id) || 0}${X.last.get(c.id) ? `<div class="hint">${esc(X.last.get(c.id))}</div>` : ''}</td>
      <td>${is.map(k => `<span class="tag chk">${esc(CC_ISSUE[k])}</span>`).join(' ') || (s === 'arch' ? `<span class="hint">${esc((c.archived || {}).why || '')} ${esc((c.archived || {}).at || '')}</span>` : '<span class="hint">문제 없음</span>')}</td>
      <td class="cc-acts">${acts.join('')}</td></tr>`;
  };
  return `<header class="client-head"><div><h2>업체 정리</h2><p class="client-meta">한 회사 = 한 업체(기준: 사업자등록번호, 보조: 통관고유부호). 약칭·영문명·옛 상호는 별칭으로, 거래가 끝난 업체는 보관으로 정리합니다.</p></div>
      <div class="client-act"><button class="ghost" data-biz-import title="사업자등록증 폴더에 새로 올라오거나 바뀐 파일만 읽어 반영합니다(읽어 둔 파일은 다시 읽지 않음). 업체 하나는 줄의 ‘등록증에서 채우기’">새 사업자등록증 반영</button><button class="ghost" data-client-ext="all">업체 정보 일괄 확인</button><button class="ghost" data-client-dup>중복 점검</button><button class="ghost" data-cc-csv>기준 목록 CSV</button><button class="primary" data-clist-clean>목록으로</button></div></header>
    <p class="hint">확정 ${rows.filter(x => x.st === 'ok').length} · 임시 ${n('temp')} · 보관 ${n('arch')} — 순서: ① 새 사업자등록증 반영·줄마다 ‘등록증에서 채우기’로 번호 채우기 → ② 업체 정보 일괄 확인(통관고유부호·휴폐업) → ③ 아래 문제별로 합치기·보관 → ④ 기준 목록 CSV로 월 1회 점검.</p>
    <div class="tabs">${tabs.map(([k, l]) => { const c = n(k); return c || k === 'all' ? `<button class="tab${ccTab === k ? ' on' : ''}${['samebiz', 'badbiz', 'closed'].includes(k) && c ? ' act' : ''}" data-cc-tab="${k}">${esc(l)} <span class="cnt">${c}</span></button>` : ''; }).join('')}</div>
    ${list.length ? `<div class="table-wrap"><table class="grid cc-table"><thead><tr><th>업체·별칭</th><th>사업자번호</th><th>상태</th><th>역할</th><th>기록</th><th>문제</th><th>처리</th></tr></thead><tbody>${list.slice(ccPage * 20, ccPage * 20 + 20).map(row).join('')}</tbody></table></div>${pagerHTML('cc-page', ccPage, list.length)}` : '<p class="empty">해당하는 업체가 없습니다.</p>'}`;
}
function openBizInput(c){
  openDialog({title:`사업자번호 입력 — ${c.name}`, saveLabel:'저장',
    body:`<label>사업자등록번호<input name="biz" value="${esc(c.bizNo || '')}" placeholder="000-00-00000" autofocus></label><p class="hint" data-x="msg">번호를 넣으면 검증식과 같은 번호 업체를 확인합니다. 같은 번호 업체가 있으면 합치기를 권합니다.</p>`,
    onOpen(f){ const i = f.elements.namedItem('biz'), m = f.querySelector('[data-x="msg"]'); i.addEventListener('input', () => { const k = bizKey(i.value), o = k && db.clients.find(x => x.id !== c.id && bizKey(x.bizNo) === k);
      m.textContent = !k ? '숫자 10자리' : !bizValid(i.value) ? '⚠ 검증식 오류 — 번호를 다시 확인하세요' : o ? `같은 번호 업체: ${o.name} — 저장 후 ‘다른 업체에 합치기’로 합치세요` : '검증식 통과'; }); },
    onSave(fd){
      const v = String(fd.get('biz') || '').trim(); if(v && !bizKey(v)){ toast('숫자 10자리로 넣으세요.'); return false; }
      const old = c.bizNo || ''; c.bizNo = v ? bizFmt(v) : ''; c.manualAt = {...(c.manualAt || {}), bizNo:today()};
      c.bizHist = [...(c.bizHist || []), {at:nowIso(), by:me ? me.id : '', how:'업체 정리에서 입력', changes:[{k:'사업자번호', old, nw:c.bizNo}]}].slice(-20); c.updatedAt = nowIso();
      if(c.bizNo && (db.settings.mail || {}).endpoint && typeof checkClientsExt === 'function') setTimeout(() => checkClientsExt([c], true), 600);
      return true;
    }});
}
function openMergeInto(c){
  const X = clientCleanCtx(), k = bizKey(c.bizNo);
  const pref = [...db.clients.filter(x => x.id !== c.id && k && bizKey(x.bizNo) === k), ...(X.dup.get(c.id) || []).map(x => x.c)].filter((x, i, a) => !x.archived && a.findIndex(y => y.id === x.id) === i);
  const rest = sortedClients().filter(x => x.id !== c.id && !x.archived && !pref.includes(x));
  const st = dupStats(c);
  openDialog({title:`‘${c.name}’을(를) 다른 업체에 합치기`, saveLabel:'합치기',
    body:`<p class="hint">‘${esc(c.name)}’의 기록 ${st.rec}건 · 품목 ${st.item}개 · 절차 ${st.proc}건이 고른 업체로 옮겨지고, ‘${esc(c.name)}’은 그 업체의 <b>별칭</b>·검색어로 남습니다. 업체 화면의 ‘합친 업체’에서 되돌릴 수 있습니다.</p>
      ${pref.length ? `<p><b>추천</b></p>${pref.map((x, i) => `<label class="check"><input type="radio" name="to" value="${esc(x.id)}"${i ? '' : ' checked'}> ${esc(x.name)} <span class="hint">${esc(x.bizNo || '번호 없음')} · 기록 ${X.recN.get(x.id) || 0}${(X.dup.get(c.id) || []).find(d => d.c.id === x.id) ? ' · ' + esc((X.dup.get(c.id) || []).find(d => d.c.id === x.id).why) : k && bizKey(x.bizNo) === k ? ' · 사업자번호 같음' : ''}</span></label>`).join('')}` : ''}
      <label>다른 업체에서 고르기<select name="to2">${opts([['', pref.length ? '(위 추천 사용)' : '업체 고르기'], ...rest.map(x => [x.id, x.name])], '')}</select></label>`,
    onSave(fd){
      const to = fd.get('to2') || fd.get('to'); const keep = db.clients.find(x => x.id === to); if(!keep){ toast('합칠 업체를 고르세요.'); return false; }
      if(!confirm(`‘${c.name}’을(를) ‘${keep.name}’에 합칠까요?`)) return false;
      if(!mergeClients(keep.id, c.id)){ toast('합치지 못했습니다.'); return false; }
      toast(`‘${c.name}’을(를) ‘${keep.name}’에 합쳤습니다(별칭으로 남음).`); return true;
    }});
}
/* 삭제는 연결된 자료가 하나도 없는 업체만 (관리자) — 자료가 있으면 합치기·보관 */
function clientEmpty(c){ const s = dupStats(c); return !s.rec && !s.item && !s.proc && !(db.inquiries || []).some(q => q.clientId === c.id) && !(db.quotes || []).some(q => q.clientId === c.id); }
/* [공식 상호로]: 이름을 공식 상호로, 예전 이름은 별칭·검색어로 남겨 메일·자료 연결이 끊기지 않게 */
function applyOfficialName(c){
  const nw = officialName(c), old = c.name; if(!nw || nw === old) return false;
  c.name = nw;
  c.aliases = [...new Set([...(c.aliases || []), old].map(x => String(x).trim()).filter(Boolean))].filter(x => dupNameKey(x) !== dupNameKey(nw));
  const kws = String(c.keyword || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
  if(!kws.some(k => k.toLowerCase() === old.toLowerCase())) c.keyword = [...kws, old].join(', ');
  c.nameOk = nw; c.nameSrc = {src:'UNI-PASS 통관고유부호 등록 상호', at:today()};
  c.bizHist = [...(c.bizHist || []), {at:nowIso(), by:me ? me.id : '', how:'공식 상호로(UNI-PASS)', changes:[{k:'상호', old, nw}]}].slice(-20);
  c.updatedAt = nowIso();
  if(typeof aliasCache !== 'undefined' && aliasCache) aliasCache.n = -1;   // 약칭 표 다시 계산
  return old;
}
function clientCsv(){
  const X = clientCleanCtx(), cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['상호', '공식 상호(UNI-PASS)', '국세청 진위', '사업자번호', '번호 검증', '상태', '역할', '대표자', '주소', '통관고유부호', '국세청 상태', '관세 납부', '별칭', '검색어', '확정 담당자', '기록 수', '최근 업무', '문제'];
  const body = sortedClients().map(c => [c.name, officialName(c), (v => v.valid === '01' ? (v.nameOk === false ? '상호만 다름' : '일치') : v.valid === '02' ? '불일치' : '')(((c.ext || {}).ntsv) || {}), c.bizNo || '', bizKey(c.bizNo) ? (bizValid(c.bizNo) ? '통과' : '오류') : '', CL_STATE[clientState(c)], c.role === 'fwd' || (!c.role && isFwd(c)) ? '포워더' : c.role === 'shipper' ? '화주' : '',
    c.rep || '', c.address || '', c.ecm || '', ((c.ext || {}).nts || {}).stt || '', typeof payModeOf === 'function' && payModeOf(c.id) === 'monthly' ? '월별납부' : '', (c.aliases || []).join(', '), c.keyword || '',
    confirmedContacts(c).map(p => p.email).filter(Boolean).join(' '), X.recN.get(c.id) || 0, X.last.get(c.id) || '', clientIssues(c, X).map(k => CC_ISSUE[k]).join(', ')].map(cell).join(','));
  download(`BSGC-업체목록-${today()}.csv`, '﻿' + [head.map(cell).join(','), ...body].join('\r\n'), 'text/csv;charset=utf-8');
}
document.addEventListener('click', e => {
  if(!db || e.target.closest('dialog')) return;
  const t = e.target.closest('[data-clist-clean],[data-cc-tab],[data-cc-page],[data-cc-biz],[data-cc-merge],[data-cc-arch],[data-cc-unarch],[data-cc-role],[data-cc-csv],[data-cc-del],[data-cc-offname],[data-cc-nameok]'); if(!t) return;
  const d = t.dataset, cl = id => db.clients.find(x => x.id === id);
  if('clistClean' in d){ clientClean = !clientClean; ccPage = 0; renderView(); window.scrollTo(0, 0); return; }
  if('ccTab' in d){ ccTab = d.ccTab; ccPage = 0; renderView(); return; }
  if('ccPage' in d){ ccPage = Math.max(0, Number(d.ccPage) || 0); renderView(); return; }
  if('ccCsv' in d){ clientCsv(); return; }
  if('ccBiz' in d){ const c = cl(d.ccBiz); if(c) openBizInput(c); return; }
  if('ccMerge' in d){ const c = cl(d.ccMerge); if(c) openMergeInto(c); return; }
  if('ccArch' in d){ const c = cl(d.ccArch); if(c){ c.archived = {at:today(), by:me ? me.id : '', why:clientIssues(c, clientCleanCtx()).includes('closed') ? '휴·폐업' : '기록 없음'}; c.updatedAt = nowIso(); commit(); toast(`‘${c.name}’을(를) 보관했습니다(보관 탭에서 해제).`); } return; }
  if('ccUnarch' in d){ const c = cl(d.ccUnarch); if(c){ c.archived = null; c.updatedAt = nowIso(); commit(); } return; }
  if('ccDel' in d){ const c = cl(d.ccDel); if(!c || !isAdmin()) return; if(!clientEmpty(c)){ toast('연결된 기록·품목이 있어 삭제할 수 없습니다. 합치기나 보관을 쓰세요.'); return; }
    if(confirm(`‘${c.name}’을(를) 삭제할까요?\n기록·품목·절차·견적이 없는 업체입니다. 같은 회사가 따로 있으면 ‘다른 업체에 합치기’가 낫습니다(이름이 별칭으로 남음).`)){ db.clients = db.clients.filter(x => x.id !== c.id); commit(); toast(`‘${c.name}’을(를) 삭제했습니다.`); } return; }
  if('ccOffname' in d){ const c = cl(d.ccOffname); if(!c) return; const o = officialName(c);
    if(confirm(`‘${c.name}’ → ‘${o}’ (UNI-PASS 공식 상호)\n예전 이름은 별칭·검색어로 남아 메일·자료 연결은 그대로입니다. 바꿀까요?`)){ const old = applyOfficialName(c); if(old){ commit(); toast(`‘${old}’ → ‘${o}’. 예전 이름은 별칭으로 남았습니다.`); } } return; }
  if('ccNameok' in d){ const c = cl(d.ccNameok); if(!c) return; c.nameOk = officialName(c) && dupNameKey(officialName(c)) !== dupNameKey(c.name) ? officialName(c) : 'nts:' + c.name; c.updatedAt = nowIso(); commit(); toast(`‘${c.name}’ 이름을 그대로 둡니다(공식 상호가 다시 바뀌면 다시 표시).`); return; }
  if('ccRole' in d){ const [id, role] = d.ccRole.split('|'), c = cl(id); if(c){ c.role = role; c.updatedAt = nowIso(); commit(); toast(`‘${c.name}’을(를) ${role === 'fwd' ? '포워더' : '화주'}로 정했습니다.`); } return; }
});

/* 12/28 ① 확실한 같은 업체는 자동으로 합침(되돌리기: 업체 정리 › 합친 기록). 조건 — 없어질 쪽은 사업자번호가 없고, 남을 쪽은 사업자번호가 있으며,
   근거가 ⓐ 없어질 쪽 기록의 필증 화주 사업자번호가 남을 쪽(그리고 그 업체 기록 중 다른 업체를 가리키는 필증이 없음) 또는 ⓑ 영문 약자=한글 읽기 + 메일 도메인·필증 이름 같은 근거 하나 더.
   '다른 업체'로 표시한 짝(clientNotDup)·해외 바이어·포워더↔화주 짝은 건드리지 않음. 한 번에 5쌍까지 */
let autoMergeKey = '';
function autoMergeClients(){
  if(!db || (typeof isAutoPc === 'function' && !isAutoPc())) return 0;
  const key = `${today()}|${db.clients.length}|${db.records.length}|${(db.settings.clientNotDup || []).length}`; if(autoMergeKey === key) return 0; autoMergeKey = key;   // 업체·기록 수가 바뀌었거나 날이 바뀔 때만(업체 짝 비교는 무거움)
  const cbl = certBizLinks(); let n = 0; const done = [];
  dupCandidates().filter(x => x.lvl >= 2).forEach(x => {
    if(n >= 5) return;
    const a = db.clients.find(c => c.id === x.a.id), b = db.clients.find(c => c.id === x.b.id); if(!a || !b || a.archived || b.archived) return;
    if(a.role === 'buyer' || b.role === 'buyer' || isFwd(a) !== isFwd(b)) return;
    const ba = bizDigits(a.bizNo).length === 10, bb = bizDigits(b.bizNo).length === 10; if(ba === bb) return;
    const [keep, gone] = ba ? [a, b] : [b, a];
    const links = cbl.get(gone.id) || new Map(), toKeep = links.get(keep.id) || 0, toOther = [...links.entries()].filter(([id]) => id !== keep.id).reduce((s, [, v]) => s + v, 0);
    const acro = x.why.some(w => /^영문 약자/.test(w)), more = x.why.some(w => /도메인|필증|통관고유부호|검색어/.test(w));
    if(!((toKeep >= 1 && !toOther) || (acro && more))) return;
    const lg = mergeClients(keep.id, gone.id); if(!lg) return;
    lg.auto = true; lg.why = x.why.join(' · '); n++; done.push(`${gone.name} → ${keep.name}`);
  });
  if(n && typeof logProc === 'function') logProc('move', `같은 업체 자동 합치기 ${n}쌍: ${done.join(' / ')} (되돌리기: 업체 정리 › 합친 기록)`);
  return n;
}
