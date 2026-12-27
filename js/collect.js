'use strict';
/* ---------- 자동 수집 (수입·수출 폴더 신규 업로드 + 메일 매칭) ---------- */
function collectApi(params){
  const cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token) return Promise.reject(new Error('Apps Script 주소와 토큰이 없습니다'));
  return gasGet(cfg, params, {long:true}).then(j => { if(!j.ok) throw new Error(j.error || '응답 오류'); return j; });   // 12/20 보안: POST 본문
}
function matchClientText(text){ return findClient(text); }
function caseFromItems(c, group){
  const f = group[0], specials = [...new Set(group.flatMap(x => x.special || []))];
  const mail = group.find(x => x.mail) ? group.find(x => x.mail).mail : null;
  const links = [...new Set([...group.map(x => x.link), mail && mail.link].filter(u => safeUrl(u)))];
  return {
    id:uid(), clientId:c.id, type: f.kind === '수출' ? '수출신고' : f.kind === '수입' ? '수입통관' : /FTA/.test(f.kind) ? (FTA_POST_RE.test(f.kind + ' ' + (f.name || '')) ? 'FTA 사후적용' : 'FTA 원산지증명') : '기타', status:'완료',
    startDate: f.created, date: group.map(x => x.created).sort().slice(-1)[0],
    bl: f.bl || '', refNo: f.declNo || '', fee:null, itemId:'',
    title: ['수입','수출'].includes(f.kind) ? `[${f.kind}] ${f.bl || f.declNo || f.name.replace(/\.[^.]+$/, '')}` : `[${f.kind}] 자료 갱신 ${group.length}건 (${today()})`,
    summary: (mail ? `메일: ${mail.subject} (${mail.date})\n${mail.snippet || ''}\n` : '') + '자료: ' + group.map(x => x.name).join(', '),
    special: specials.length > 0,
    specialNote: specials.length ? `자동 수집에서 특이 절차로 보이는 자료가 확인됨: ${specials.join(', ')}. 내용을 확인해 무엇이 달랐는지 보완하세요.` : '',
    tags: ['자동수집', ...specials], links, checklist:[], docs:[], deadlines:[], reflected:[],
    files: group.map(x => ({id:x.id, name:x.name, link:x.link || '', date:x.created || '', ...(x.ver ? {ver:x.ver} : {})})),
    assignee: clientAssignee(c.id), history: [{at:nowIso(), by:'', text:'자동 수집으로 생성'}],
    createdAt: nowIso(), updatedAt: nowIso(), createdBy: 'auto'
  };
}
/* 11/15: 폴더 자료로 새로 만든 기록 — 수리 후 필증 보관 폴더라 지난 자료는 '완료', 30일 안 자료는 진행 중(수입 통관완료·수출 수리완료 단계 = 정산 대기) */
const COLLECT_OPEN_DAYS = 30;
function collectNewRecord(c, group){
  const r = caseFromItems(c, group), last = String(r.date || '').slice(0, 10);
  if(!['수입통관','수출신고'].includes(r.type) || !last) return r;
  if(daysLeft(last) < -COLLECT_OPEN_DAYS){ r.history.push({at:nowIso(), by:'', text:`폴더 자료 기준 완료(${COLLECT_OPEN_DAYS}일 지난 보관 자료 — 실제 처리일·정산은 확인 전)`}); r.collectDone = true; return r; }
  /* 11/15 b ④: 단계는 '확인 필요'로 — 날짜는 자료를 올린 날일 뿐. UNI-PASS·필증 읽기 결과가 오면 그 날짜로 확정(setStage 등급 올림) */
  const k = r.type === '수출신고' ? 'accept' : 'customs';
  r.status = '진행중'; r.date = '';
  r.stage = {[k]:last, [k + 'By']:'자동 수집: 필증 자료(올린 날 기준, UNI-PASS 확인 전)', [k + 'Lv']:'chk', [k + 'Src']:{file:group.map(x => x.id).filter(Boolean)}};
  r.history.push({at:nowIso(), by:'', text:`${COLLECT_OPEN_DAYS}일 안 자료 — 진행 중으로 생성(${k === 'accept' ? '수리완료' : '통관완료'}? 확인 필요, 정산 대기). UNI-PASS·필증으로 확인되면 실제 날짜로 확정`});
  return r;
}
/* 신고번호·B/L로 기존 기록 찾기: 파일명이 '123456X.pdf'처럼 신고번호 뒷자리뿐이어도 UNI-PASS로 채워진 기록의 신고번호(12345-26-123456X)와 맞춤 */
const refTail = s => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
/* 기록의 식별번호 전부(대표 B/L·신고번호 + 분할·정정으로 추가된 refs). kind: 'decl' | 'bl' | 없으면 전부 */
function recKeys(r, kind){
  const refs = (r.refs || []).filter(x => !kind || x.kind === kind || (kind === 'bl' && x.kind === 'etc')).map(x => x.no);
  return (kind === 'decl' ? [r.refNo, ...refs] : kind === 'bl' ? [r.bl, ...refs] : [r.refNo, r.bl, ...refs]).filter(Boolean);
}
function refMatch(r, x){
  const d = refTail(x.declNo), b = refTail(x.bl);
  return (d.length >= 7 && recKeys(r, 'decl').map(refTail).some(rr => rr === d || rr.endsWith(d))) || (b.length >= 6 && recKeys(r, 'bl').map(refTail).includes(b));
}
/* 11/15 M-02: 같은 번호 기록이 여러 건이면 진행 중이 딱 1건일 때만 자동 선택. 그 밖에는 고르지 않음(cands로 확인함 '후보 여러 건') */
/* 11/15 b: 진행 중 1건이어도 자료의 업체(사업자번호·필증 수입자·파일명)가 그 기록 업체와 같다고 확인될 때만 자동. 모르면 확인함 */
function refLookup(x){
  const hits = db.records.filter(r => refMatch(r, x));
  if(hits.length <= 1) return {r:hits[0] || null, cands:hits};
  const open = hits.filter(r => r.status !== '완료');
  const c = clientByBiz(x.bizNo) || (x.party ? findClient(x.party) : null) || (x.name || x.path ? findClient(`${x.name || ''} ${x.path || ''} ${x.party || ''}`) : null);
  return {r:open.length === 1 && c && open[0].clientId === c.id ? open[0] : null, cands:hits.sort(byDateDesc)};
}
function recordByRef(x){ return refLookup(x).r; }
const ambCands = L => !L.r && L.cands.length > 1 ? L.cands.slice(0, 6).map(r => r.id) : null;
function collectText(x){ return `${x.name} ${x.path} ${x.party || ''} ${x.mail ? [x.mail.subject, x.mail.from, x.mail.snippet].filter(Boolean).join(' ') : ''}`; }
const bizDigits = s => String(s || '').replace(/[^0-9]/g, '');
function clientByBiz(biz){ const b = bizDigits(biz); return b.length === 10 ? db.clients.find(c => bizDigits(c.bizNo) === b) || null : null; }
/* 자료 묶음을 기록에 넣음: ① 신고번호·B/L이 같은 기록 → ② 파일명·폴더·연결 메일(보낸 사람 포함)로 업체 → ③ 못 찾으면 미분류 */
function assignItems(list){
  db.collectPending = db.collectPending || [];
  const groups = {}, attach = {}, logs = {};
  let pend = 0;
  list.forEach(x => {
    if(x.blockRec){ db.collectPending.push(x); pend++; return; }                                   // 사람이 기록에서 뗀 자료는 자동으로 다시 넣지 않음
    const L = refLookup(x), hit = L.r;
    if(hit){ (attach[hit.id] = attach[hit.id] || {r:hit, list:[]}).list.push(x); return; }
    if(ambCands(L)){ x.cands = ambCands(L); db.collectPending.push(x); pend++; return; }       // 후보 여러 건 → 사람이 고름
    const c = clientByBiz(x.bizNo) || matchClientText(collectText(x));
    if(!c){ db.collectPending.push(x); pend++; return; }
    const weekly = !['수입','수출'].includes(x.kind);
    if(weekly){ (logs[c.id + '|' + x.kind] = logs[c.id + '|' + x.kind] || {c, kind:x.kind, list:[]}).list.push(x); return; }   // BSGC-Backup = 백업: 케이스·실적 없이 업체 자료 갱신 이력만
    if(!refTail(x.bl) && !refTail(x.declNo)){ x.sug = c.id; db.collectPending.push(x); pend++; return; }               // 신고번호·B/L 없는 자료는 케이스를 만들지 않음(필증 읽기 뒤 다시 맞춤)
    const k = c.id + '|' + x.kind + '|' + (x.bl || x.declNo);
    (groups[k] = groups[k] || {c, list:[]}).list.push(x);
  });
  let made = 0, sp = 0, upd = 0, log = 0;
  Object.values(logs).forEach(g => { log += addClientUpdate(g.c, g.kind, g.list); });
  const merge = (ex, c, lst) => {
    markVersions(ex, lst);
    const nr = caseFromItems(c, lst);
    ex.links = [...new Set([...(ex.links || []), ...nr.links])];
    addFiles(ex, lst);
    if(nr.special && !ex.special){ ex.special = true; ex.specialNote = (ex.specialNote ? ex.specialNote + '\n' : '') + nr.specialNote; }
    ex.updatedAt = nowIso(); upd++;
  };
  Object.values(attach).forEach(({r, list:lst}) => merge(r, db.clients.find(c => c.id === r.clientId) || {id:r.clientId, name:''}, lst));
  Object.values(groups).forEach(({c, list:lst}) => {
    const f = lst[0];
    const ex = db.records.find(r => r.clientId === c.id && refMatch(r, f));
    if(ex) merge(ex, c, lst);
    else { const r = collectNewRecord(c, lst); db.records.push(r); made++; if(r.special) sp++; }
  });
  return {made, sp, upd, pend, log};
}
function applyCollected(items){
  db.collectSeen = db.collectSeen || [];
  const seen = new Set(db.collectSeen);
  const fresh = items.filter(x => !seen.has(x.id));
  if(!fresh.length) return null;
  const r = assignItems(fresh);
  fresh.forEach(x => db.collectSeen.push(x.id));
  if(db.collectSeen.length > 5000) db.collectSeen = db.collectSeen.slice(-5000);
  return r;
}
/* 미분류로 남은 자료를 지금 기준(업체 검색어·담당자 메일·UNI-PASS 신고번호)으로 다시 맞춰 봄 */
function rematchPending(){
  const p = db.collectPending || [];
  if(!p.length) return null;
  db.collectPending = [];
  const r = assignItems(p);
  return r.made || r.upd || r.log ? r : (db.collectPending = p, null);
}
/* ---------- 필증 읽기 (목표 5): 기록·미분류 자료의 PDF를 Apps Script가 글자 인식으로 읽어 신고번호·B/L·품목(품명·HS·원산지·순중량)을 채운다 ----------
   한 번에 6개씩, 로그인 때와 '지금 확인' 때. 같은 파일은 다시 읽지 않는다(gs 캐시 + r.certRead). */
const CERT_HINT = /필증|면장|신고서|\d{5}-?\d{2}-?\d{6}|\b\d{6}[A-Z]\b|(^|[^A-Z])(EXP|IMP)[_-]?\d/i;
function certQueue(){
  const cut = addPeriod(today(), -60, 'd'), q = [];
  const errWait = (o, id) => { const e = (o.certErr || {})[id]; return e && e.n >= 3 && e.at === today(); };   // 3번 넘게 실패한 파일은 하루 한 번만 다시
  (db.collectPending || []).forEach(x => { if(/\.pdf$/i.test(x.name || '') && !x.certTried && x.id && !errWait(x, x.id)) q.push({id:x.id, pend:x, hint:CERT_HINT.test(x.name)}); });
  db.records.filter(r => r.status !== '완료' || recDate(r) >= cut || r.certAgain || r.certAgainRole).forEach(r => (r.files || []).forEach(f => {
    if(/\.pdf$/i.test(f.name || '') && f.id && String(f.id).length > 15 && !(r.certRead || {})[f.id] && !errWait(r, f.id)) q.push({id:f.id, rec:r, file:f, hint:CERT_HINT.test(f.name), fresh:!!(r.certAgainRole && !(r.certReread || {})[f.id] && db.settings.certSrvOld !== today())});
  }));
  return q.sort((a, b) => b.hint - a.hint).slice(0, 6);
}
/* 필증의 수입자·수출화주 업체 (11/12): 사업자번호 → 이름. 기록의 업체와 다르면 품목은 필증 쪽 업체에 넣는다(다른 업체 필증이 잘못 붙은 경우) */
/* 11/22 ①: 필증 화주 일치 방식 구분 — 'biz' 사업자번호 / 'name' 등록 이름 / 'fuzzy' 한 글자 다른 이름(글자 인식 오류 대비).
   유사 이름은 사업자번호와 같은 근거가 아님: 지금 기록의 업체를 확인할 때만 쓰고, 다른 업체로 옮기거나 새로 정하는 데는 쓰지 않음 */
function certPartyMatch(d){
  if(Array.isArray(d.parties) && d.parties.length){                       // 12/21: 역할을 읽은 필증은 주 역할(수입자·수출화주)로만
    const p = d.parties.find(x => x.role === (d.kind === 'E' ? '수출화주' : '수입자')); if(!p) return null;
    if(p.biz){ const c = clientByBiz(p.biz); if(c && c.role !== 'buyer') return {c, how:'biz'}; }
    if(p.name){ const c = findClient(p.name); if(c) return {c, how:'name'}; const f = fuzzyClient(p.name); if(f) return {c:f, how:'fuzzy'}; }
    return null;
  }
  if(d.bizNo){ const c = clientByBiz(d.bizNo); if(c) return {c, how:'biz'}; }
  if(d.party){ const c = findClient(d.party); if(c) return {c, how:'name'}; const f = fuzzyClient(d.party); if(f) return {c:f, how:'fuzzy'}; }
  return null;
}
function certParty(d, curId){ const m = certPartyMatch(d); return !m ? null : m.how !== 'fuzzy' || (curId && m.c.id === curId) ? m.c : null; }
/* 11/15: 필증 글자 인식이 업체 이름 한 글자를 틀린 경우(예: 가나다→가니다) — 4글자 이상 이름에서 한 글자만 다르고 후보가 하나일 때만 */
function fuzzyClient(name){
  const k = nameKey(name).replace(/\s/g, ''); if(k.length < 4) return null;
  const d1 = (a, b) => { if(a.length !== b.length) return 9; let n = 0; for(let i = 0; i < a.length; i++) if(a[i] !== b[i] && ++n > 1) return n; return n; };
  const hits = db.clients.filter(c => { const ck = nameKey(c.name).replace(/\s/g, ''); return ck.length >= 4 && d1(ck, k) === 1; });
  return hits.length === 1 ? hits[0] : null;
}
function itemFromLine(cid, ln, d){
  const nm = ln.trade || ln.name, hs = hsDigits(ln.hs);
  if(!nm && !hs) return null;
  const nk = nameKey(nm).replace(/\s/g, '');
  let it = db.items.find(i => i.clientId === cid && ((hs && hsDigits(i.hs) === hs && (!nk || nameKey(i.name).replace(/\s/g, '') === nk)) || (nk && nameKey(i.name).replace(/\s/g, '') === nk)));
  const k = d.kind === 'E' || d.kind === 'I' ? d.kind : '';
  if(it){ if(!it.hs && ln.hs){ it.hs = ln.hs; it.updatedAt = nowIso(); } if(!it.country && ln.origin) it.country = ln.origin; if(k && !(it.dirs || []).includes(k)){ it.dirs = [...(it.dirs || []), k]; it.updatedAt = nowIso(); } return {it, isNew:false}; }
  it = {id:uid(), clientId:cid, name:nm, hs:ln.hs || '', tariff:'', reqs:'', agency:'', model:ln.model || '', country:ln.origin || '', maker:'', dirs:k ? [k] : [],
    notes:`필증 ${d.declNo || ''}에서 자동 등록${ln.name && ln.name !== nm ? ` (품명 ${ln.name})` : ''}`, createdAt:nowIso(), updatedAt:nowIso(), createdBy:'auto'};
  db.items.push(it);
  return {it, isNew:true};
}
function applyCert2Rec(r, d, fname){
  const ch = [], pc0 = certParty(d, r.clientId), mine = !pc0 || pc0.id === r.clientId;
  if(d.declNo && !r.refNo){ r.refNo = d.declNo; r.refNoBy = {file:fname, at:today()}; ch.push('신고번호'); }
  else if(d.declNo && mine && addRef(r, d.declNo, 'decl', `필증 ${fname} — 분할·정정 신고번호`)) ch.push('추가 신고번호');   // 같은 케이스의 두 번째 신고번호는 버리지 않고 refs로
  if(d.bl && !r.bl){ r.bl = d.bl; r.blBy = {file:fname, at:today()}; ch.push('B/L'); }
  else if(d.bl && mine && addRef(r, d.bl, 'bl', `필증 ${fname}`)) ch.push('추가 B/L');
  if(d.cargoNo && !r.cargoNo){ r.cargoNo = d.cargoNo; ch.push('화물관리번호'); }
  const cl = db.clients.find(c => c.id === r.clientId);                  // 필증의 수입자·수출화주가 이 업체면 사업자번호를 업체 정보에 채움
  if(cl && d.bizNo && !bizDigits(cl.bizNo) && (findClient(d.party || '') === cl || clientByBiz(d.bizNo) === null && nameKey(d.party || '').replace(/\s/g, '').includes(nameKey(cl.name).replace(/\s/g, '')))){ cl.bizNo = d.bizNo; cl.updatedAt = nowIso(); ch.push('업체 사업자번호'); setTimeout(() => checkClientsExt([cl], true), 1500); }
  if(d.kind && caseCode(r.type) === 'X'){ r.type = d.kind === 'E' ? '수출신고' : '수입통관'; ch.push('유형'); }
  else if((d.kind === 'E' || d.kind === 'I') && caseCode(r.type) !== d.kind && mine && typeAuto(r) && retypeRecord(r, d.kind === 'E' ? '수출신고' : '수입통관', `필증 ${fname}`)) ch.push('유형 정정');   // 11/16
  r.certs = [...(r.certs || []).filter(x => x.declNo !== d.declNo), {file:fname, declNo:d.declNo, declDate:d.declDate, kind:d.kind, party:d.party, ...(d.bizNo ? {bizNo:d.bizNo} : {}), ...(Array.isArray(d.parties) ? {parties:d.parties.slice(0, 4)} : {}), ...(d.bl ? {bl:d.bl} : {}), partner:d.partner, country:d.country, terms:d.terms, lines:(d.lines || []).slice(0, 12), tax:d.tax || null}].slice(-10);
  if(d.kind === 'I' && d.tax && mine){                                   // 11/17 세액·징수형태: 부가세 납부유예·관세 0이면 납부기한을 잡지 않음
    const was = r.tax || {}; r.tax = {...d.tax, declNo:d.declNo || '', file:fname, at:today()};
    if(d.tax.vatDefer !== was.vatDefer || d.tax.duty !== was.duty) ch.push(d.tax.vatDefer || d.tax.clct === '14' ? `부가세 납부유예${d.tax.duty === 0 ? ' · 관세 0' : d.tax.duty ? ` · 관세 ${d.tax.duty.toLocaleString()}원` : ''}` : '세액');
    const cl2 = db.clients.find(c => c.id === r.clientId); if(cl2 && (d.tax.vatDefer || d.tax.clct === '14') && !cl2.vatDeferAuto){ cl2.vatDeferAuto = {at:today(), declNo:d.declNo || ''}; cl2.updatedAt = nowIso(); }
  }
  let made = 0;
  const pc = certParty(d, r.clientId), other = pc && pc.id !== r.clientId ? pc : null;
  (d.lines || []).forEach((ln, i) => { const x = itemFromLine(other ? other.id : r.clientId, ln, d); if(!x) return; if(x.isNew) made++; if(i === 0 && !r.itemId && !other) { r.itemId = x.it.id; r.itemBy = {file:fname}; ch.push('품목'); } });
  if(other) addHist(r, `필증(${fname})의 ${d.kind === 'E' ? '수출화주' : '수입자'} ‘${d.party || other.name}’(${other.name}) — 품목은 ${other.name}에 넣음. 사건·업체 일치는 자동 재판단(certChk)`);   // 12/21: '다름' 표시는 certChk가 역할·사건으로 판단
  addHist(r, `필증 읽기(${fname}): 신고 ${d.declNo || '-'}${(d.lines || []).length ? `, 품목 ${d.lines.length}란(HS ${[...new Set(d.lines.map(l => l.hs).filter(Boolean))].slice(0, 4).join(', ')})` : ''}${ch.length ? ` → ${ch.join('·')} 채움` : ''}${made ? `, 품목 DB ${made}개 추가` : ''}`);
  r.updatedAt = nowIso();
  return {ch:ch.length, made};
}
/* 필증에서 자동 등록된 품목의 업체·수출입 구분 바로잡기 (11/12, 한 번): 그 필증의 수입자·수출화주가 다른 업체면 그 업체로 옮김 */
function fixCertItems(){
  if(db.settings.fixCertItems === '20261112') return 0;
  const certs = new Map();
  db.records.forEach(r => (r.certs || []).forEach(c => { if(c.declNo) certs.set(c.declNo, {r, c}); }));
  let n = 0;
  db.items.filter(it => it.createdBy === 'auto').forEach(it => {
    const m = /필증\s+(\S+)에서 자동 등록/.exec(it.notes || ''), hit = m && certs.get(m[1]);
    if(!hit) return;
    const k = hit.c.kind === 'E' || hit.c.kind === 'I' ? hit.c.kind : '';
    if(k && !(it.dirs || []).includes(k)) it.dirs = [...(it.dirs || []), k];
    const pc = hit.c.party ? findClient(hit.c.party) : null;
    if(!pc || pc.id === it.clientId) return;
    const was = clientName(it.clientId);
    db.records.forEach(r => { if(r.itemId === it.id && r.clientId !== pc.id) r.itemId = ''; });
    it.clientId = pc.id; it.notes = `${it.notes} · 업체 바로잡음(${was} → ${pc.name}, 필증 ${hit.c.kind === 'E' ? '수출화주' : '수입자'} 기준)`; it.ext = null; it.updatedAt = nowIso();
    openAlerts().filter(a => a.tid === it.id).forEach(a => { a.status = 'done'; a.doneAt = nowIso(); a.doneBy = 'auto'; a.doneNote = `품목 업체를 ${pc.name}(으)로 바로잡아 다시 확인합니다.`; });
    n++;
  });
  db.settings.fixCertItems = '20261112';
  return n;
}
/* ---------- 한 파일에 여러 업체 필증 (11/13 e) ----------
   수출 폴더는 하루치 수출신고필증·선적서류를 한 PDF(예: 20231112.pdf)로 묶어 두므로, 필증마다 수출화주·수입자로 업체를 나눈다.
   이 기록 업체의 필증만 이 기록에 반영, 다른 등록 업체의 필증은 그 업체의 같은 신고번호 기록(없으면 완료 기록 새로 — 신고 1건 = 1건)에,
   등록 안 된 업체의 필증은 미분류(확인함)로. 예전에 첫 업체로 잘못 들어간 품목은 그 품목이 실제로 나온 필증의 업체로 옮긴다. */
const partyKey = s => normName(String(s || '').replace(/\(?\s*\d{3}-\d{2}-\d{5}\s*\)?/g, '').replace(/[\s.,·()]/g, ''));
function partyIsClient(party, cid){
  const c = db.clients.find(x => x.id === cid); if(!c || !party) return false;
  const p = partyKey(party), n = partyKey(c.name);
  return !!n && n.length >= 2 && !!p && (p.includes(n) || (p.length >= 2 && n.includes(p)));
}
function lineKey(l){ return nameKey(l.trade || l.name || '').replace(/\s/g, ''); }
function splitPending(x, docs){
  const set = (o, d) => Object.assign(o, {declNo:d.declNo || o.declNo || '', bl:d.bl || o.bl || '', party:d.party || '', bizNo:d.bizNo || '', kind:d.kind === 'E' ? '수출' : d.kind === 'I' ? '수입' : o.kind});
  if(docs.length > 1){ x.declNo = ''; x.bl = ''; }
  set(x, docs[0]);
  docs.slice(1).forEach(d => { const y = set({...x, splitOf:x.id, path:(x.path || '') + ' (같은 파일의 다른 필증)'}, d); db.collectPending.push(y); });
}
/* 11/15: 묶음 필증 다시 읽기 정리 — ① 이 파일로 예전에 붙은 필증 요약·추가 신고번호를 지우고 새로 붙임 ② 예전 잘못 읽기로 엉뚱한 업체에 자동 생성된 기록
   (자동 생성·메일 없음·이 파일뿐)은 필증의 수출화주·수입자 업체로 옮기고, 그 업체에 같은 신고번호 기록이 있으면 합침(되돌리기 가능) */
function fixAutoRecParty(r, docs, fname){
  const own = docs.find(d => d.declNo && r.refNo && refTail(d.declNo) === refTail(r.refNo));
  if(!own || !(r.createdBy === 'auto' && !(r.mails || []).length && (r.files || []).every(f => f.name === fname))) return false;
  const pc = certParty(own, r.clientId), cid = pc ? pc.id : r.clientId;
  const t = db.records.filter(x => x.id !== r.id && x.clientId === cid && recKeys(x, 'decl').map(refTail).includes(refTail(own.declNo)))
    .sort((a, b) => (a.createdBy === 'auto') - (b.createdBy === 'auto') || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))[0];   // 사람이 만든·먼저 만든 기록 우선
  if(t && typeof mergeRecords === 'function'){ mergeRecords(t.id, r.id); return 'merged'; }
  if(!pc || pc.id === r.clientId) return false;
  const old = clientName(r.clientId);
  r.clientId = pc.id; r.assignee = clientAssignee(pc.id) || r.assignee; addHist(r, `필증 다시 읽기(${fname}): 수출화주·수입자가 ${pc.name} — 업체를 ${old}에서 바로잡음`);
  return 'moved';
}
function applyCertDocs(r, docs, file){
  const fname = file.name, out = {made:0};
  if(docs.filter(d => !d.idx).length > 1){
    r.certs = (r.certs || []).filter(c => c.file !== fname);
    r.refs = (r.refs || []).filter(x => !String(x.why || '').includes(`필증 ${fname}`));
    const fx = fixAutoRecParty(r, docs, fname);
    if(fx === 'merged') return out;                                       // 합쳐진 기록은 남은 기록에서 다시 읽힘
  }
  const mine = [], others = [], listed = [];
  /* 색인표에만 있고 본문을 못 읽은 필증 (11/13 g): 같은 신고번호 기록이 있으면 파일만 붙이고, 이 기록 번호면 그대로, 없으면 미분류(업체 선택) */
  docs.filter(d => d.idx).forEach(d => {
    if(d.declNo && recKeys(r, 'decl').map(refTail).includes(refTail(d.declNo))) return;
    const L = refLookup({declNo:d.declNo}), t = L.r, amb = ambCands(L);
    if(t && t.id !== r.id){ addFiles(t, [{id:file.id, name:fname, link:file.link || '', created:file.date || ''}]); t.certRead = {...(t.certRead || {}), [file.id]:today()}; listed.push(`${clientName(t.clientId)} ${d.declNo}`); return; }
    if(t) return;
    db.collectPending = db.collectPending || [];
    if(!db.collectPending.some(x => x.id === file.id && x.declNo === d.declNo)) db.collectPending.push({...(amb ? {cands:amb} : {}), id:file.id, name:fname, link:file.link || '', created:file.date || '', kind:d.kind === 'I' ? '수입' : '수출', path:'(같은 파일 색인표에만 있는 필증 — 본문을 못 읽음)', declNo:d.declNo || '', bl:'', party:'', bizNo:'', certTried:true, splitOf:file.id});
    listed.push(`미분류 ${d.declNo}`);
  });
  if(listed.length) addHist(r, `필증 읽기(${fname}): 색인표에만 있는 신고번호 ${listed.length}건 — ${listed.join(', ')}`.slice(0, 280));
  docs = docs.filter(d => !d.idx);
  if(!docs.length){ r.updatedAt = nowIso(); return out; }
  const myKeys = () => { const k = new Set(); if(r.refNo && !(r.refNoBy && r.refNoBy.file === fname)) k.add(refTail(r.refNo)); (r.refs || []).filter(x => x.kind === 'decl' && !String(x.why || '').includes(`필증 ${fname}`)).forEach(x => k.add(refTail(x.no))); if((r.unipass || {}).dclrNo) k.add(refTail(r.unipass.dclrNo)); return k; };
  const mk = docs.length > 1 ? myKeys() : new Set();
  docs.forEach(d => {
    const pc = certParty(d, r.clientId);
    /* 12/21 ⑧ 묶음 PDF: 신고번호로 먼저 나눔 — 이 기록 번호면 이 기록, 다른 기록 하나의 번호면 그 기록(업체 이름과 상관없이) */
    if(docs.length > 1 && d.declNo){
      const dk = refTail(d.declNo);
      if([...mk].some(k => refSame(k, dk))){ mine.push({d, pc}); return; }
      const L = refLookup({declNo:d.declNo}), t = L.cands.filter(x => x.id !== r.id);
      if(t.length === 1 && [...certIndep(t[0], {file:'', declNo:d.declNo}).D].some(k => refSame(k, dk))){ others.push({d, pc:pc || db.clients.find(c => c.id === t[0].clientId) || null, t:t[0]}); return; }
    }
    const isMine = pc ? pc.id === r.clientId : (!d.party || partyIsClient(d.party, r.clientId) || (docs.length === 1 && !(d.lines || []).length));
    (isMine ? mine : others).push({d, pc});
  });
  /* 11/15: 여러 장 묶음 파일에서 같은 업체 필증이 둘 이상이면(같은 업체 2건) 이 기록의 신고번호와 같은 장만 이 기록에, 나머지는 자기 기록으로 */
  if(docs.length > 1 && mine.length > 1){
    const keys = recKeys(r, 'decl').map(refTail), own = d => d.declNo && keys.some(k => k === refTail(d.declNo) || k.endsWith(refTail(d.declNo)) || refTail(d.declNo).endsWith(k));
    const keep = mine.filter(x => own(x.d)), rest = keep.length ? mine.filter(x => !own(x.d)) : mine.slice(1);
    mine.splice(0, mine.length, ...(keep.length ? keep : mine.slice(0, 1)));
    rest.forEach(x => others.push({d:x.d, pc:x.pc || db.clients.find(c => c.id === r.clientId) || null}));
  }
  mine.forEach(({d}) => { const a = applyCert2Rec(r, d, fname); out.made += a.made; });
  const moved = [];
  others.forEach(({d, pc, t:t0}) => {
    if(t0){                                                              // 12/21 ⑧ 신고번호로 정해진 기록
      addFiles(t0, [{id:file.id, name:fname, link:file.link || '', created:file.date || ''}]); t0.certRead = {...(t0.certRead || {}), [file.id]:today()};
      const a = applyCert2Rec(t0, d, fname); out.made += a.made; moved.push(`${clientName(t0.clientId)} ${d.declNo || ''}(신고번호)`); out.touched = [...(out.touched || []), t0];
      return;
    }
    if(pc){
      const L = refLookup({declNo:d.declNo, bl:d.bl}); let t = L.r;
      if(t && t.clientId !== pc.id) t = null;
      if(!t){ const pcC = L.cands.filter(x => x.clientId === pc.id); if(pcC.length === 1) t = pcC[0]; }   // 같은 번호 기록이 여럿이어도 필증 업체 기록이 하나면 그 기록
      const amb = !t && L.cands.filter(x => x.clientId === pc.id).length > 1 ? L.cands.filter(x => x.clientId === pc.id).slice(0, 6).map(x => x.id) : null;
      if(amb){
        db.collectPending = db.collectPending || [];
        if(!db.collectPending.some(x => x.id === file.id && x.declNo === d.declNo)) db.collectPending.push({cands:amb, id:file.id, name:fname, link:file.link || '', created:file.date || '', kind:d.kind === 'E' ? '수출' : '수입', declNo:d.declNo || '', bl:d.bl || '', sug:pc.id, path:'(같은 파일의 다른 필증 — 같은 번호 기록 여러 건)'});
        moved.push(`${pc.name} ${d.declNo || ''} — 후보 여러 건(확인함)`);
        return;
      }
      if(!t){
        t = collectNewRecord(pc, [{id:file.id, name:fname, link:file.link || '', created:file.date || recDate(r), kind:d.kind === 'E' ? '수출' : '수입', declNo:d.declNo || '', bl:d.bl || ''}]);
        t.history.push({at:nowIso(), by:'', text:`같은 파일(${fname})에 묶인 필증에서 생성 — ${clientName(r.clientId)} 기록과 같은 파일`});
        db.records.push(t);
      } else addFiles(t, [{id:file.id, name:fname, link:file.link || '', created:file.date || ''}]);
      t.certRead = {...(t.certRead || {}), [file.id]:today()};
      const a = applyCert2Rec(t, d, fname); out.made += a.made; out.touched = [...(out.touched || []), t];
      moved.push(`${pc.name} ${d.declNo || ''}`);
    } else {
      db.collectPending = db.collectPending || [];
      if(!db.collectPending.some(x => x.id === file.id && x.declNo === d.declNo)) db.collectPending.push({id:file.id, name:fname, link:file.link || '', created:file.date || '', kind:d.kind === 'E' ? '수출' : '수입', path:'(같은 파일의 다른 업체 필증)', declNo:d.declNo || '', bl:d.bl || '', party:d.party || '', bizNo:d.bizNo || '', certTried:true, splitOf:file.id});
      moved.push(`미등록 업체 ${d.party || '?'} ${d.declNo || ''}`);
    }
  });
  if(others.length){
    addHist(r, `필증 읽기(${fname}): 한 파일에 필증 ${docs.length}장 — 이 업체 ${mine.length}장만 반영, 다른 업체 ${others.length}장은 나눔: ${moved.join(', ')}`);
    if(!mine.length) r.certMismatch = {file:fname, declNo:others.map(x => x.d.declNo).filter(Boolean).join(', '), party:others.map(x => x.pc ? x.pc.name : x.d.party).join(', '), at:today(), kind:'bundle'};
    out.fixed = fixMisplacedItems(r, mine.map(x => x.d), others);
  }
  r.updatedAt = nowIso();
  return out;
}
/* 예전에 파일 첫 필증의 업체(=이 기록 업체)로 들어간 품목 중, 실제로는 다른 업체 필증에만 나오는 품목을 그 업체로 옮김 */
function fixMisplacedItems(r, mineDocs, others){
  const mineKeys = new Set(mineDocs.flatMap(d => (d.lines || []).map(lineKey)).filter(Boolean));
  let n = 0;
  others.forEach(({d, pc}) => (d.lines || []).forEach(ln => {
    const k = lineKey(ln), hs = hsDigits(ln.hs);
    if(!k || mineKeys.has(k)) return;
    db.items.filter(it => it.clientId === r.clientId && it.createdBy === 'auto' && /필증/.test(it.notes || '') && nameKey(it.name).replace(/\s/g, '') === k && (!hs || !hsDigits(it.hs) || hsDigits(it.hs) === hs)).forEach(it => {
      const was = clientName(it.clientId);
      if(pc){
        const dup = db.items.find(x => x.id !== it.id && x.clientId === pc.id && nameKey(x.name).replace(/\s/g, '') === k);
        db.records.forEach(x => { if(x.itemId === it.id) x.itemId = x.clientId === pc.id && dup ? dup.id : (x.clientId === pc.id ? it.id : ''); });
        if(dup){ db.items = db.items.filter(x => x.id !== it.id); }
        else { it.clientId = pc.id; it.notes = `${it.notes} · 업체 바로잡음(${was} → ${pc.name}, 같은 파일의 ${d.kind === 'E' ? '수출화주' : '수입자'} 기준)`; it.ext = null; it.updatedAt = nowIso(); }
        openAlerts().filter(a => a.tid === it.id).forEach(a => { a.status = 'done'; a.doneAt = nowIso(); a.doneBy = 'auto'; a.doneNote = `품목이 ${pc.name} 필증에서 나온 것이어서 옮겼습니다.`; });
      } else {
        if(typeof addAlert === 'function') addAlert({key:`certmix|${it.id}|${d.declNo}`, kind:'certmix', ttype:'item', tid:it.id, title:`다른 업체 필증 품목으로 보임: ${it.name} (${was})`, text:`같은 파일 ${r.title}의 필증 ${d.declNo || ''}(${d.kind === 'E' ? '수출화주' : '수입자'} ${d.party || '?'})에서 나온 품목입니다. 그 업체를 등록해 옮기거나 품목을 지우세요.`});
      }
      n++;
    });
  }));
  return n;
}
/* 한 번만: 예전에 한 장짜리로 읽은 '날짜 이름' 같은 묶음 PDF(파일명에 신고번호·EXP/IMP 없음)를 다시 읽게 함 */
/* 11/13 g: 견본 필증('견본(수출)'로 시작, '수출신고필증' 제목 없음)과 색인표 신고번호를 잘못 나누던 것을 고쳐(Apps Script cert3_) 한 번 더 다시 읽음 */
/* 11/17 한 번: 진행 중·최근 수입 기록 중 세액을 아직 안 읽은 필증은 다시 읽음(징수형태·관세·총세액) */
function recheckTax(){
  if(db.settings.certTax === '20261117b') return 0;
  const cut = addPeriod(today(), -60, 'd'); let n = 0;
  const weak = t => !t || ((t.vatDefer || t.clct === '14') && t.duty == null);   // 11/17 b: 세액을 못 읽은(관세 줄 머리 누락) 건도 다시
  db.records.filter(r => recIO(r) === 'I' && (r.status !== '완료' || recDate(r) >= cut) && weak(r.tax)).forEach(r => {
    const fs = (r.files || []).filter(f => /\.pdf$/i.test(f.name || '') && CERT_HINT.test(f.name || '') && (r.certRead || {})[f.id]);
    if(!fs.length) return; fs.forEach(f => { delete r.certRead[f.id]; }); r.certAgain = true; n += fs.length;
  });
  db.settings.certTax = '20261117b';
  return n;
}
function recheckCombined(){                                               // 11/15: 수출신고서(갑지·을지) 머리·신고번호 앞 배치 대응으로 묶음 PDF를 한 번 더 다시 읽음
  if(db.settings.certMulti === '20261115d') return 0;
  let n = 0;
  db.records.forEach(r => {
    const fs = (r.files || []).filter(f => /\.pdf$/i.test(f.name || '') && !CERT_HINT.test(f.name || '') && (r.certRead || {})[f.id]);
    if(!fs.length) return;
    fs.forEach(f => { delete r.certRead[f.id]; }); r.certAgain = true; n += fs.length;
  });
  (db.collectPending || []).forEach(x => { if(/\.pdf$/i.test(x.name || '') && !CERT_HINT.test(x.name || '') && x.certTried && !x.splitOf){ x.certTried = false; n++; } });
  db.settings.certMulti = '20261115d';
  return n;
}
let certBusy = false, certLaterN = 0, certMoreN = 0;
async function certRead(manual){                                          // 11/15: 같은 필증을 동시에 두 번 읽지 않게
  if(certBusy){ if(manual) toast('필증을 읽는 중입니다.'); return null; }
  certBusy = true;
  try{ return await certRead0(manual); } finally { certBusy = false; }
}
async function certRead0(manual){
  const q = certQueue();
  if(!q.length){ if(manual) toast('새로 읽을 필증이 없습니다.'); return null; }
  let j;
  const fresh = q.filter(x => x.fresh).map(x => x.id);                   // 12/21: 역할을 읽으려고 다시 읽는 파일(파일당 한 번)
  try{ j = await collectApi({certread:q.map(x => x.id).join(','), ...(fresh.length ? {certfresh:fresh.join(',')} : {})}); }
  catch(e){ typeof markRun === 'function' && markRun('cert', false, e.message); if(manual || !/허용|알 수 없/.test(e.message)) console.warn('필증 읽기', e.message); if(manual) toast('필증을 읽지 못했습니다: ' + e.message); return null; }
  let recs = 0, items = 0, pend = 0, later = 0;
  (j.items || []).forEach(res => {
    if(res.later){ later++; return; }                                    // 11/15 d: 큰 묶음 PDF 나눠 읽는 중 → 곧 이어서
    if(res.err){                                                         // 오류는 다음에 다시 시도 + 처리 기록에 남김(3번째부터는 하루 한 번만 다시)
      q.filter(x => x.id === res.id).forEach(x => { const o = x.pend || x.rec; const n = ((o.certErr || {})[res.id] || {}).n || 0; o.certErr = {...(o.certErr || {}), [res.id]:{n:n + 1, at:today(), err:res.err}};
        if(typeof logProc === 'function') logProc('fail', `필증 읽기 실패: ${(x.file || x.pend || {}).name || res.id} — ${res.err}`); });
      return;
    }
    q.filter(x => x.id === res.id).forEach(x => {
      const docs = (res.docs && res.docs.length ? res.docs : [res.doc]).filter(d => d && (d.declNo || (d.lines || []).length));   // 한 파일에 필증 여러 장(11/13 e)
      if(x.pend){ x.pend.certTried = true; if(docs.length){ splitPending(x.pend, docs); pend++; } return; }
      x.rec.certRead = {...(x.rec.certRead || {}), [res.id]:today()};
      if(x.fresh){
        if(docs.length && !docs.some(d => Array.isArray(d.parties))){ db.settings.certSrvOld = today(); x.rec.certAgainRole = true; }   // 12/28 ② 서버가 예전 판(역할 못 읽음) — 다시 읽기 완료로 치지 않음, 오늘은 더 요청 안 함
        else x.rec.certReread = {...(x.rec.certReread || {}), [res.id]:today()};
      }
      if(x.rec.certAgain && (x.rec.files || []).every(f => !/\.pdf$/i.test(f.name || '') || (x.rec.certRead || {})[f.id])) delete x.rec.certAgain;
      if(x.rec.certAgainRole && db.settings.certSrvOld !== today() && (x.rec.files || []).every(f => !/\.pdf$/i.test(f.name || '') || (x.rec.certRead || {})[f.id])) delete x.rec.certAgainRole;
      if(docs.length){ const a = applyCertDocs(x.rec, docs, x.file); recs++; items += a.made;
        try{ histAutoDepth++; [x.rec, ...(a.touched || [])].forEach(t => { const b = cfSnap(t), k = certChk(t, {force:true}); if(k && (k.moved || k.relinked)) cfLog(t, b, '필증 읽기 뒤 재판단'); }); } finally { histAutoDepth--; } }   // 12/21 읽자마자 재판단
    });
  });
  const rm = pend ? rematchPending() : null;
  if(recs && typeof fixDutyDues === 'function'){ const dd = fixDutyDues(); if(dd) logProc('cert', `필증 세액 기준으로 관세 납부기한 ${dd}건 정리(부가세 납부유예·관세 0 등)`); }
  typeof markRun === 'function' && markRun('cert', true);
  if(later && (certLaterN = (certLaterN || 0) + 1) <= 12) setTimeout(() => certRead(false), 4000); else if(!later) certLaterN = 0;   // 나눠 읽기 이어서(최대 12번)
  if(!later && certQueue().some(x => x.rec && x.rec.certAgain) && (certMoreN = (certMoreN || 0) + 1) <= 15) setTimeout(() => certRead(false), 6000);   // 11/17 b: 다시 읽을 필증이 남았으면 이어서(6개씩, 최대 15번)
  commit();
  const cmsg = `필증 읽기: 기록 ${recs}건 반영, 품목 DB ${items}개 추가${rm && (rm.made || rm.upd) ? `, 미분류 자료 ${rm.made + rm.upd}건 업체 확인` : ''}`;
  if(recs || items || (rm && (rm.made || rm.upd))) logProc('cert', cmsg);
  if(recs || items || (rm && (rm.made || rm.upd)) || manual) toast(cmsg);
  return {recs, items};
}
let collectBusy = false;
async function runCollect(manual){
  if(collectBusy){ if(manual) toast('자료를 확인하는 중입니다. 끝나면 결과가 보입니다.'); return; }   // 11/15 U-01: 중복 실행 방지
  collectBusy = true;
  try{
    if(manual){ toast('수입·수출 폴더와 BSGC-Backup 변동사항을 확인하는 중입니다…'); await collectApi({collect:1}); await collectApi({weekly:1}); }
    const rt = recheckTax(); if(rt) logProc('cert', `세액·징수형태를 읽으려고 수입 필증 ${rt}개를 다시 읽습니다(6개씩)`);
    const rc = recheckCombined(); if(rc) setTimeout(() => toast(`하루치를 한 파일로 묶은 필증 PDF ${rc}개를 필증별 업체로 다시 읽습니다(6개씩).`), 1500);
    const fx = fixCertItems(); if(fx) toast(`필증에서 등록된 품목 ${fx}개의 업체를 바로잡았습니다(필증의 수입자·수출화주 기준).`);
    const j = await collectApi({inbox:1});
    lastCollectRun = j.lastRun || lastCollectRun;
    const r0 = rematchPending(), r1 = applyCollected(j.items || []);
    const r = r0 || r1 ? {made:(r0 ? r0.made : 0) + (r1 ? r1.made : 0), sp:(r0 ? r0.sp : 0) + (r1 ? r1.sp : 0), upd:(r0 ? r0.upd : 0) + (r1 ? r1.upd : 0), log:(r0 ? r0.log || 0 : 0) + (r1 ? r1.log || 0 : 0), pend:(db.collectPending || []).length} : null;
    const s2 = applyStatus(j.status);
    if(r || s2){
      commit();
      const msg = [r && `새 케이스 ${r.made}건(특이 ${r.sp}건), 보완 ${r.upd}건${r.log ? `, 업체 자료 갱신 이력 ${r.log}개` : ''}, 미분류 ${r.pend}건`, s2 && `주간 진행현황 ${s2.date} 반영(새 ${s2.made}건, 갱신 ${s2.upd}건)`].filter(Boolean).join(' / ');
      toast('자동 수집: ' + msg); logProc('drive', msg);
    } else if(manual) toast('새로 반영할 자료가 없습니다.');
    typeof markRun === 'function' && markRun('drive', true);
    setTimeout(() => certRead(false), manual ? 2500 : 4000);
    if(typeof runSettle === 'function' && db.settings.settleOff !== true && db.settings.settleAt !== today()) setTimeout(() => runSettle({}), manual ? 9000 : 12000);   // 11/19 정산서(하루 한 번)
  }catch(e){ typeof markRun === 'function' && markRun('drive', false, e.message); if(manual) toast('자동 수집을 확인하지 못했습니다: ' + e.message); }
  finally{ collectBusy = false; }
}
function viewInbox(){
  const pend = db.collectPending || [];
  return `<header class="client-head"><div><h2>자동 수집</h2><p class="client-meta">매일 08시 수입·수출 폴더의 새 자료를 신고번호·B/L이 같은 케이스에 근거 자료로 붙입니다(같은 이름의 수정 자료는 새 버전). 신고번호·B/L이 없거나 업체를 알아보지 못한 자료는 여기 남습니다(업체를 알아본 자료는 추천 업체가 미리 선택됨). 매주 월요일 15시 BSGC-Backup 변동사항은 케이스·실적을 만들지 않고 업체 화면의 ‘자료 갱신 이력’에만 남깁니다.${db.settings.statusDate ? ` 진행현황 반영 기준일 ${esc(db.settings.statusDate)}.` : ''}</p></div>
      <div class="client-act"><button class="ghost" data-mail-audit>업체 미인식 점검</button><button class="primary" data-collect-now>지금 확인</button></div></header>
    ${updateRecsBanner()}
    ${typeof settleSectionHTML === 'function' ? settleSectionHTML() : ''}
    ${pend.length ? `<div class="table-wrap" style="margin-top:1rem"><table class="grid"><thead><tr><th>자료</th><th>폴더</th><th>올린 날</th><th>메일</th><th>업체 지정</th></tr></thead><tbody>
      ${pend.map((x,i) => `<tr><td>${safeUrl(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>` : esc(x.name)}${(x.special || []).length ? ` <span class="stamp sm">특이</span>` : ''}</td><td>${esc(x.kind)} / ${esc(x.path)}</td><td>${esc(x.created)}</td><td>${x.mail ? esc(x.mail.subject) : ''}</td>
        <td><div class="btn-row"><select data-pend-client="${esc(pendKey(x))}"><option value="">업체 선택</option>${opts(sortedClients().map(c => [c.id, c.name]), x.sug || '')}</select><button class="mini strong" data-pend-apply="${esc(pendKey(x))}">반영</button><button class="mini ghosty" data-pend-drop="${esc(pendKey(x))}">업무 아님</button></div></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">미분류 자료가 없습니다.</p>'}
    <p class="hint">자료는 ① 신고번호·B/L이 같은 기록(파일명이 ‘123456X.pdf’처럼 신고번호 뒷자리뿐이어도 UNI-PASS로 채워진 신고번호와 맞춤) ② 파일명·폴더명·연결된 메일의 업체명·약칭·보낸 사람 메일 순으로 업체를 찾습니다. 업체 정보의 검색어에 약칭과 담당자 메일 주소를 넣고 ‘지금 확인’을 누르면 미분류 자료를 다시 맞춰 봅니다.</p>`;
}
function applyStatus(st){
  if(!st || !st.date || !(st.rows || []).length) return null;
  if(db.settings.statusDate === st.date) return null;
  let made = 0, upd = 0;
  st.rows.forEach(x => {
    const c = db.clients.find(y => normName(y.name) === normName(x.owner)); if(!c) return;
    const stg = Object.entries(x.stages || {}).map(([k,v]) => `${k} ${v}`).join(', ');
    const doneNow = /완료/.test(x.done || '');
    const line = `[진행현황 ${st.date}] ${x.done || ''}${x.inDate ? `, 반입 ${x.inDate}` : ''}${x.wh ? `, ${x.wh}` : ''}${stg ? `, 단계: ${stg}` : ''}${x.bill ? `, 청구 ${x.bill}` : ''}${x.paid ? `, 입금 ${x.paid}` : ''}`;
    const extra = [x.note && `특이: ${x.note}`, x.req && `요청: ${x.req}`].filter(Boolean).join(' / ');
    const sp = /정밀|검역|검사|반송|보세|FTA|사후|D&D|FREE|프리|지연|보류/i.test(extra);
    let r = db.records.find(y => y.clientId === c.id && y.bl === x.bl);
    if(!r){
      r = {id:uid(), clientId:c.id, type:'수입통관', status: doneNow ? '완료' : '진행중', startDate: st.date, date: doneNow ? st.date : '', bl:x.bl, refNo:'',
        title:`[수입] ${x.partner || ''} ${x.bl}`.trim(), summary:'', special:false, specialNote:'', tags:['주간현황'], links: safeUrl(st.link) ? [st.link] : [],
        fee:null, itemId:'', checklist:[], docs:[], deadlines:[], reflected:[], createdAt:nowIso(), updatedAt:nowIso(), createdBy:'auto'};
      db.records.push(r); made++;
    } else upd++;
    r.summary = [line, extra, (r.summary || '').split('\n').filter(l => !l.startsWith('[진행현황')).join('\n')].filter(Boolean).join('\n');
    if(doneNow && r.status !== '완료'){ r.status = '완료'; r.date = r.date || st.date; }
    if(sp){ r.special = true; if(!(r.specialNote || '').includes(extra)) r.specialNote = ((r.specialNote ? r.specialNote + '\n' : '') + `${st.date}: ${extra}`); }
    r.updatedAt = nowIso();
  });
  db.settings.statusDate = st.date;
  return {made, upd, date: st.date};
}

/* 11/15 b ⑤: 미분류 자료는 순서 번호 대신 고유 키(파일 id|신고번호)로 가리킴 — 목록이 바뀌어도 선택·버튼이 엉뚱한 자료를 가리키지 않게 */
const pendKey = x => `${x.id}|${x.declNo || ''}`;
function pendIdx(key){ return (db.collectPending || []).findIndex(x => pendKey(x) === key); }
function unblockFile(fid, rid){ const fb = db.fileBlock || {}; if(fid && fb[fid]){ fb[fid] = fb[fid].filter(x => x !== rid); if(!fb[fid].length) delete fb[fid]; } }   // 사람이 직접 넣으면 차단 풀기
function applyPendingRec(i, rid){                                         // 11/15 M-02: 후보 기록 중 하나로 확정
  const x = db.collectPending[i], r = db.records.find(y => y.id === rid);
  if(!x || !r){toast('기록을 고르세요.'); return;}
  unblockFile(x.id, r.id); markVersions(r, [x]); r.links = [...new Set([...(r.links || []), x.link].filter(u => safeUrl(u)))]; addFiles(r, [x]);
  addHist(r, `자료 ${x.name} — 같은 번호 후보 ${(x.cands || []).length}건 중 이 기록으로 확정${me ? ` (${me.name})` : ''}`);
  db.collectPending.splice(i, 1); commit(); toast(`${r.caseNo || ''} 기록에 넣었습니다.`);
}
function applyPending(i, cid){
  const x = db.collectPending[i], c = db.clients.find(y => y.id === cid);
  if(!x || !c){toast('업체를 고르세요.'); return;}
  const ex = db.records.find(r => r.clientId === c.id && refMatch(r, x));
  if(ex) unblockFile(x.id, ex.id);
  if(ex){ markVersions(ex, [x]); ex.links = [...new Set([...(ex.links || []), x.link].filter(u => safeUrl(u)))]; addFiles(ex, [x]); }
  else db.records.push(collectNewRecord(c, [x]));
  db.collectPending.splice(i, 1); commit(); toast(`${c.name} 기록으로 넣었습니다.`);
}
async function blInline(q){
  const el = $('#blInline'); if(!el) return;
  el.innerHTML = '<p class="hint">UNI-PASS 조회 중…</p>';
  try{ const j = await collectApi({bl:q.toUpperCase(), blType:'M', year:new Date().getFullYear()}); el.innerHTML = blResultHTML(j); }
  catch(e){ el.innerHTML = `<p class="msg">${esc(e.message)}</p>`; }
}

/* ===================== 12/21 필증 업체·사건 재판단 (b: 재검수 P0·P1 반영) =====================
   ① 사건 일치(certCase): '이 필증에서 온 것이 아닌' 번호만 근거. 신고번호 충돌을 먼저 봄 — 독립 신고번호가 있고 다르면 B/L이 같아도 conflict.
      신고번호 근거가 없을 때만 B/L로 봄.
   ② 업체(역할별): 수입 = 수입자(주)·납세의무자, 수출 = 수출화주(주)·수출대행자·제조자. 주 역할 = 기록 업체(사업자번호 충돌 없음)일 때만 정상.
      다른 역할만 맞음 → 대행 관계 예외(사람이 확정한 조합만 db.certRel로 자동). 미등록 화주·근거 없음은 '정상'이 아님(unverified/예외).
   ③ 한 기록의 필증을 모두 모아 판단(certPlan): 다른 사건 필증은 먼저 옮기고, 남은 필증의 화주 후보가 하나·강한 근거(사업자번호, 또는 같은 사건 + 등록 이름)·
      사업자번호 충돌 없음일 때만 포워더 기록을 화주로 자동 이동. 후보 여럿·이름만·충돌 → 예외(사람이 [화주로 옮기기]).
   ④ 자동 이동·필증 옮김 공통 조건(autoMoveGuard): 완료 뒤 90일 지난 기록 제외(관계만 표시) · 사람이 업체를 바꾼 기록 제외 ·
      되돌리기 뒤 같은 근거(evidSig)면 제외(새 필증·메일·자료가 들어오면 다시 판단).
   ⑤ 청구처: 이동 때 실제 청구 업체 id(billPayer)와 확정 근거(billBy·billSt·billWhy·billRef)를 그대로 — self/via로 못 나타내면 billId에 둠.
   ⑥ 순서: evalStages 맨 앞 certPhase → 그 뒤 자동 완료. 자동 완료 건의 근거가 무효(다른 사건 필증·필증에서만 온 번호인데 화주 불일치)면 다시 진행.
   ⑦ 바뀐 기록만 다시 계산(certSig = 기록·필증·메일·자료·번호·업체 등록 내용 해시). 변경 기록은 바뀐 칸만(db.certFixLog), 백업은 요약 칸만(db.certFixBackup). */
const CERT_PRIM = {I:'수입자', E:'수출화주'};
const blKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const refSame = (a, b) => !!a && !!b && (a === b || (a.length >= 7 && b.length >= 7 && (a.endsWith(b) || b.endsWith(a))));
const CERT_OLD_DAYS = 90;
const certOld = r => r.status === '완료' && recDate(r) < addPeriod(today(), -CERT_OLD_DAYS, 'd');
function hashStr(s){ let h = 5381; s = String(s); for(let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
function certRolesOf(c){
  if(Array.isArray(c.parties) && c.parties.length) return c.parties.map(p => ({role:p.role, name:p.name || '', biz:p.biz || ''}));
  const role = CERT_PRIM[c.kind] || '';
  return c.party ? [{role, name:c.party, biz:c.kind === 'E' ? (c.bizNo || '') : '', legacy:true}] : [];   // 예전 수입 필증 사업자번호는 납세의무자 칸에서 읽혀 쓰지 않음
}
function certPrimOf(c){ return certRolesOf(c).find(p => p.role === CERT_PRIM[c.kind]) || null; }
/* 역할 업체 → 등록 업체. 사업자번호가 있는데 이름으로 찾은 업체의 사업자번호와 다르면 bizConflict(근거로 쓰지 않음) */
function rolePartyClient(p, curId){
  if(!p) return null;
  if(p.biz){ const c = clientByBiz(p.biz); if(c && c.role !== 'buyer') return {c, how:'biz'}; }
  if(!p.name) return null;
  const bc = c => !!(p.biz && bizDigits(c.bizNo).length === 10 && bizDigits(c.bizNo) !== bizDigits(p.biz));
  const c = findClient(p.name); if(c) return {c, how:'name', bizConflict:bc(c)};
  const f = fuzzyClient(p.name); if(f && curId && f.id === curId) return {c:f, how:'fuzzy', bizConflict:bc(f)};
  return null;
}
function fromCertTokens(r, file){
  if(!file) return [];
  const h = (r.history || []).find(x => String(x.text || '').startsWith(`필증 읽기(${file}): 신고`) && /→ .+ 채움/.test(x.text || ''));
  return h ? String(h.text).match(/→ (.+?) 채움/)[1].split('·') : [];
}
function certIndep(r, c){
  const tok = fromCertTokens(r, c.file), D = new Set(), B = new Set();
  const refFromCert = (r.refNoBy && r.refNoBy.file) ? r.refNoBy.file === c.file : tok.includes('신고번호');
  const blFromCert = (r.blBy && r.blBy.file) ? r.blBy.file === c.file : tok.includes('B/L');
  if(r.refNo && !refFromCert) D.add(refTail(r.refNo));
  if(r.bl && !blFromCert) B.add(blKey(r.bl));
  (r.refs || []).forEach(x => { if(String(x.why || '').includes(`필증 ${c.file}`)) return; if(x.kind === 'decl') D.add(refTail(x.no)); else if(x.kind === 'bl') B.add(blKey(x.no)); });
  const u = r.unipass || {}; if(u.dclrNo) D.add(refTail(u.dclrNo));
  (r.mails || []).forEach(m => { const d = typeof mailDecl === 'function' ? mailDecl(m) : ''; if(d) D.add(refTail(d)); });
  return {D, B, refFromCert};
}
/* P0-1: 신고번호 충돌 우선 */
function certCase(r, c){
  const {D, B} = certIndep(r, c), cd = refTail(c.declNo), cb = blKey(c.bl);
  if(cd && D.size) return [...D].some(x => refSame(x, cd)) ? {st:'same', by:'신고번호'} : {st:'conflict', mine:[...D]};
  if(cb && B.size) return B.has(cb) ? {st:'same', by:'B/L'} : {st:'conflict', mine:[...B], bl:true};
  return {st:'unknown'};
}
const clientLocked = r => (r.history || []).some(h => !h.auto && /^업체:|^업체 .* → |화주로 옮김(?!\(자동\))|업체 옮김(?!\(자동\))/.test(String(h.text || '')));
function certRelKey(c, cid, role, pid){ return `${c.kind}|${cid}|${role}|${pid}`; }
function certOkOf(r, c){ const o = (r.certOk || {})[c.declNo || c.file]; return o && o.cid === r.clientId ? o : null; }
/* 자동 변경 근거 서명: 필증(번호·역할)·메일·자료 — 되돌린 뒤 이것이 같으면 같은 자동 변경을 다시 하지 않음 */
function evidSig(r){ return hashStr([(r.certs || []).map(c => `${c.declNo}|${c.file}|${certRolesOf(c).map(p => p.role + ':' + p.name + ':' + p.biz).join(';')}`).sort().join(','), (r.mails || []).map(m => m.id).sort().join(','), (r.files || []).map(f => f.id).sort().join(',')].join('#')); }
/* P0-4·6, P1-10: 모든 자동 화주 이동·필증 옮김의 공통 조건 */
function autoMoveGuard(r, what){
  if(certOld(r)) return {ok:false, why:'old'};
  if(what === 'move' && clientLocked(r)) return {ok:false, why:'locked'};
  const blk = (r.noAuto || {})[what]; if(blk && blk === evidSig(r)) return {ok:false, why:'undone'};
  return {ok:true};
}
/* 필증 한 장 판단 — 이동은 정하지 않음(certPlan이 모아서) */
function certEval(r, c){
  const cl = db.clients.find(x => x.id === r.clientId), ok = certOkOf(r, c), cs = certCase(r, c);
  if(cs.st === 'conflict'){
    if(ok && ok.kind === 'case') return {v:'ok', kind:'manual', why:'같은 사건으로 직접 확인'};
    const L = c.declNo ? refLookup({declNo:c.declNo}) : {cands:[]}, t = L.cands.filter(x => x.id !== r.id);
    const pm0 = rolePartyClient(certPrimOf(c), ''), tOk = x => [...certIndep(x, c).D].some(y => refSame(y, refTail(c.declNo))) || (pm0 && pm0.how === 'biz' && pm0.c.id === x.clientId);
    if(t.length === 1 && c.declNo && tOk(t[0])) return {v:'relink', kind:'conflict', to:t[0], cs, why:`필증 신고번호 ${c.declNo}의 기록은 ${t[0].caseNo || t[0].title}`};
    return {v:'ex', kind:'conflict', cs, reread:!c.bl && !Array.isArray(c.parties), why:`다른 사건 필증 — 필증 ${cs.bl ? 'B/L ' + c.bl : '신고번호 ' + c.declNo} / 이 기록 ${cs.bl ? 'B/L' : '번호'} ${cs.mine.slice(0, 3).join(', ')}`};
  }
  const prim = certPrimOf(c), legacy = certRolesOf(c).some(p => p.legacy);
  if(!prim || !prim.name) return {v:'unverified', cs, why:'필증 화주를 읽지 못함(판단 근거 없음)', reread:legacy || !Array.isArray(c.parties)};
  const pm = rolePartyClient(prim, r.clientId);
  if(!pm || (pm.how === 'fuzzy' && pm.c.id !== r.clientId)){                // P1-7 미등록 화주
    if(cl && !isFwd(cl) && typeof partyIsClient === 'function' && partyIsClient(prim.name, r.clientId) && !(prim.biz && bizDigits(cl.bizNo).length === 10 && bizDigits(cl.bizNo) !== bizDigits(prim.biz))) return {v:'ok', kind:'match', cs, why:`필증 ${prim.role} 이름이 이 업체 이름을 포함`};
    if(cl && isFwd(cl)) return {v:'unverified', cs, why:`포워더 기록 — 필증 ${prim.role} ‘${prim.name}’ 미등록(관계만)`, unreg:prim.name};
    if(ok && ok.kind !== 'case') return {v:'ok', kind:'manual', cs, why:'직접 확인함'};
    return {v:'ex', kind:'unreg', cs, reread:legacy, why:`필증 ${prim.role} ‘${prim.name}’ — 등록 안 된 업체, 기록 업체 ${clientName(r.clientId)}와 이름이 다름`};
  }
  if(pm.c.id === r.clientId){
    if(pm.bizConflict && !(ok && ok.kind !== 'case')) return {v:'ex', kind:'party', cs, why:`필증 ${prim.role} 이름은 같지만 사업자번호 ${prim.biz}가 이 업체 번호와 다름`};
    return {v:'ok', kind:'match', cs, why:`필증 ${prim.role} 일치(${pm.how === 'biz' ? '사업자번호' : pm.how === 'name' ? '이름' : '비슷한 이름'})`};
  }
  if(cl && bizDigits(cl.bizNo).length === 10 && bizDigits(cl.bizNo) === bizDigits(pm.c.bizNo)) return {v:'ok', kind:'dup', cs, why:`같은 사업자번호로 두 번 등록된 업체(${pm.c.name}) — 업체 정리에서 합치기`};
  if(ok && ok.kind !== 'case') return {v:'ok', kind:'manual', cs, why:'직접 확인함'};
  const roles = certRolesOf(c).filter(p => p.role !== prim.role).map(p => ({p, m:rolePartyClient(p, r.clientId)})).filter(x => x.m && x.m.how !== 'fuzzy' && !x.m.bizConflict);
  const sec = roles.find(x => x.m.c.id === r.clientId);
  if(sec){
    if((db.certRel || {})[certRelKey(c, r.clientId, sec.p.role, pm.c.id)] && !pm.bizConflict) return {v:'ok', kind:'agency', cs, why:`확정된 대행 관계(이 업체 = ${sec.p.role}, ${prim.role} ${pm.c.name})`};
    if(r.via && r.via === pm.c.id && c.kind === 'I' && sec.p.role === '납세의무자' && !pm.bizConflict && (pm.how === 'biz' || sec.m.how === 'biz')) return {v:'ok', kind:'via', cs, why:`의뢰처(포워더) ${pm.c.name}가 수입자, 이 업체가 납세의무자`};
    return {v:'ex', kind:'agency', cs, role:sec.p.role, pm:pm.c, prim:prim.role, why:`대행 관계 확인 — 이 업체는 필증의 ${sec.p.role}, ${prim.role}${josa(prim.role, '은')} ${pm.c.name}`};
  }
  if(cl && isFwd(cl) && !isFwd(pm.c) && pm.c.role !== 'buyer'){
    const rival = roles.filter(x => x.m.c.id !== pm.c.id && x.m.c.id !== r.clientId && !isFwd(x.m.c) && x.m.c.role !== 'buyer').map(x => x.m.c);
    const corro = pm.how === 'name' && certRolesOf(c).some(p => p.role !== prim.role && p.biz && (clientByBiz(p.biz) || {}).id === pm.c.id && nameKey(p.name).replace(/\s/g, '') === nameKey(prim.name).replace(/\s/g, ''));   // 같은 이름의 다른 칸(납세의무자 등) 사업자번호가 그 화주 번호
    const strong = !pm.bizConflict && (pm.how === 'biz' || (pm.how === 'name' && (cs.st === 'same' || corro)));   // P0-3 사건 근거 없이 이름만 → 자동 아님
    return {v:'ship', cs, to:pm.c, prim:prim.role, strong, rival, how:pm.how, bizConflict:!!pm.bizConflict,
      why:`포워더 기록 — 필증 ${prim.role} ${pm.c.name}(${pm.how === 'biz' ? '사업자번호' : corro ? '등록 이름 + 같은 업체 사업자번호' : '등록 이름'}${cs.st === 'same' ? ', 같은 사건' : ', 사건 근거 없음'}${pm.bizConflict ? ', 사업자번호 다름' : ''})`};
  }
  return {v:'ex', kind:'party', cs, pm:pm.c, prim:prim.role, reread:legacy, why:`필증 ${prim.role} ${pm.c.name} — 기록 업체 ${clientName(r.clientId)}와 다름${pm.bizConflict ? '(사업자번호도 다름)' : ''}`};
}
/* 한 기록 전체 판단 — 실제로 바꾸지 않고 계획만 */
function certPlan(r){
  const ev = (r.certs || []).map(c => ({c, e:certEval(r, c)}));
  const old = certOld(r), plan = {relink:[], move:null, ex:[], hint:null, unverified:[], ev};
  ev.forEach(x => {
    if(x.e.v === 'relink'){ const g = autoMoveGuard(r, 'relink'); if(g.ok) plan.relink.push(x); else plan.ex.push({c:x.c, e:{...x.e, v:'ex', why:x.e.why + (g.why === 'old' ? ' (완료 90일 지남 — 자동으로 옮기지 않음)' : ' (되돌린 뒤 같은 근거 — 자동으로 옮기지 않음)')}}); }
  });
  const rest = ev.filter(x => x.e.v !== 'relink');
  const ships = rest.filter(x => x.e.v === 'ship'), tgt = [...new Set(ships.map(x => x.e.to.id))];
  const others = rest.filter(x => x.e.v === 'ex').map(x => x.e.pm).filter(Boolean).map(c => c.id).filter(id => !tgt.includes(id));
  const selfMatch = rest.some(x => x.e.v === 'ok' && x.e.kind === 'match');
  if(ships.length){
    const allTo = [...new Set([...tgt, ...others, ...ships.flatMap(x => x.e.rival.map(c => c.id))])];
    const sure = tgt.length === 1 && allTo.length === 1 && !selfMatch && ships.every(x => x.e.strong);
    const to = db.clients.find(c => c.id === tgt[0]);
    if(sure){ const g = autoMoveGuard(r, 'move');
      if(g.ok) plan.move = {to, why:ships[0].e.why};
      else if(g.why === 'old' || g.why === 'undone') plan.hint = {id:to.id, why:ships[0].e.why + (g.why === 'old' ? ' — 완료 90일 지남, 관계만 표시' : ' — 되돌린 뒤 같은 근거, 관계만 표시')};
      else plan.ex.push({c:ships[0].c, e:{v:'ex', kind:'manual-client', pm:to, prim:ships[0].e.prim, why:`업체를 직접 지정한 기록 — 필증 ${ships[0].e.prim}${josa(ships[0].e.prim, '은')} ${to.name}`}});
    } else {
      const why = allTo.length > 1 || selfMatch ? `필증 화주 후보가 여럿(${[...new Set([...allTo, ...(selfMatch ? [r.clientId] : [])])].map(clientName).join(', ')}) — 자동으로 옮기지 않음`
        : `${ships[0].e.why} — 근거가 약해 자동으로 옮기지 않음`;
      plan.ex.push({c:ships[0].c, e:{v:'ex', kind:allTo.length > 1 || selfMatch ? 'multi' : 'party', pm:to, prim:ships[0].e.prim, why}});
    }
  }
  rest.filter(x => x.e.v === 'ex').forEach(x => plan.ex.push(x));
  rest.filter(x => x.e.v === 'unverified').forEach(x => plan.unverified.push(x));
  if(old) plan.ex = plan.ex.filter(x => x.e.kind === 'conflict');         // 오래된 완료 건: 다른 사건 필증만 예외, 나머지는 표시 안 함
  return plan;
}
/* ---- 변경 기록(바뀐 칸만)·되돌리기 ---- */
const CF_KEYS = ['clientId', 'via', 'viaBy', 'viaSt', 'viaWhy', 'billTo', 'billBy', 'billSt', 'billWhy', 'billRef', 'billId', 'assignee', 'files', 'certs', 'refNo', 'refNoBy', 'refs', 'bl', 'blBy', 'tax', 'stage', 'status', 'date', 'autoDone', 'autoDoneUndo', 'certMismatch', 'certRead', 'itemId', 'summary'];
const cfSnap = r => { const o = {}; CF_KEYS.forEach(k => { o[k] = r[k] === undefined ? null : JSON.parse(JSON.stringify(r[k])); }); return o; };
function cfLog(r, before, what){
  const after = cfSnap(r), b = {}, a = {};
  CF_KEYS.forEach(k => { const x = JSON.stringify(before[k]), y = JSON.stringify(after[k]); if(x !== y){ b[k] = before[k]; a[k] = after[k]; } });
  if(!Object.keys(b).length) return;
  db.certFixLog = [...(db.certFixLog || []), {id:r.id, at:nowIso(), what, before:b, after:a}].slice(-1500);
}
function certFixUndo(){
  const log = db.certFixLog || []; let n = 0, kept = 0; const touched = new Set();
  [...log].reverse().forEach(x => { const r = db.records.find(y => y.id === x.id); if(!r) return; let d = 0;
    Object.keys(x.before).forEach(k => { const cur = JSON.stringify(r[k] === undefined ? null : r[k]); if(cur === JSON.stringify(x.before[k])) return; if(cur !== JSON.stringify(x.after[k])){ kept++; return; } if(x.before[k] === null) delete r[k]; else r[k] = x.before[k]; d++; });
    if(d){ addHist(r, `필증 재판단 되돌림(${x.what})`); r.updatedAt = nowIso(); n++; touched.add(r); } });
  touched.forEach(r => { const s = evidSig(r); r.noAuto = {move:s, relink:s, reopen:s}; delete r.certChkSig; });   // P0-6: 같은 근거로 다시 바꾸지 않음
  db.certFixLog = [];
  return {n, kept};
}
/* ---- 필증 떼기(다른 사건) — 그 필증으로 채운 값·단계·자동 완료 재판단 ---- */
function reopenAuto(r, why){
  if(!r.autoDone) return false;
  r.status = '진행중'; r.date = ''; r.autoDoneUndo = {at:today(), why}; delete r.autoDone;
  if(String(r.summary || '').startsWith('[자동 완료]')) r.summary = '';
  addHist(r, `자동 완료 취소 — ${why}, 다시 판단`); r.updatedAt = nowIso(); return true;
}
function certDetach(r, c, why){
  const left = (r.certs || []).filter(x => x !== c && x.file === c.file);
  r.certs = (r.certs || []).filter(x => x !== c);
  if(r.tax && ((c.declNo && r.tax.declNo && refSame(refTail(r.tax.declNo), refTail(c.declNo))) || (r.tax.file === c.file && !r.tax.declNo))) delete r.tax;
  r.refs = (r.refs || []).filter(x => !(String(x.why || '').includes(`필증 ${c.file}`) && (!c.declNo || refSame(refTail(x.no), refTail(c.declNo)) || (c.bl && blKey(x.no) === blKey(c.bl)))));
  const tok = fromCertTokens(r, c.file);
  if(r.refNo && c.declNo && refSame(refTail(r.refNo), refTail(c.declNo)) && ((r.refNoBy && r.refNoBy.file === c.file) || (!r.refNoBy && tok.includes('신고번호')))){ r.refNo = ''; delete r.refNoBy; }
  if(r.bl && c.bl && blKey(r.bl) === blKey(c.bl) && ((r.blBy && r.blBy.file === c.file) || (!r.blBy && tok.includes('B/L')))){ r.bl = ''; delete r.blBy; }
  if(r.itemBy && r.itemBy.file === c.file){ r.itemId = ''; delete r.itemBy; }
  reopenAuto(r, `필증(${c.file})이 다른 사건 것이라 뗌`);
  const f = (r.files || []).find(x => x.name === c.file);
  if(f && !left.length){
    r.files = r.files.filter(x => x !== f); if(r.certRead) delete r.certRead[f.id];
    db.fileBlock = db.fileBlock || {}; db.fileBlock[f.id] = [...new Set([...(db.fileBlock[f.id] || []), r.id])];
    if(typeof stageSrcLost === 'function') stageSrcLost(r, 'file', [f], why);
  }
  r.updatedAt = nowIso();
  return f || null;
}
function certRelink(r, c, t, why){
  const b0 = cfSnap(r), b1 = cfSnap(t);
  const f = certDetach(r, c, `필증이 ${t.caseNo || t.title} 것`) || (r.files || []).find(x => x.name === c.file);
  if(f && !(t.files || []).some(x => x.id === f.id)) addFiles(t, [{id:f.id, name:f.name, link:f.link || '', created:f.date || ''}]);
  if(f && db.fileBlock && db.fileBlock[f.id]) db.fileBlock[f.id] = db.fileBlock[f.id].filter(x => x !== t.id);
  t.certs = [...(t.certs || []).filter(x => x.declNo !== c.declNo), c].slice(-10);
  if(!t.refNo && c.declNo){ t.refNo = c.declNo; t.refNoBy = {file:c.file, at:today()}; }
  addHist(r, `필증 옮김(자동) → ${t.caseNo || t.title}: ${c.file} (${why})`);
  addHist(t, `필증 받음(자동) ← ${r.caseNo || r.title}: ${c.file} — 신고번호 ${c.declNo || '-'}`);
  t.updatedAt = nowIso(); delete t.certChkSig;
  cfLog(r, b0, '필증 옮김'); cfLog(t, b1, '필증 받음');
}
/* P0-5 청구처: 실제 청구 업체 id 보존 */
function billPayer(r){ return r.billId || (r.billTo === 'self' ? r.clientId : r.billTo === 'via' ? r.via : '') || ''; }
/* 화주 이동(자동·직접 공통, P1-10): 의뢰처(직접 지정 유지)·청구처(실제 업체·근거)·담당자·이력·수동 값 보존 */
function certMoveRec(r, to, why, auto){
  const b0 = cfSnap(r), from = db.clients.find(x => x.id === r.clientId);
  const keepVia = r.via && r.viaBy === 'manual' ? {via:r.via, viaBy:r.viaBy, viaSt:r.viaSt, viaWhy:r.viaWhy} : null;
  const payer = billPayer(r), keepBill = r.billTo ? {billTo:r.billTo, billBy:r.billBy, billSt:r.billSt, billWhy:r.billWhy, ...(r.billRef ? {billRef:r.billRef} : {})} : null;
  if(from && isFwd(from) && typeof moveToShipper === 'function') moveToShipper(r, from, to, why, auto);
  else { const was = r.clientId; r.clientId = to.id; if(!r.assignee && typeof clientAssignee === 'function') r.assignee = clientAssignee(to.id) || ''; r.updatedAt = nowIso(); addHist(r, `업체 옮김${auto ? '(자동)' : ''}: ${clientName(was)} → ${to.name} (근거: ${why})`); }
  if(keepVia) Object.assign(r, keepVia);
  if(keepBill){
    delete r.billRef; Object.assign(r, keepBill);
    if(payer){ if(payer === r.clientId){ r.billTo = 'self'; delete r.billId; } else if(payer === r.via){ r.billTo = 'via'; delete r.billId; } else r.billId = payer; }
    addHist(r, `청구처 유지: ${billLabel(r)} — ${r.billWhy || '기존 근거'}(${typeof ST_LAB !== 'undefined' ? ST_LAB[billStOf(r)] : ''})`);
  }
  delete r.certChkSig;
  cfLog(r, b0, auto ? '화주로 자동 이동' : '필증 업체로 옮김');
}
/* ---- 재판단 캐시: 기록·필증·메일·자료·번호·업체 등록 내용 (P1-8) ---- */
let clientsSigMemo = {k:'', v:''};
function clientsSig(){ const k = typeof tickKey === 'function' ? tickKey() : String(Date.now()); if(clientsSigMemo.k === k) return clientsSigMemo.v; const v = hashStr(db.clients.map(c => `${c.id}|${c.name}|${bizDigits(c.bizNo)}|${c.role || ''}|${(c.aliases || []).join(',')}|${c.archived ? 1 : 0}`).join(';')); clientsSigMemo = {k, v}; return v; }
function certSig(r){
  return hashStr(JSON.stringify([r.clientId, r.via || '', r.viaBy || '', r.refNo || '', r.bl || '', r.refNoBy || null, r.blBy || null, (r.refs || []).map(x => [x.no, x.kind, x.why]), (r.mails || []).map(m => [m.id, m.subject, (m.files || []).length]),
    (r.files || []).map(f => [f.id, f.name]), (r.certs || []).map(c => [c.file, c.declNo, c.bl || '', c.party || '', c.bizNo || '', c.parties || null]), r.certOk || null, (r.unipass || {}).dclrNo || '', r.status, r.date || '', r.noAuto || null,
    (r.history || []).filter(h => !h.auto && /^업체/.test(String(h.text || ''))).length, db.certRelV || 0, clientsSig()]));
}
/* ---- 기록 하나 재판단 ---- */
function certChk(r, opt){
  opt = opt || {};
  const res = {resolved:0, moved:0, relinked:0, reopened:0, ex:[], reread:0};
  if(!(r.certs || []).length){
    const m = r.certMismatch; if(!m) return null;
    const bf = !m.ok && (r.files || []).find(f => f.name === m.file);
    if(bf){
      if(!opt.dry){
        if(m.kind !== 'bundle') Object.assign(m, {kind:'bundle', why:`이 기록 필증이 없는 묶음 파일(${m.file}) — 다른 업체 필증 ${m.declNo || ''}은 각 기록으로 나눔, 이 파일이 이 기록 자료가 맞는지 확인`});
        /* 12/28 ② 예전 판은 수입 필증 사업자번호를 납세의무자 칸에서 읽어 이 기록 필증도 '다른 업체'로 나눴을 수 있음 → 역할을 읽는 새 판으로 한 번 다시 읽음(신고번호·주 역할로 다시 나눔) */
        if(!(r.certReread || {})[bf.id] && db.settings.certSrvOld !== today()){ r.certAgainRole = true; if(r.certRead) delete r.certRead[bf.id]; res.reread++; }
      }
      res.ex.push({e:{kind:'bundle'}}); return res;
    }
    if(!opt.dry){ delete r.certMismatch; } res.resolved = 1; return res;
  }
  const sig = certSig(r); if(!opt.force && !opt.dry && r.certChkSig === sig) return null;
  let plan = certPlan(r);
  if(opt.dry){ res.ex = plan.ex; res.plan = plan; return res; }
  if(plan.relink.length){ const wasAuto = !!r.autoDone; plan.relink.forEach(x => { certRelink(r, x.c, x.e.to, x.e.why); res.relinked++; }); if(wasAuto && !r.autoDone) res.reopened++; plan = certPlan(r); }
  if(plan.move){ certMoveRec(r, plan.move.to, plan.move.why, true); res.moved++; plan = certPlan(r); if(plan.move) plan.ex.push({c:r.certs[0], e:{kind:'multi', why:'옮긴 뒤에도 화주 판단이 안 섬'}}); }
  if(plan.hint) r.certShipper = plan.hint; else delete r.certShipper;
  const had = !!(r.certMismatch && !r.certMismatch.ok);
  if(plan.ex.length){
    const x = plan.ex[0];
    r.certMismatch = {file:x.c ? x.c.file : '', declNo:x.c ? x.c.declNo || '' : '', party:x.e.pm ? x.e.pm.name : '', kind:x.e.kind, why:x.e.why, n:plan.ex.length, at:(r.certMismatch && r.certMismatch.at) || today(),
      ...(x.e.pm ? {pm:x.e.pm.id, prim:x.e.prim} : {}), ...(x.e.role ? {role:x.e.role} : {})};
    /* P0-2: 자동 완료 건 근거 무효 — 다른 사건 필증, 또는 필증에서만 온 번호인데 화주가 다름 */
    const inval = plan.ex.some(y => ['conflict', 'multi'].includes(y.e.kind) || (['party', 'unreg', 'manual-client'].includes(y.e.kind) && y.e.cs && y.e.cs.st === 'unknown' && y.c && certIndep(r, y.c).refFromCert));
    if(inval && !certOld(r) && autoMoveGuard(r, 'reopen').ok && reopenAuto(r, `필증 확인 필요(${x.e.why})`)) res.reopened++;
    plan.ex.filter(y => y.e.reread && y.c).forEach(y => { const f = (r.files || []).find(z => z.name === y.c.file); if(f && !(r.certReread || {})[f.id]){ r.certAgainRole = true; if(r.certRead) delete r.certRead[f.id]; res.reread++; } });
  } else if(r.certMismatch && !r.certMismatch.ok){
    if(plan.unverified.length && plan.ev.every(x => x.e.v === 'unverified')){ r.certMismatch.why = `${plan.unverified[0].e.why} — 근거가 생기면 다시 판단`; r.certMismatch.kind = 'unverified'; plan.unverified.filter(y => y.e.reread).forEach(y => { const f = (r.files || []).find(z => z.name === y.c.file); if(f && !(r.certReread || {})[f.id]){ r.certAgainRole = true; if(r.certRead) delete r.certRead[f.id]; res.reread++; } }); }   // P1-7: 근거 없음은 해소로 보지 않음
    else { delete r.certMismatch; res.resolved = 1; if(had) addHist(r, '필증 업체 확인 해소(자동 재판단)'); }
  }
  r.certChkSig = certSig(r);
  res.ex = plan.ex;
  return res;
}
/* 원인 분류(보고용, 바꾸지 않음) */
const CERT_KIND_LAB = {bundle:'이 기록 필증 없는 묶음 파일', conflict:'다른 사건 필증', party:'필증 화주 다름', agency:'대행 관계 확인', 'manual-client':'업체 직접 지정과 다름', multi:'필증 화주 여럿', unreg:'미등록 화주', unverified:'판단 근거 부족'};
function certCauseOf(r){
  if(!(r.certs || []).length) return (r.files || []).some(f => f.name === (r.certMismatch || {}).file) ? '이 기록 필증 없는 묶음 파일' : '필증 요약 없음';
  const p = certPlan(r);
  if(p.relink.length) return '다른 사건 필증(옮길 기록 있음)';
  if(p.ex.some(x => x.e.kind === 'conflict')) return '다른 사건 필증(옮길 곳 모름)';
  if(p.move) return '포워더 의뢰 건(화주 분명)';
  if(p.hint) return '포워더 의뢰 건(완료 90일 지남·되돌림 — 관계만)';
  if(p.ex.length) return CERT_KIND_LAB[p.ex[0].e.kind] || '기타';
  if(p.ev.some(x => x.e.kind === 'dup')) return '같은 회사 중복 등록';
  if(p.ev.some(x => x.e.kind === 'agency' || x.e.kind === 'via')) return '확정된 대행 관계';
  if(p.ev.every(x => x.e.v === 'unverified')) return '판단 근거 없음(유지)';
  return '이미 해소됨(표시만 남음)';
}
/* 한 번: 기존 '다름' 일괄 재판단 — 백업(요약 칸) → 저장 정보로 재판단 → 남은 건만 다시 읽기 */
const CF_BACKUP_KEYS = ['clientId', 'via', 'viaBy', 'billTo', 'billBy', 'billSt', 'billId', 'assignee', 'refNo', 'bl', 'status', 'date', 'autoDone', 'certMismatch'];
function certJudgeAll(){
  if(db.settings.certJudge === '20261221b') return null;
  const olds = db.records.filter(r => r.certMismatch && !r.certMismatch.ok), before = {};
  olds.forEach(r => { const k = certCauseOf(r); before[k] = (before[k] || 0) + 1; });
  db.certFixBackup = {at:nowIso(), recs:olds.map(r => ({id:r.id, files:(r.files || []).map(f => f.id), certs:(r.certs || []).map(c => ({file:c.file, declNo:c.declNo})), ...Object.fromEntries(CF_BACKUP_KEYS.map(k => [k, r[k] === undefined ? null : r[k]]))}))};
  const tot = {resolved:0, moved:0, relinked:0, reopened:0, reread:0, ex:0};
  db.records.filter(r => (r.certs || []).length || r.certMismatch).forEach(r => {
    const b = cfSnap(r), was = !!(r.certMismatch && !r.certMismatch.ok), x = certChk(r, {force:true}); if(!x) return;
    if(was && !r.certMismatch) tot.resolved++;
    tot.moved += x.moved; tot.relinked += x.relinked; tot.reopened += x.reopened; tot.reread += x.reread;
    if(r.certMismatch && !r.certMismatch.ok) tot.ex++;
    if(was !== !!r.certMismatch || x.moved || x.relinked || x.reopened) cfLog(r, b, '필증 재판단');
  });
  const after = {}; db.records.filter(r => r.certMismatch && !r.certMismatch.ok).forEach(r => { const k = r.certMismatch.kind || '기타'; after[k] = (after[k] || 0) + 1; });
  db.settings.certJudge = '20261221b';
  db.settings.certJudgeRep = {at:nowIso(), before:olds.length, byCause:before, ...tot, after};
  if(typeof logProc === 'function') logProc('cert', `필증 업체 재판단: 기존 ${olds.length}건 → 자동 해소 ${tot.resolved}건(화주 이동 ${tot.moved} · 필증 옮김 ${tot.relinked}) · 자동 완료 다시 진행 ${tot.reopened} · 남은 예외 ${tot.ex}건 · 다시 읽기 ${tot.reread}건 (되돌리기: 시스템 관리 › 수집 상태)`);
  return db.settings.certJudgeRep;
}
function certChkAll(){
  let n = 0;
  db.records.forEach(r => { if(!(r.certs || []).length && !r.certMismatch) return;
    if(r.certChkSig && r.certChkSig === certSig(r)) return;
    const b = cfSnap(r), x = certChk(r, {force:true}); if(x && (x.moved || x.relinked || x.resolved || x.reopened)){ cfLog(r, b, '필증 재판단'); n++; } });
  return n;
}
/* P0-2: evalStages 맨 앞에서(자동 완료 판단 전에) */
function certPhase(){
  let n = 0;
  try{ if(typeof autoMergeClients === 'function') n += autoMergeClients(); }catch(e){ console.warn('autoMerge', e); }   // 12/28 ① 같은 업체 먼저 합침(필증 화주 다름이 같이 풀림)
  try{ if(typeof reconFill === 'function') n += reconFill(); }catch(e){ console.warn('reconFill', e); }             // 12/28 ⑤
  try{ certJudgeAll(); n += certChkAll(); }catch(e){ console.warn('certPhase', e); }
  try{ if(db.settings.certSrvOld && db.settings.certSrvOld !== today() && db.settings.certRetryAt !== today()){ db.settings.certRetryAt = today();   // 12/28 ② 서버가 예전 판이었으면 하루 한 번 다시 시도
    db.records.filter(r => r.certAgainRole).forEach(r => (r.files || []).forEach(f => { if(/\.pdf$/i.test(f.name || '') && !(r.certReread || {})[f.id] && r.certRead) delete r.certRead[f.id]; })); } }catch(e){}
  try{ if(typeof ledgerAlertSweep === 'function') n += ledgerAlertSweep(); }catch(e){ console.warn('ledgerSweep', e); }  // 12/28 ③
  return n;
}
function certFixHTML(){
  const R = db.settings.certJudgeRep, log = db.certFixLog || [];
  if(!R && !log.length) return '';
  const kv = o => Object.entries(o || {}).map(([k, v]) => `${esc(CERT_KIND_LAB[k] || k)} ${v}`).join(' · ') || '없음';
  return `<p class="hint">필증 업체 재판단${R ? `(${esc(R.at.slice(0, 10))}): 기존 ${R.before}건 — 원인 ${kv(R.byCause)} → 자동 해소 ${R.resolved}건(화주 이동 ${R.moved} · 필증 옮김 ${R.relinked}), 자동 완료 다시 진행 ${R.reopened || 0}건, 남은 예외 ${R.ex}건(${kv(R.after)}), 다시 읽기 ${R.reread}건` : ''}${log.length ? ` · 변경 ${log.length}건 보관` : ''}
    ${isAdmin() && log.length ? '<button class="mini" data-certfix-undo>되돌리기</button>' : ''}${isAdmin() && db.certFixBackup ? ' <button class="mini" data-certfix-dl>바꾸기 전 백업 내려받기</button>' : ''}</p>`;
}
document.addEventListener('click', e => {
  const u = db && e.target.closest('[data-certfix-undo]'), dl = db && e.target.closest('[data-certfix-dl]');
  if(dl && isAdmin()){ const blob = new Blob([JSON.stringify({backup:db.certFixBackup, log:db.certFixLog || []})], {type:'application/json'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `certfix-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return; }
  if(!u || !isAdmin()) return;
  if(!confirm('필증 재판단으로 바뀐 기록을 되돌릴까요? 바뀐 직후 그대로인 칸만 예전 값으로 돌아가고, 그 뒤 고친 값은 그대로 둡니다. 같은 근거로는 다시 자동으로 바꾸지 않습니다.')) return;
  const x = certFixUndo(); if(typeof logProc === 'function') logProc('cert', `필증 재판단 되돌림 ${x.n}건${x.kept ? ` (그 뒤 고친 칸 ${x.kept}개 유지)` : ''}`); commit(); toast(`${x.n}건을 되돌렸습니다.`);
});
