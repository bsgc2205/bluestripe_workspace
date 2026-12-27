'use strict';
/* ---------- 케이스 번호 (C1) ----------
   연도-구분-일련번호. I 수입, E 수출, F FTA, R 환급, C 컨설팅·기타 자문, X 기타.
   번호가 없는 기록은 저장(commit)할 때 접수일 순서로 자동 부여한다. 한 번 붙은 번호는 유형을 바꿔도 그대로 둔다. */
const CASE_CODE = {'수입통관':'I', '요건확인·검역':'I', '화학물질':'I', '수출신고':'E', 'FTA원산지':'F', 'FTA 원산지증명':'F', 'FTA 사후적용':'F', '수입·수출 미정':'X', '상담':'C', '관세환급':'R', 'AEO':'C', '품목분류':'C', '외환신고':'C'};
const CASE_RE = /\b(20\d{2})-([IEFRCX])-(\d{3,4})\b/;
function caseCode(type){ if(CASE_CODE[type]) return CASE_CODE[type]; const t = String(type || ''); return /수출|export/i.test(t) ? 'E' : /수입|import|통관/i.test(t) ? 'I' : 'X'; }   // 11/16 c: 직접 만든 유형 이름(수출통관·수입신고 등)도 수입·수출로
/* 11/16 수입·수출 근거: 신고번호 끝자리(X 수출·M 수입) → 필증 요약 → 유형. UNI-PASS 조회·보드 단계는 이 값을 따름 */
function declIO(r){
  const k = s => { const m = String(s || '').replace(/\s/g, '').match(/\d{5}-?\d{2}-?\d{6,7}([XM])$/); return m ? (m[1] === 'X' ? 'E' : 'I') : ''; };
  return k(r.refNo) || (r.refs || []).filter(x => x.kind === 'decl').map(x => k(x.no)).find(Boolean) || ((r.certs || []).map(c => c.kind).find(x => x === 'E' || x === 'I')) || '';
}
const ioMemo = new WeakMap();                                              // 화면 그리기 중 반복 계산 줄이기 (번호·필증·유형이 바뀌면 다시)
function recIO(r){
  const sig = `${r.type}|${r.refNo}|${(r.refs || []).length}|${(r.certs || []).length}`, m = ioMemo.get(r);
  if(m && m.sig === sig) return m.v;
  const d = declIO(r), c = caseCode(r.type), v = d || (c === 'E' || c === 'I' ? c : '');
  ioMemo.set(r, {sig, v}); return v;
}
/* 자동으로 정한 유형만 고침(직원이 창에서 유형을 바꾼 기록은 그대로) */
function typeAuto(r){ return (r.createdBy === 'auto' || (r.tags || []).includes('자동접수') || (r.tags || []).includes('자동수집')) && !(r.history || []).some(h => h.by && /(^|, )유형 [^,]* → /.test(h.text || '')); }   // 창에서 바꾼 '유형 A → B'만(자동 정정 이력은 제외)
function retypeRecord(r, type, why){
  if(!type || r.type === type) return false;
  const old = r.type, oldNo = r.caseNo;
  r.type = type;
  const used = oldNo && (r.mails || []).some(m => String(m.subject || '').includes(oldNo));   // 사건번호가 메일 제목에 쓰였으면 번호는 그대로
  if(oldNo && !used && CASE_RE.exec(oldNo) && CASE_RE.exec(oldNo)[2] !== caseCode(type)){ r.caseNoOld = oldNo; r.caseNo = ''; ensureCaseNos(db); }
  addHist(r, `업무 유형 자동 정정: ${old} → ${type} (${why})${r.caseNoOld === oldNo && r.caseNo !== oldNo ? ` · 사건번호 ${oldNo} → ${r.caseNo}` : ''}`);
  delete r.typeChk; r.updatedAt = nowIso();
  return true;
}
/* ---------- 11/16 e 관세 납부 방식: 월별납부 업체 ----------
   관세법 제9조 제3항: 월별납부 승인 업체는 납부기한이 같은 달에 속하는 세액을 그 달 말일까지 한꺼번에 납부(일반은 수리일부터 15일).
   판단: 업체 창에서 직접 지정(c.payMode) > 우리가 업체에 '월별납부고지서'를 메일로 보낸 적이 있음(c.payAuto, fixPayModes). '개별납부고지서' 메일이 붙은 건은 그 건만 개별(15일). */
const MONTHLY_NOTICE = /월별\s*(납부)?\s*고지서|월별\s*납부\s*고지/;
const SINGLE_NOTICE = /개별\s*(화물)?\s*(사후)?\s*납부\s*(고지|안내)|개별\s*납부\s*고지서/;
const PAY_MODE = {each:'건별 납부 (수리일부터 15일)', monthly:'월별납부 (그 달 말일 일괄)'};
function payModeOf(cid){ const c = db.clients.find(x => x.id === cid); if(!c) return 'each'; if(c.payMode === 'monthly' || c.payMode === 'each') return c.payMode; return c.payAuto && c.payAuto.mode === 'monthly' ? 'monthly' : 'each'; }
function recPayKind(r){ if(!isImp(r)) return ''; if(r.payKind === 'single') return 'single'; return payModeOf(r.clientId) === 'monthly' ? 'monthly' : 'each'; }
function monthEnd(d){ const [y, m] = String(d).slice(0, 7).split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`; }
/* 11/17 부가세 납부유예: 필증·신고서에 '부가세납부유예' 표시나 징수형태 14면 수입 때 부가세를 내지 않음 → 납부할 세액은 관세(등)뿐.
   관세가 0(FTA 등)이면 납부기한 자체가 없음. 업체 창에서 '부가세 납부유예 업체'로 지정할 수 있음(필증 세액을 못 읽은 건은 확인 필요로 표시) */
function vatDeferOf(r){
  if(!isImp(r)) return null;
  const t = r.tax || {}, c = db.clients.find(x => x.id === r.clientId) || {};
  if(t.vatDefer || t.clct === '14') return {src:'필증', duty:typeof t.duty === 'number' ? t.duty : null, total:t.total};
  if(c.vatDefer === 'on' || (c.vatDefer !== 'off' && c.vatDeferAuto)) return {src:'업체', duty:typeof t.duty === 'number' ? t.duty : null, total:t.total};
  return null;
}
function dutyNeedsPay(r){ const v = vatDeferOf(r); if(v) return v.duty !== 0; const t = r.tax || {}; return !(typeof t.total === 'number' && t.total === 0); }
function dutyNote(r){
  const v = vatDeferOf(r), m = recPayKind(r) === 'monthly' ? '월별납부 — 그 달 말일' : '';
  if(!v) return m;
  return [v.duty ? `부가세 납부유예 — 관세 ${v.duty.toLocaleString()}원만` : v.duty === null ? '부가세 납부유예 — 관세 있으면 그 금액만(필증 세액 확인)' : '', m].filter(Boolean).join(' · ');
}
function dutyDue(r, base){ const d15 = addPeriod(base, 15, 'd'); return recPayKind(r) === 'monthly' ? monthEnd(d15) : d15; }
function ensureCaseNos(d){
  const max = {};
  d.records.forEach(r => { const m = CASE_RE.exec(r.caseNo || ''); if(m){ const k = m[1] + '-' + m[2]; max[k] = Math.max(max[k] || 0, Number(m[3])); } });
  const todo = d.records.filter(r => !r.caseNo).sort((a, b) => (a.startDate || a.date || '').localeCompare(b.startDate || b.date || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  todo.forEach(r => {
    const y = (r.startDate || r.date || today()).slice(0, 4), k = y + '-' + caseCode(r.type);
    max[k] = (max[k] || 0) + 1;
    r.caseNo = `${k}-${String(max[k]).padStart(3, '0')}`;
  });
  return todo.length;
}
/* 두 PC가 같은 번호를 동시에 붙인 경우: 나중에 만든 기록의 번호를 비우고 다시 부여 */
function dedupeCaseNos(d){
  const seen = new Map();
  d.records.slice().sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')).forEach(r => {
    if(!r.caseNo) return;
    if(seen.has(r.caseNo)) r.caseNo = ''; else seen.set(r.caseNo, r.id);
  });
  ensureCaseNos(d);
}
function caseTagHTML(r){
  return r.caseNo ? `<button class="case-no" data-copy-case="${esc(r.caseNo)}" title="눌러서 [${esc(r.caseNo)}] 복사 — 메일 제목에 넣으면 이 기록에 자동 연결됩니다">${hl(r.caseNo)}</button>` : '';
}

/* ---------- 담당자 ---------- */
function assigneeName(id){ const a = accounts.find(x => x.id === id); return a ? a.name : (id || ''); }

/* ---------- 서류 종류 판별과 누락 표시 (C2) ---------- */
const DOC_TYPES = [
  ['PI·PO', /pro[\s-]?forma|(^|[^a-z])p\/?i([^a-z]|$)|purchase\s*order|(^|[^a-z])p\/?o([^a-z]|$)|발주서|주문서/i],   // 12/09 화주가 먼저 보내는 견적·발주서
  ['Invoice', /invoice|인보이스|(^|[^a-z])c\/?i([^a-z]|$)|commercial/i],
  ['Packing List', /packing|패킹|(^|[^a-z])p\/?l([^a-z]|$)/i],
  ['B/L', /(^|[^a-z])b\/?l([^a-z]|$)|선하증권|bill of lading|(^|[^a-z])awb([^a-z]|$)/i],
  ['원산지증명서', /원산지|(^|[^a-z])c\/?o([^a-z]|$)|certificate of origin|form\s?[ae]([^a-z]|$)/i],
  ['신고필증', /필증|면장|declaration/i],
  ['검역·검사', /검역|위생증명|phyto|health cert|검사성적|시험성적|분석/i],
  ['요건·확인서', /확인서|요건|msds|(^|[^a-z])sds([^a-z]|$)|(^|[^a-z])kc([^a-z]|$)|승인서|허가/i],
  ['정산서', /정산서|청구서|debit note/i]
];
const DEFAULT_DOCS = {'수입통관':['Invoice','Packing List','B/L'], '수출신고':['Invoice','Packing List']};
function docTypes(name){ const n = String(name || '').replace(/[_.-]+/g, ' '), t = DOC_TYPES.filter(([, re]) => re.test(n)).map(t => t[0]); return /pro\s?forma|freight\s*(invoice|bill)|운임\s*(청구|인보이스)|local\s*charge/i.test(n) ? t.filter(x => x !== 'Invoice') : t; }   // 12/20 P2-2: 선사 운임 인보이스도 CI가 아님   // 12/09: Proforma Invoice는 CI가 아님   // CI_PL처럼 한 파일에 여러 서류가 든 경우
function docType(name){ return docTypes(name)[0] || ''; }
/* 12/09 업무 흐름 표시: PI·PO → B/L → CI·PL(·CO) → 신고·수리 → 정산서 → 완료. 근거(첨부 이름·번호·UNI-PASS·정산서 메일)가 있는 단계만 ✓,
   뒤 단계가 끝났는데 근거가 없는 앞 단계는 '없음'(흐리게). 자동 완료 조건은 그대로(통관·청구·결과 전달 등) */
function flowSteps(r){
  const io = recIO(r);
  if(!['I', 'E'].includes(io) && r.type !== '수입·수출 미정') return null;
  const f = {}; recFiles(r).forEach(x => docTypes(x.name).forEach(t => { if(!f[t]) f[t] = x; }));
  const dk = t => (r.docs || []).some(x => (x.done && !x.na) && docType(x.text) === t);
  const st = stageOf(r), u = r.unipass || {}, nm = x => x ? x.name : '';
  const civ = !!(f['Invoice'] || dk('Invoice')), pl = !!(f['Packing List'] || dk('Packing List'));
  if(io === 'E'){                                                           // 12/20 ② 수출: PI·PO › CI·PL › 신고·수리 › 필증 회신 › (물류 업체만 선적) › 완료 › (월 수출내역서)
    const c = db.clients.find(x => x.id === r.clientId) || {}, dv = recDelivered(r), logi = recScope(r) === 'logi';
    return [
      {k:'pi', t:'PI·PO', ok:!!f['PI·PO'], why:nm(f['PI·PO'])},
      {k:'docs', t:f['원산지증명서'] ? 'CI·PL·CO' : 'CI·PL', ok:civ && pl, part:civ !== pl, why:[nm(f['Invoice']), nm(f['Packing List']), nm(f['원산지증명서'])].filter(Boolean).join(', ')},
      {k:'decl', t:'신고·수리', ok:!!(st.accept || st.customs || u.acceptedAt), part:!!(r.refNo || u.dclrNo), why:r.refNo ? '신고번호 ' + r.refNo : ''},
      {k:'cert', t:'필증 회신', ok:!!dv, why:dv ? `${dv.by}${dv.at ? ' ' + dv.at : ''}` : ''},
      ...(logi ? [{k:'ship', t:'선적', ok:!!st.customs, part:!!(r.bl || f['B/L']), why:st.customs ? '선적완료 ' + st.customs : nm(f['B/L'])}] : []),
      {k:'done', t:'완료', ok:r.status === '완료', why:r.autoDone ? '자동 완료' : ''},
      ...(c.expStmt || st.settle ? [{k:'settle', t:'월 내역서', ok:!!st.settle, why:st.settleBy || '월말 수출내역서 발송 전'}] : [])
    ];
  }
  return [
    {k:'pi', t:'PI·PO', ok:!!f['PI·PO'], why:nm(f['PI·PO'])},
    {k:'bl', t:'B/L', ok:!!(f['B/L'] || dk('B/L')), part:!!r.bl, why:nm(f['B/L']) || (r.bl ? 'B/L 번호만 — 파일 전' : '')},   // 12/09 b: 서류 확인과 맞춤(번호만 있으면 일부)
    {k:'docs', t:f['원산지증명서'] ? 'CI·PL·CO' : 'CI·PL', ok:civ && pl, part:civ !== pl, why:[nm(f['Invoice']), nm(f['Packing List']), nm(f['원산지증명서'])].filter(Boolean).join(', ')},
    {k:'decl', t:io === 'E' ? '신고·수리' : '신고·수리', ok:!!(st.accept || (io !== 'E' && st.customs) || u.cleared || u.acceptedAt), part:!!(r.refNo || u.dclrNo), why:r.refNo ? '신고번호 ' + r.refNo : ''},
    {k:'settle', t:settleMode(r) === 'monthly' ? '월정산 인계' : '정산서', ok:!!st.settle || (settleMode(r) === 'monthly' && r.status === '완료'), why:st.settleBy || ''},
    {k:'done', t:'완료', ok:r.status === '완료', why:r.autoDone ? '자동 완료' : ''}
  ];
}
function flowHTML(r){
  const s = flowSteps(r); if(!s) return '';
  const last = s.map(x => x.ok).lastIndexOf(true), cur = s.findIndex((x, i) => !x.ok && i > last);
  return `<div class="flow-row" aria-label="업무 흐름">${s.map((x, i) => {
    const cls = x.ok ? 'fl-ok' : i < last ? 'fl-skip' : i === cur ? 'fl-cur' : 'fl-todo';   // 12/09 b: 전역 .todo 클래스와 겹치지 않게
    const tip = x.ok ? (x.why || '확인됨') : i < last ? '근거 없음(뒤 단계로 확인)' : i === cur ? '지금 단계' + (x.part ? ' — 일부만 확인' : '') : '아직';
    return `<span class="fl ${cls}${x.part && !x.ok ? ' fl-part' : ''}" title="${esc(x.t + ': ' + tip)}">${x.ok ? '✓ ' : ''}${esc(x.t)}</span>`;
  }).join('<i class="fl-arr" aria-hidden="true">›</i>')}</div>`;
}
/* 12/09 대표 메일: 기록 카드에 늘 보이게 고정한 메일 한 통(r.pinMail) */
function pinMailHTML(r){
  const m = r.pinMail && (r.mails || []).find(x => x.id === r.pinMail);
  return m ? `<p class="pin-mail"><span class="tag how sure">대표 메일</span> ${hl(m.subject || '(제목 없음)')} <span class="hint">${esc(String(m.date || '').slice(0, 16).replace('T', ' '))} · ${esc(String(m.from || '').replace(/<.*>/, '').trim())}</span></p>` : '';
}
function recFiles(r){
  const fs = (r.files || []).map(f => ({...f, src:'drive'}));
  (r.mails || []).forEach(m => (m.files || []).forEach(n => fs.push({name:n, date:m.date, src:'mail'})));
  return fs;
}
function docStatus(r){
  const found = {};
  recFiles(r).forEach(f => docTypes(f.name).forEach(t => { if(!found[t] || (f.date || '') > (found[t].date || '')) found[t] = f; }));
  const req = (r.docs || []).length ? r.docs.map(x => ({label:x.text, type:docType(x.text) || x.text, done:x.done}))
    : (DEFAULT_DOCS[r.type] || []).map(t => ({label:t, type:t, done:false}));
  const list = req.map(x => ({...x, ok: x.done || !!found[x.type], file: found[x.type] || null}));
  const extra = Object.keys(found).filter(t => !list.some(x => x.type === t)).map(t => ({label:t, type:t, ok:true, file:found[t], extra:true}));
  return {list, extra};
}
/* ---------- 12/20 P2-2 선사 자료 = 사건 증빙 ----------
   선사·포워더가 보낸 도착통지(A/N)·D/O·운임 청구·부킹/S/R·B/L 사본·서렌더·프리타임/보관료를 따로 모으지 않고 그 사건의 증빙으로 본다.
   근거: 사건에 붙은 메일의 첨부 이름·Drive 자료 이름(어느 쪽이든), 외부에서 온 첨부 있는 메일의 제목. 종류마다 가장 최근 것 하나를 기록 아래 '선사 자료' 줄에.
   선사는 메일 도메인·B/L 앞 4글자로 연락처(선사·항공사·포워더)에서 찾아 D/O 방법 등 메모를 함께 보임. 원본은 메일·Drive에 그대로(복사 저장 안 함) */
const CARRIER_DOCS = [
  ['도착통지(A/N)', /arrival\s*notice|(?<![a-z])a\s*\/\s*n(?![a-z])|도착\s*(통지|안내)|입항\s*(안내|통보)/i],
  ['D/O', /(?<![a-z])d\s*\/\s*o(?![a-z])|delivery\s*order|화물\s*인도\s*지시/i],
  ['운임·선사 비용', /freight\s*(invoice|bill|charge)|운임\s*(청구|인보이스|내역|계산)|local\s*charge|(?<![a-z])thc(?![a-z])|선사\s*(비용|청구)/i],
  ['부킹·S/R', /booking\s*(confirm|note)|부킹\s*(확인|컨펌)|(?<![a-z])s\s*\/\s*r(?![a-z])|shipping\s*request|선적\s*요청서/i],
  ['B/L 사본·서렌더', /surrender|서렌더|써렌더|telex\s*release|(b\s*\/?\s*l|선하증권)\s*(copy|사본|draft|초안)|seaway\s*bill/i],
  ['프리타임·보관료', /free\s*time|프리\s*타임|demurrage|detention|보관료|체화료/i]
];
function carrierTypes(text){ const t = String(text || '').replace(/[_]+/g, ' '); return CARRIER_DOCS.filter(([, re]) => re.test(t)).map(x => x[0]); }
function carrierDocs(r){
  const found = {}, put = (type, x) => { if(!found[type] || (x.date || '') > (found[type].date || '')) found[type] = {type, ...x}; };
  (r.mails || []).forEach(m => {
    (m.files || []).forEach(n => carrierTypes(n).forEach(t => put(t, {date:m.date, name:n, mid:m.id, src:'mail'})));
    if((m.files || []).length && (!isOwn(m.from) || m.fwdFrom)) carrierTypes(m.subject).forEach(t => put(t, {date:m.date, name:m.subject, mid:m.id, src:'mail'}));
  });
  (r.files || []).forEach(f => carrierTypes(f.name).forEach(t => put(t, {date:f.date || f.created || '', name:f.name, link:f.link, src:'drive'})));
  return CARRIER_DOCS.map(x => found[x[0]]).filter(Boolean);
}
function carrierContact(r){
  const cs = (db.contacts || []).filter(c => /선사|항공사|포워더/.test(c.cat || '')); if(!cs.length) return null;
  const doms = new Set((r.mails || []).flatMap(m => typeof mailDomainsOf === 'function' ? mailDomainsOf(m) : []));
  const byDom = cs.filter(c => { const d = (String(c.email || '').toLowerCase().match(/@([a-z0-9.-]+)/) || [])[1]; return d && doms.has(d); });
  if(byDom.length === 1) return byDom[0];
  const pre = typeof carrierOf === 'function' ? carrierOf(r.bl) : ''; if(!pre) return null;
  const byPre = cs.filter(c => String(c.code || '').toUpperCase().split(/[,\s/]+/).includes(pre) || new RegExp(`\\b${pre}\\b`).test(String(c.name || '').toUpperCase()));
  return byPre.length === 1 ? byPre[0] : null;
}
function carrierHTML(r){
  const ds = carrierDocs(r); if(!ds.length) return '';
  const ct = carrierContact(r);
  return `<div class="carrier-row"><span class="hint">선사 자료</span>${ds.map(x => `<span class="doc ok" title="${esc(x.name)}">✓ ${esc(x.type)} ${esc(String(x.date || '').slice(5, 10).replace('-', '/'))}</span>`).join('')}${ct ? ` <button class="linkish" data-go="contacts" title="${esc([ct.phone, ct.note].filter(Boolean).join(' · '))}">${esc(ct.name)}</button>` : ''}</div>`;
}
function docsHTML(r){
  const {list, extra} = docStatus(r);
  if(!list.length && !extra.length) return '';
  const chip = x => `<span class="doc ${x.ok ? 'ok' : 'miss'}" title="${x.file ? esc(x.file.name) : (x.ok ? '체크리스트에서 확인함' : '아직 받지 않음')}">${x.ok ? '✓' : '✗'} ${esc(x.label)}</span>`;
  return `<div class="docs-row">${list.map(chip).join('')}${extra.map(chip).join('')}</div>`;
}
function filesHTML(r){
  const fs = (r.files || []).filter(f => f.name);
  if(!fs.length) return '';
  return `<details class="rec-mails"><summary>자료 ${fs.length}개</summary><ul>${fs.map(f => `<li>${safeUrl(f.link) ? `<a href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">${hl(f.name)}</a>` : hl(f.name)} <span class="hint">${esc(f.date || '')}${docType(f.name) ? ' · ' + esc(docType(f.name)) : ''}</span>${f.ver ? ` <span class="tag chk" title="같은 이름 자료의 새 버전(정정·수정)">v${f.ver}</span>` : ''}${f.id ? ` <button class="mini link-mv" data-file-mv="${esc(r.id)}|${esc(f.id)}" title="다른 기록으로 옮기거나 연결을 끊습니다">옮기기·떼기</button>` : ''}</li>`).join('')}</ul></details>`;
}
function addFiles(r, items){
  r.files = r.files || [];
  let n = 0;
  const fb = db.fileBlock || {};
  items.forEach(x => { if(x.id && (fb[x.id] || []).includes(r.id)) return;          // 사람이 뗀 자료는 그 기록에 다시 붙이지 않음 (11/15 b)
 if(x.name && !r.files.some(f => f.id === x.id || (f.name === x.name && f.link === x.link))){ r.files.push({id:x.id || uid(), name:x.name, link:x.link || '', date:x.created || x.date || '', ...(x.ver ? {ver:x.ver} : {})}); n++; } });
  return n;
}

/* ---------- 진행단계: 통관완료 → 정산완료 → 자동 완료 (G1) ----------
   r.stage = {customs:'YYYY-MM-DD', customsBy:'UNI-PASS…|메일|직접', settle:'YYYY-MM-DD', settleBy}
   수입: API001 수리 + (API049 납부 또는 반출신고) → 통관완료 (자동)
   수출: API002 수리일자 → 수리완료(stage.accept, 적재기한 등록) / 선적완료 → stage.customs('선적완료'로 표시) (자동)
   정산: 우리가 보낸 정산서·정산내역 메일(PDF 첨부, settleMail) → 청구 완료 (자동). 업체 정산 방식이 '월 정산'이면 통관완료만으로 완료.
   둘 다 되면 기록을 자동 완료하고(되돌리기 가능) r.autoDone에 근거를 남긴다. */
const SETTLE_RE = /정산서|정산\s*내역|비용\s*정산/;
/* 11/19: '청구 완료'로 보는 메일 = 제목 키워드(정산서·정산내역·비용 정산) + 우리 회사(@bsgc.co.kr)가 보냄 + PDF 첨부(또는 제목 머리말 [정산서…]).
   업체가 보낸 '정산 문의'·첨부 없는 안내는 청구 완료로 보지 않음. 메일이 빠진 건은 정산서 폴더(settle.js)가 메움 */
const SETTLE_TAG = /\[[^\]]*(정산서|정산\s*내역)[^\]]*\]/;                   // 우리 제목 머리말 '[정산서]'·'[163.정산서]'·'[11월 1차분 정산서 5건]' — 첨부 이름이 색인에 없는 메일도 인정
function settleMail(m){ return !!m && SETTLE_RE.test(m.subject || '') && isOwn(m.from) && !m.fwdFrom && ((m.files || m.attachments || []).some(f => /\.pdf\b/i.test(String(f))) || SETTLE_TAG.test(m.subject || '')); }
const kDecl = s => String(s || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
function stageOf(r){ return r.stage || {}; }
const isExp = r => recIO(r) === 'E';                                       // 11/16 c: 신고번호 끝자리(X/M)·필증이 유형보다 우선
const isImp = r => recIO(r) === 'I';
function stageName(r, k){ return k === 'accept' ? '수리완료' : k === 'customs' ? (isExp(r) ? '선적완료' : '통관완료') : '청구 완료'; }   // 11/16: 정산서 발송 = 청구 완료(입금 확인은 수금 상태로 따로)
/* 11/16 청구·수금 분리 — 업무(진행·후속·종결)와 별도로 청구 상태(청구 전 · 청구 완료 · 월정산 인계)·수금 상태(미확인 · 일부 입금 · 입금 확인) */
const PAY_ST = {none:'수금 미확인', part:'일부 입금', paid:'입금 확인'};
function billState(r){
  const st = stageOf(r), m = settleMode(r) === 'monthly';
  if(st.settle) return {k:'billed', t:'청구 완료'};
  if(m) return r.status === '완료' ? {k:'monthly', t:'월정산 인계'} : {k:'monthlyWait', t:'월정산'};
  return {k:'none', t:'청구 전'};
}
function payState(r){ return (r.pay && PAY_ST[r.pay.st]) ? r.pay : {st:'none'}; }
function payChipHTML(r){
  const b = billState(r);
  if(!['billed', 'monthly'].includes(b.k)) return '';
  const p = payState(r);
  return `<button class="stg pay-${p.st}" data-pay-set="${esc(r.id)}" title="수금 상태 — 눌러서 입금 확인을 기록">${PAY_ST[p.st]}${p.at ? ' ' + esc(String(p.at).slice(5, 10)) : ''}</button>`;
}
function openPayDialog(r){
  const p = payState(r);
  openDialog({title:`수금 — ${r.caseNo || ''} ${r.title || ''}`.slice(0, 60), saveLabel:'저장',
    body:`<p class="hint">정산서(청구서) 발송은 ‘청구 완료’까지만 반영합니다. 입금은 통장·회계 자료로 확인한 뒤 여기에 남기세요(은행 연동은 BSGC_Account에서 예정).</p>
      <label>수금 상태<select name="st">${opts(Object.entries(PAY_ST), p.st || 'none')}</select></label>
      <div class="row2"><label>입금일<input type="date" name="at" value="${esc(p.at || '')}"></label><label>근거·메모<input name="note" value="${esc(p.note || '')}" placeholder="예: 신한 11/20 입금 1,234,000원"></label></div>`,
    onSave(fd){ const st = fd.get('st') || 'none', at = fd.get('at') || '', note = String(fd.get('note') || '').trim();
      if(st !== 'none' && !at){ toast('입금일을 넣어 주세요.'); return false; }
      r.pay = {st, at, note, by:me ? me.id : '', on:nowIso()}; addHist(r, `수금: ${PAY_ST[st]}${at ? ' ' + at : ''}${note ? ' — ' + note : ''}`); r.updatedAt = nowIso(); }});
}
/* 수출 적재기한: 수리일부터 30일(관세법 제251조). UNI-PASS 적재의무기한이 있으면 그 날짜를 쓴다 */
/* 11/16: 기한 출처 d.src — 'uni'(UNI-PASS 적재의무기한) · 'ext'(연장 승인, 직원 입력) · 'calc'(수리일 + 30일 계산값). 계산값은 공식값이 오면 바뀌고, 연장 승인값은 더 늦은 공식값만 덮음 */
const DL_SRC = {uni:'UNI-PASS', ext:'연장 승인', calc:'계산값(수리일+30일)'};
function setLoadDue(r, base, due){
  if(!base && !due) return;
  r.deadlines = r.deadlines || [];
  const d = r.deadlines.find(x => x.kind === '수출물품 적재기한');
  const val = due || addPeriod(base, 30, 'd'), src = due ? 'uni' : 'calc';
  if(!d) r.deadlines.push({id:uid(), kind:'수출물품 적재기한', base:base || null, due:val, done:false, auto:true, src});
  else if(d.auto && due && d.due !== due && (d.src !== 'ext' || due > d.due)){ addHist(r, `적재기한 ${d.due} → ${due} (UNI-PASS${d.src === 'ext' ? ', 연장 반영' : ''})`); d.due = due; d.src = 'uni'; }
  else if(d.auto && due && d.due === due && d.src !== 'ext') d.src = 'uni';
}
function dlSrcTag(d){ if(d && d.note) return `<span class="tag how" title="관세법 제9조 제3항 — 납부기한이 같은 달에 속하는 세액은 그 달 말일까지">${esc(d.note)}</span>`; return d && d.kind === '수출물품 적재기한' ? `<span class="tag ${d.src === 'calc' || !d.src ? 'guess' : 'sure'} how" title="기한 출처">${DL_SRC[d.src || 'calc']}</span>` : ''; }   // 11/16 e 월별납부 표시
/* lv: 'ok'(확정 — UNI-PASS·필증 파일 메일·정산서 메일·직원 표시) | 'chk'(메일 글만 근거 — 확인 필요, 자동 완료 안 함).
   이미 'chk'로 표시된 단계에 확정 근거가 오면 등급만 올린다(UNI-PASS 날짜가 있으면 그 날짜로). */
/* 11/15 b ①: src = {mail:[메일 id], file:[파일 id]} — 단계의 근거 자료. 그 메일·파일을 떼거나 옮기면 stageSrcLost가 단계를 다시 '확인 필요'로 */
function addStageSrc(st, k, src){
  if(!src) return;
  const o = st[k + 'Src'] || {};
  ['mail', 'file'].forEach(t => { const v = [].concat(src[t] || []).filter(Boolean); if(v.length) o[t] = [...new Set([...(o[t] || []), ...v])]; });
  if(o.mail || o.file) st[k + 'Src'] = o;
}
/* 11/16: src.est — 실제 날짜가 없어 확인한 날을 임시로 넣은 단계(stage[k+'Est']). 나중에 실제 날짜가 오면 그 날짜로 바꾼다 */
function setStage(r, k, date, by, lv, src){
  r.stage = r.stage || {};
  lv = lv === 'chk' ? 'chk' : 'ok';
  if(r.stage[k]){
    addStageSrc(r.stage, k, src);
    if(r.stage[k + 'Est'] && date && !(src && src.est)){ const old = r.stage[k]; r.stage[k] = String(date).slice(0, 10); delete r.stage[k + 'Est']; r.stage[k + 'By'] = by; addHist(r, `${stageName(r, k)} 실제 날짜 확인: ${r.stage[k]} (임시 ${old}) — ${by}`); r.updatedAt = nowIso(); return true; }
    if(r.stage[k + 'Lv'] !== 'chk' || lv !== 'ok') return false;
    delete r.stage[k + 'Lv']; delete r.stage[k + 'Re'];
    if(/^UNI-PASS/.test(by) && date) r.stage[k] = String(date).slice(0, 10);
    else if(src && src.est) r.stage[k + 'Est'] = today();            // 11/22 b: 확정 근거는 왔지만 실제 날짜가 없으면 '날짜 미확인'
    r.stage[k + 'By'] = `${r.stage[k + 'By'] || ''} → ${by}`;
    addHist(r, `${stageName(r, k)} 확인됨 (${by})`);
    r.updatedAt = nowIso();
    return true;
  }
  r.stage[k] = String(date || today()).slice(0, 10); r.stage[k + 'By'] = by;
  if(!date || (src && src.est)) r.stage[k + 'Est'] = today(); else delete r.stage[k + 'Est'];
  addStageSrc(r.stage, k, src);
  if(lv === 'chk') r.stage[k + 'Lv'] = 'chk';
  addHist(r, `${stageName(r, k)} ${r.stage[k]} (${by}${lv === 'chk' ? ' — 메일 글만 근거, 확인 필요' : ''})`);
  r.updatedAt = nowIso();
  return true;
}
function settleMode(r){ const c = db.clients.find(x => x.id === r.clientId); return (c && c.settleMode) || 'each'; }
/* ---------- 12/20 ② 월 수출내역서 ----------
   수출은 건별 정산서를 보내지 않고 월말에 '수출(통관)내역서'를 화주에게 보내 그달 진행 건을 확인한다.
   우리가 보낸 내역서 메일(제목) → db.expStmt[업체][YYYY-MM] = {at, mid, subj}, 그 업체는 '월 수출내역서 업체'(c.expStmt)로 배움.
   그 달 수출 기록(수리월 기준)은 청구 완료(월 내역서)로 표시. 내역서 업체가 지난달(말일 전날부터는 이번 달도) 수출 건이 있는데 메일이 없으면 확인함. */
const EXP_STMT_RE = /수출\s*(통관)?\s*(청구)?\s*내역(서)?/;
function expStmtMail(m){ return !!m && isOwn(m.from) && !m.fwdFrom && EXP_STMT_RE.test(m.subject || ''); }
function expStmtYm(m){
  const d = String(m.date || '').slice(0, 10); if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const y = +d.slice(0, 4), mo = +d.slice(5, 7), k = /(\d{1,2})\s*월/.exec(m.subject || '');
  if(k && +k[1] >= 1 && +k[1] <= 12){ const n = +k[1]; return `${n > mo + 1 ? y - 1 : y}-${String(n).padStart(2, '0')}`; }   // 1월 초에 보낸 '12월' 내역서는 지난해
  return (+d.slice(8, 10) <= 15 ? addPeriod(d.slice(0, 8) + '01', -1, 'm') : d).slice(0, 7);   // 제목에 달이 없으면 15일까지는 지난달 것
}
function expRecYm(r){ return String(stageOf(r).accept || stageOf(r).customs || r.date || r.startDate || '').slice(0, 7); }
/* 12/20 P0-02: 수리(확정)된 날 — 수리 전·확인 필요·보류 건은 내역서 대상이 아님 */
function expAcc(r){ const st = stageOf(r); return st.accept && st.acceptLv !== 'chk' ? st.accept : st.customs && st.customsLv !== 'chk' ? st.customs : ''; }
const DECL_ALL = /\d{5}-?\d{2}-?\d{6,7}[A-Z]?/g;
function expStmtScan(){
  if(typeof mailCache === 'undefined' || !mailCache || typeof threadsOf !== 'function') return 0;
  db.expStmt = db.expStmt || {}; let n = 0;
  mailCache.filter(expStmtMail).forEach(m => {
    const ym = expStmtYm(m), t = threadsOf([m])[0], c = t && typeof threadClient === 'function' ? threadClient(t) : null;
    if(!ym || !c) return;
    const o = db.expStmt[c.id] = db.expStmt[c.id] || {}, at = String(m.date).slice(0, 10), x = o[ym] = o[ym] || {at, mid:m.id, subj:String(m.subject || '').slice(0, 80), sends:[]};
    x.sends = x.sends || (x.mid ? [{at:x.at, mid:x.mid, subj:x.subj, decls:[]}] : []);
    if(x.sends.some(z => z.mid === m.id)) return;                            // 정정본·추가 발송은 따로 보존
    const decls = [...new Set(`${m.subject || ''} ${m.snippet || ''} ${(m.attachments || []).join(' ')}`.match(DECL_ALL) || [])].map(d => d.replace(/-/g, ''));
    x.sends.push({at, mid:m.id, subj:String(m.subject || '').slice(0, 80), decls, fix:/정정/.test(m.subject || '')}); x.sends.sort((p, q) => p.at < q.at ? -1 : 1);
    if(at < x.at){ x.at = at; x.mid = m.id; } n++;
    if(!c.expStmt && !c.expStmtOff){ c.expStmt = {at:today(), by:'mail'}; c.updatedAt = nowIso(); }
  });
  /* 포함 판단: 내역서 메일에 신고번호가 적혀 있으면 그 번호만, 없으면 '보내기 전에 수리된 건'(같은 날 수리는 확인 필요). 보낸 뒤 수리된 건은 다음 발송 대상 */
  Object.entries(db.expStmt).forEach(([cid, o]) => Object.entries(o).forEach(([ym, x]) => {
    const sends = x.sends || (x.mid || x.manual ? [{at:x.at, mid:x.mid, subj:x.subj, decls:[], manual:x.manual}] : []), listed = new Set(sends.flatMap(z => z.decls || []));
    db.records.filter(r => r.clientId === cid && isExp(r) && r.status !== '보류' && !stageOf(r).settle && expRecYm(r) === ym).forEach(r => {
      const acc = expAcc(r); if(!acc) return;
      const k = String(r.refNo || '').replace(/-/g, ''), by = z => `메일: ${+ym.slice(5)}월 수출내역서 ${z.at}${z.manual ? ' (직접 표시)' : ''}`;
      if(listed.size){ const z = sends.find(q => (q.decls || []).includes(k)); if(k && z && setStage(r, 'settle', z.at, by(z) + ' — 신고번호 포함', 'ok', z.mid ? {mail:z.mid} : null)) n++; return; }
      const z = sends.find(q => acc < q.at) || sends.find(q => acc === q.at);
      if(z && setStage(r, 'settle', z.at, by(z) + (acc === z.at ? ' — 같은 날 수리, 포함 여부 확인' : ' — 발송 전 수리 건'), acc === z.at ? 'chk' : 'ok', z.mid ? {mail:z.mid} : null)) n++;
    });
  }));
  return n;
}
function expStmtDue(){
  const td = today(), ym0 = td.slice(0, 7), prev = addPeriod(ym0 + '-01', -1, 'm').slice(0, 7), last = addPeriod(addPeriod(ym0 + '-01', 1, 'm'), -1, 'd');
  const months = [prev, ...(td >= addPeriod(last, -1, 'd') ? [ym0] : [])], out = [];
  db.clients.filter(c => c.expStmt && !c.expStmtOff && !c.archived).forEach(c => months.forEach(ym => {
    const x = ((db.expStmt || {})[c.id] || {})[ym], sent = !!(x && ((x.sends || []).length || x.mid || x.manual));
    const rs = db.records.filter(r => r.clientId === c.id && isExp(r) && r.status !== '보류' && expRecYm(r) === ym && expAcc(r) && !stageOf(r).settle);   // 수리된 건 중 내역서에 아직 안 들어간 것만
    if(rs.length) out.push({c, ym, n:rs.length, late:ym < ym0, sent});
  }));
  return out;
}
function stageHTML(r){
  const st = stageOf(r), u = r.unipass || {}, out = [];
  const btn = (k, label) => st[k + 'Lv'] === 'chk'
    ? `<button class="stg chk" data-unstage="${esc(r.id)}|${k}" title="${esc(st[k + 'By'] || '')} — 메일 글만 근거입니다. UNI-PASS·필증으로 확인되면 자동으로 확정됩니다. 잘못 표시했으면 눌러서 취소">${label}? ${esc(st[k].slice(5))} · 확인 필요</button><button class="mini strong" data-stage-ok="${esc(r.id)}|${k}" title="필증·UNI-PASS로 직접 확인했으면 누르세요">확인 완료</button>`
    : `<button class="stg ok" data-unstage="${esc(r.id)}|${k}" title="${esc(st[k + 'By'] || '')}${st[k + 'Est'] ? ' — 실제 날짜 미확인(확인한 날로 임시 표시)' : ''} — 잘못 표시했으면 눌러서 취소">${label} ${st[k + 'Est'] ? '(날짜 미확인)' : esc(st[k].slice(5))}</button>`;
  if(isExp(r)){
    const ld = (r.deadlines || []).find(x => x.kind === '수출물품 적재기한');
    if(st.accept) out.push(btn('accept', '수리완료'));
    if(st.customs) out.push(btn('customs', '선적완료'));
    else if(st.accept || u.accepted) out.push(`<span class="stg">선적 전${ld && !ld.done ? ' · 적재기한 ' + esc(ld.due.slice(5)) : ''}</span>`);
  } else if(st.customs){ out.push(btn('customs', '통관완료')); if(u.paid === false && dutyNeedsPay(r) && (r.deadlines || []).some(x => x.kind === '관세 납부기한' && !x.done)) out.push('<span class="stg">관세 납부 확인 전</span>'); }
  else if(u.cleared && !u.paid && !u.released) out.push('<span class="stg">수리 · 납부 확인 전</span>');
  if(st.settle) out.push(btn('settle', '청구 완료'));
  const pc = payChipHTML(r); if(pc) out.push(pc);
  if(u.mdfy) out.push(`<span class="stg">정정: ${esc(u.mdfy)}</span>`);
  if(u.req) out.push(`<span class="stg">요건: ${esc(u.req)}</span>`);
  if(u.reqRqst) out.push(`<span class="stg">요건신청: ${esc(u.reqRqst)}</span>`);
  if(u.ldp) out.push(`<span class="stg${u.ldp === '검사대상' ? ' warn' : ''}">적재지검사: ${esc(u.ldp)}</span>`);
  if(u.bond) out.push(`<span class="stg">담보해제: ${esc(u.bond)}</span>`);
  if(u.condTxt) out.push(`<span class="stg${r.cond && r.cond.zero ? ' ok' : ''}">${esc(u.condTxt)}</span>`);
  if(u.shedTxt && !u.released) out.push(`<span class="stg" title="${esc(u.shedNm || '')}">${esc(u.shedTxt)}</span>`);
  if(r.autoDone) out.push(`<span class="stg auto" title="${esc(r.autoDone.reason || '')}">자동 완료</span>`);
  return out.length ? `<span class="stages">${out.join('')}</span>` : '';
}
/* 11/15 S-01: 단계별 근거 한 줄 — 무엇으로·언제·자동/직접·확정/확인 필요 */
function stageWhyHTML(r){
  const st = r.stage || {}, ks = ['accept', 'customs', 'settle'].filter(k => st[k]);
  if(!ks.length && !r.autoDone) return '';
  const src = by => /^UNI-PASS/.test(by) ? 'UNI-PASS' : /^메일/.test(by) ? '메일' : /필증|자동 수집/.test(by) ? '필증 자료' : by ? '직접' : '';
  const li = ks.map(k => { const by = String(st[k + 'By'] || ''), chk = st[k + 'Lv'] === 'chk';
    return `<li><b>${esc(stageName(r, k))}</b> ${st[k + 'Est'] ? `날짜 미확인(${esc(st[k + 'Est'])} 확인)` : esc(st[k])} · ${esc(src(by) || '근거 없음')}${chk ? ' <span class="tag chk">확인 필요</span>' : ''} <span class="hint">${esc(by.slice(0, 120))}</span></li>`; });
  if(r.autoDone) li.push(`<li><b>자동 완료</b> ${esc(String(r.autoDone.at || '').slice(0, 10))} <span class="hint">${esc(r.autoDone.reason || '')}</span></li>`);
  return `<details class="rec-mails stage-why"><summary>단계 근거 ${ks.length}</summary><ul>${li.join('')}</ul></details>`;
}
function stageActsHTML(r){
  if(r.status === '완료') return r.autoDone ? `<button class="mini" data-undo-auto="${esc(r.id)}">완료 되돌리기</button>` : '';
  const st = stageOf(r), b = [];
  if(isExp(r) && !st.accept && !st.customs) b.push(`<button class="mini" data-stage="${esc(r.id)}|accept">수리완료</button>`);
  if(!st.customs) b.push(`<button class="mini" data-stage="${esc(r.id)}|customs">${stageName(r, 'customs')}</button>`);
  if(!st.settle && settleMode(r) !== 'monthly') b.push(`<button class="mini" data-stage="${esc(r.id)}|settle" title="정산서(청구서)를 보냈으면 누르세요">청구 완료</button>`);
  if(isExp(r) && st.accept && !st.customs) b.unshift(`<button class="mini" data-ship-set="${esc(r.id)}" title="선적 예정일·다음 확인일·업무 범위">선적 일정${(r.ship || {}).etd ? ' ' + esc(r.ship.etd.slice(5)) : ''}</button>`);   // 11/16
  if((r.tags || []).includes('자동접수') && (r.history || []).length <= 6) b.push(`<button class="mini" data-intake-undo="${esc(r.id)}" title="업무가 아닌 메일이 자동 접수됐으면 취소하세요. 메일은 다시 접수되지 않습니다.">접수 취소</button>`);
  if(b.length <= 1) return b.join('');                                     // 11/14 P3: 다음 단계 버튼 하나만 보이고 나머지는 '단계 ▾'
  return b[0] + `<details class="stage-more"><summary class="mini">단계 ▾</summary>${b.slice(1).join('')}</details>`;
}
/* 11/22 ③ 업무 범위별 필수 종결 조건 — 필수 항목만 종결을 막고, 참고 항목·수금 대기는 막지 않음.
   필수: (공통) 통관(수입 수리 / 수출 선적) 확인 + 청구 완료(월 정산 업체는 월정산 인계) — 둘 다 '확인 필요'(chk)가 아니어야 함
         (공통) 결과 전달 — 필증 송부 메일, 체크리스트 '필증 송부' 완료·해당 없음, 또는 직접 '전달함'(업체 설정 '결과 전달 별도'면 제외)
         (수출 물류 포함 범위) 물류 후속 체크 항목 완료·해당 없음
         (수입) 관세 납부기한이 열려 있음 — UNI-PASS 납부 확인·정산서 영수일로 저절로 풀림(기한 전에는 확인함에 올리지 않음)
         (공통) 해소 근거 없는 대기 — 상대 회신 메일이 없고 수금 대기가 아닌 것
   참고: 체크리스트의 나머지 항목, 참고 서류, 청구처·의뢰처 확인, 수금(입금) 상태는 종결을 막지 않음. */
const PAY_WAIT = /입금|수금|결제|송금|대금|payment/i;
/* 결과(필증) 전달 근거와 날짜: 직접 표시 · 필증 송부 메일 · 체크리스트 '필증 송부' 단계 · 업체 설정(결과 전달 별도) */
/* 12/28 ④ 보낸 필증 메일이 수집되지 않아도(customs@ 참조 없음) 화주가 우리 필증 메일에 답장·전달한 메일이 오면 전달 근거로 봄.
   조건: 보낸 사람이 우리가 아님 · 제목이 RE:/FW:/회신 + 필증·면장 · 예정·요청 문구 없음 · 수리(통관) 날짜 이후 */
function deliveredByReply(r){
  const st = stageOf(r), base = (isExp(r) ? (st.accept || st.customs) : st.customs) || '';
  if(!base) return null;
  return (r.mails || []).filter(m => !isOwn(m.from) && String(m.date || '').slice(0, 10) >= base && /^\s*(re|fw|fwd|회신|답장|전달)\s*[:：\]]/i.test(String(m.subject || '')) && /필증|면장|면허|신고필증/.test(String(m.subject || '')) && !(typeof CERT_NEG !== 'undefined' && CERT_NEG.test(String(m.subject || ''))))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0] || null;
}
function recDelivered(r){
  const cl = db.clients.find(c => c.id === r.clientId) || {}, ck = r.checklist || [];
  const certStep = ck.find(x => STEP_EVENTS[1][1].test(x.text) && x.done && !x.na && (!x.auto || /파일/.test(x.auto))), ev = recEvents(r).certSent;   // 12/20: 사람이 체크했거나 파일 근거로 체크된 것만
  if(r.delivered) return {at:r.delivered.at || '', by:'직접 확인'};
  if(ev) return {at:ev.date, by:ev.src};
  { const rp = deliveredByReply(r); if(rp) return {at:rp.date, by:`화주 회신 — “${String(rp.subject || '').slice(0, 30)}”`}; }   // 12/28 ④
  if(certStep) return {at:certStep.doneAt || '', by:'체크리스트'};
  if(cl.delivSkip) return {at:'', by:'업체 설정(결과 전달 별도)'};
  return null;
}
/* 12/20 P0-01 재판단: 예전 규칙(필증 글만)으로 체크된 '필증 송부' 단계는 파일 근거가 없으면 되돌리고,
   필증 회신으로 자동 완료한 수출 건이 근거를 잃으면 다시 진행 중으로(사람이 완료한 건·직접 확인은 그대로) */
function delivRecheck(r){
  let ch = false;
  const ev = recEvents(r).certSent;
  if(r.status !== '완료' || (r.autoDone && /필증 회신/.test(r.autoDone.reason || ''))) (r.checklist || []).forEach(x => { if(x.done && !x.na && /^필증 송부 메일/.test(x.auto || '') && STEP_EVENTS[1][1].test(x.text) && !ev){ x.done = false; delete x.auto; delete x.doneAt; ch = true; } });
  if(r.status === '완료' && r.autoDone && /필증 회신/.test(r.autoDone.reason || '') && !recDelivered(r)){
    r.status = '진행중'; r.autoDoneUndo = {...r.autoDone, undoAt:today()}; delete r.autoDone; r.date = '';
    addHist(r, '자동 완료 취소 — 필증 회신 근거가 없어짐(필증 파일이 붙은 발송 메일 없음), 다시 판단'); ch = true;
  }
  if(ch) r.updatedAt = nowIso();
  return ch;
}
function doneBlockers(r){
  const out = [], ck = r.checklist || [], open = x => !x.done && !x.na;
  if(!recDelivered(r)) out.push({k:'deliv', t:'결과(필증) 전달 근거 없음'});
  if(typeof recScope === 'function' && recScope(r) === 'logi' && isExp(r)){
    const lo = ck.filter(x => open(x) && typeof LOGI_RE !== 'undefined' && LOGI_RE.test(x.text));
    if(lo.length) out.push({k:'logi', t:`물류 후속 ${lo.length}개 남음`});
    if(!stageOf(r).customs) out.push({k:'ship', t:'선적 확인 전(물류까지 수임 — UNI-PASS 선적완료로 풀림)'});   // 12/20 P0-04: 체크리스트가 비어 있어도 미선적이면 종결 안 함
  }
  /* 12/20 P0-03: 납부기한 기록이 없다는 것만으로 납부 완료로 보지 않음. 수입·건별 납부·낼 세액이 있으면 UNI-PASS 납부 확인(API049, 재조회),
     정산서 영수일·직접 처리로 닫힌 납부기한이 있어야 함. 세액 0(관세 0·부가세 납부유예 등)·월별납부 업체는 해당 없음 */
  if(isImp(r) && recPayKind(r) !== 'monthly' && dutyNeedsPay(r)){
    const u = r.unipass || {}, dl = (r.deadlines || []).filter(x => x.kind === '관세 납부기한'), open = dl.filter(x => !x.done).sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const paid = u.paid === true || (dl.length && !open.length);
    if(!paid){ const cs = stageOf(r).customs, due = open.length ? open[0].due : cs ? addPeriod(cs, 15, 'd') : '';
      out.push({k:'duty', t:open.length ? `관세 납부 확인 전(기한 ${open[0].due})` : '관세 납부 확인 전(납부 근거 없음 — UNI-PASS 납부 조회 대기)', due}); }
  }
  if(r.certMismatch && !r.certMismatch.ok) out.push({k:'cert', t:`필증 확인 필요 — ${r.certMismatch.why || '필증 업체·사건 다름'}`});   // 12/21: 필증 예외가 남은 건은 자동 완료하지 않음
  const w = r.wait;
  if(w && w.who && !PAY_WAIT.test(`${w.note || ''} ${w.who}`) && !(typeof waitReply === 'function' && waitReply(r))) out.push({k:'wait', t:`대기 중(${(typeof WAIT_PARTY !== 'undefined' && WAIT_PARTY[w.who]) || w.who})${w.note ? ' — ' + w.note : ''}`});
  return out;
}
function autoComplete(r, why){
  if(r.status === '완료' || r.autoDoneOff) return false;
  if(r.cond && r.cond.kind && !r.cond.zero) return false;            // 재수출·재수입 잔량 관리 건은 잔량이 0이 될 때까지 진행 중
  const st = stageOf(r), exp = isExp(r);
  /* 12/20 ② 수출: 수출신고수리 + 필증 회신(결과 전달)으로 완료. 건별 정산서는 보내지 않고(월말 수출내역서로 화주와 확인), 선적·B/L은 완료를 막지 않음 —
     적재기한(수리일 + 30일)은 완료 뒤에도 남아 UNI-PASS 선적완료로 저절로 처리되고, 임박·지남은 확인함에 나옴 */
  const acc = exp ? (st.accept || st.customs) : '', accLv = exp ? (st.accept ? st.acceptLv : st.customsLv) : '';
  if(exp){ if(!acc || accLv === 'chk') return false; }
  else {
    if(!st.customs || !(st.settle || settleMode(r) === 'monthly')) return false;
    if(st.customsLv === 'chk' || (st.settle && st.settleLv === 'chk')) return false;   // 메일 글만 근거인 통관·청구는 확인 뒤에 완료(11/22: 청구 chk도)
  }
  const bl = doneBlockers(r), key = bl.map(x => x.t).join(' · ');
  if(bl.length){ if((r.doneBlock || {}).why !== key){ r.doneBlock = {why:key, ks:bl.map(x => x.k), at:today(), ...(bl.find(x => x.due) ? {due:bl.find(x => x.due).due} : {})}; r.updatedAt = nowIso(); } return false; }   // 필수 항목이 남으면 종결 대기(확인함 '종결 대기')
  delete r.doneBlock;
  r.status = '완료';
  const dv = exp ? recDelivered(r) : null;
  r.date = (exp ? [acc, dv && dv.at] : [st.customs, st.settle]).filter(Boolean).sort().slice(-1)[0];
  const reason = exp ? [`수출신고수리 ${acc} (${(st.accept ? st.acceptBy : st.customsBy) || ''})`, `필증 회신 ${dv.at || ''} (${dv.by})`.replace(' ()', ''), st.settle ? `청구 완료 ${st.settle}` : '정산은 월 수출내역서'].join(', ')
    : [`${stageName(r, 'customs')} ${st.customs} (${st.customsBy || ''})`, st.settle ? `청구 완료 ${st.settle} (${st.settleBy || ''})` : '월 정산 업체 — 월정산 인계'].join(', ');
  r.autoDone = {at:nowIso(), reason, assignee:r.assignee || ""};   // 12/20 W1: 완료 당시 담당(관리 건 귀속)
  addHist(r, '자동 완료: ' + reason);
  if(r.wait && typeof waitReply === 'function' && waitReply(r)){ addHist(r, '대기 해제 (완료 — 상대 회신 확인)'); delete r.wait; }   // 11/22 ③: 해소 근거가 있을 때만 대기 종료(수금 대기 등은 남김)
  proposeFromRecord(r);
  if(!String(r.summary || '').trim()){
    const ck = (r.checklist || []);
    r.summary = `[자동 완료] ${reason}` + (ck.length ? '\n처리 단계\n' + ck.map(x => `${x.done ? '✓' : x.na ? '×' : '–'} ${x.text}${x.doneAt ? ` (${x.doneAt})` : ''}${x.na ? ` (해당 없음${x.na.note ? ': ' + x.na.note : ''})` : ''}`).join('\n') : '');
  }
  r.updatedAt = nowIso();
  return true;
}
/* ---------- 단계·서류 체크리스트 자동 체크 (목표 5) ----------
   메일(서류 수령·필증 송부·정산서)과 UNI-PASS(반입·신고·수리·반출·납부·선적·요건)에서 일어난 일을 절차 단계 문장에 맞춰 체크하고 날짜·근거를 남긴다.
   담당자가 자동 체크를 해제하면(autoOff) 다시 체크하지 않는다. */
const STEP_EVENTS = [
  ['docs', /선적\s*서류|서류\s*(수령|접수|확인|검토|받)|인보이스|invoice|packing|b\/?l\s*(수령|접수)/i],
  ['certSent', /필증.*(송부|발송|전달|전송|회신)|(송부|발송|전달).*필증/],
  ['settle', /정산|청구|계산서|비용\s*안내/],
  ['release', /반출/],
  ['paid', /납부|세금|세액|관세\s*납/],
  ['loaded', /선적|적재|출항|on\s*board/i],
  ['accept', /수리|통관\s*완료|면허|필증\s*(발급|수령|출력)/],
  ['in', /반입|입항|도착/],
  ['decl', /신고/],
  ['req', /요건|검역|검사|확인서|승인/]
];
function certFits(r, c){ if(!c.decl) return true; const k = x => String(x || '').replace(/\D/g, '').slice(0, 14); const rs = [r.refNo, ...(r.refs || []).map(x => x.no || x.v || x)].map(k).filter(Boolean); return !rs.length || rs.includes(k(c.decl)); }
function recEvents(r){
  const u = r.unipass || {}, st = stageOf(r), ev = {}, put = (k, date, src) => { if(!ev[k] && date) ev[k] = {date:String(date).slice(0, 10), src}; };
  const ms = (r.mails || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
  /* 12/20 P0-01: 필증 전달 = 우리가 보낸 메일에 이 사건의 필증 파일이 실제로 붙은 것(신고번호가 다르면 다른 건). 글만·예정·요청 문구는 전달로 보지 않음 */
  const cert = ms.find(m => typeof certMail === 'function' && certMail(m)), certOk = ms.find(m => { const c = typeof certMail === 'function' && certMail(m); return c && c.byFile && certFits(r, c); });
  if(certOk) put('certSent', certOk.date, '필증 송부 메일(파일)');
  const dm = ms.find(m => !isOwn(m.from) && (m.files || []).some(f => ['Invoice', 'Packing List', 'B/L'].some(t => docTypes(f).includes(t))));
  if(dm) put('docs', dm.date, '서류 첨부 메일');
  if(st.settle) put('settle', st.settle, st.settleBy || '청구 완료');
  if(u.releasedAt) put('release', u.releasedAt, 'UNI-PASS 반출신고');
  if(u.paid) put('paid', u.paidAt || today(), 'UNI-PASS 납부 확인');
  if(isExp(r) && st.customs) put('loaded', u.departAt || st.customs, 'UNI-PASS 선적완료');
  put('accept', st.accept || u.clearedAt || u.acceptedAt || (!isExp(r) && st.customs) || (cert && cert.date), st.acceptBy || (u.clearedAt ? 'UNI-PASS 수입신고수리' : u.acceptedAt ? 'UNI-PASS 수출신고수리' : '필증 송부 메일'));
  if(u.shedIn) put('in', u.shedIn, 'UNI-PASS 반입');
  if(u.reqRqstDone) put('req', today(), 'UNI-PASS 요건신청 처리');
  if(ev.release || ev.paid || ev.loaded || ev.certSent) put('accept', (ev.release || ev.paid || ev.loaded || ev.certSent).date, '후속 단계로 확인');
  if(ev.accept || u.dclrNo) put('decl', (ev.accept && ev.accept.date) || today(), ev.accept ? '수리로 확인' : 'UNI-PASS 신고번호');
  if(ev.decl) put('docs', ev.decl.date, '신고로 확인');
  return ev;
}
function autoChecklist(r){
  const ev = recEvents(r), hit = [];
  const c = db.clients.find(z => z.id === r.clientId) || {}, na = [];
  (r.checklist || []).forEach(x => {
    if(x.done || x.autoOff) return;
    /* 12/09 업체 특성: 전도금 업체는 예상경비·자금 청구 단계, 월별납부 업체는 관세 납부·대납 단계가 해당 없음(업체가 납부) */
    const naWhy = c.settleMode === 'advance' && /예상\s*경비|자금\s*청구|선\s*청구|전도금\s*(청구|요청)/.test(x.text) ? '업체 설정: 전도금(예상경비 청구 없음)'
      : recPayKind(r) === 'monthly' && /관세\s*(납부|대납)|세금\s*(납부|대납)|세액\s*납부|대납/.test(x.text) && !/고지|안내|전달/.test(x.text) ? '월별납부 업체(업체가 그 달 말일 일괄 납부)'
      : isExp(r) && !stageOf(r).settle && /정산|청구/.test(x.text) && !/내역서/.test(x.text) ? '수출 — 건별 정산서 없음(월말 수출내역서로 화주 확인)' : '';   // 12/20 ②
    if(naWhy){ x.done = true; x.na = true; x.doneAt = today(); x.auto = '해당 없음 — ' + naWhy; na.push(x.text); return; }
    const k = (STEP_EVENTS.find(([, re]) => re.test(x.text)) || [])[0];
    if(k && ev[k]){ x.done = true; x.doneAt = ev[k].date; x.auto = ev[k].src; hit.push(x.text); }
  });
  if((r.docs || []).length){                                           // 받은 파일(메일 첨부·Drive)로 서류 체크
    const {list} = docStatus(r);
    r.docs.forEach((x, i) => { const s = list[i]; if(!x.done && !x.autoOff && s && s.file){ x.done = true; x.doneAt = String(s.file.date || today()).slice(0, 10); x.auto = `파일: ${s.file.name}`; hit.push(x.text); } });
  }
  if(na.length){ addHist(r, `해당 없음 처리: ${na.join(', ')}`); r.updatedAt = nowIso(); }
  if(hit.length){ addHist(r, `자동 체크: ${hit.join(', ')}`); r.updatedAt = nowIso(); }
  return hit.length + na.length;
}
/* 메일 기준 정산 판정 + 체크리스트 자동 체크 + 자동 완료. loadMail·refreshCustoms 뒤와 단계 버튼에서 부른다 */
/* 12/09 FTA 원산지증명: 기관발급·자율발급 표시(태그) — 제목·메일 제목·자료 이름에 한쪽 단서만 있을 때 자동, 사람이 붙인 표시는 그대로 */
const CO_ORG_RE = /상공\s*회의소|상의\s*발급|세관\s*발급|기관\s*발급|원산지\s*증명서\s*발급\s*신청|c\/?o\s*발급\s*신청|form\s*[ae](?![a-z])|form\s*(ak|aj|ai|e)\b/i;
const CO_SELF_RE = /자율\s*(발급|증명)|인증\s*수출자|원산지\s*(확인서|신고서|포괄확인서)|self[-\s]?cert|origin\s*declaration|invoice\s*declaration|statement\s*on\s*origin/i;
function ftaIssueTag(r){
  const tg = r.tags = r.tags || [];
  if(tg.includes('기관발급') || tg.includes('자율발급')) return false;
  const txt = [r.title, ...(r.mails || []).map(m => m.subject), ...(r.files || []).map(f => f.name)].join(' ');
  const o = CO_ORG_RE.test(txt), sf = CO_SELF_RE.test(txt);
  if(o === sf) return false;
  tg.push(o ? '기관발급' : '자율발급'); addHist(r, `원산지증명 ${o ? '기관발급' : '자율발급'} 표시(제목·메일 단서)`); r.updatedAt = nowIso();
  return true;
}
/* 12/09 문의(상담) 자동 종결: '회신 완료' 상태(우리 답장이 마지막)로 30일 동안 추가 질의가 없으면 완료 — 되돌리기는 다른 자동 완료와 같음(r.autoDone).
   그 뒤 같은 대화로 새 메일이 오면 메일 연결이 기존처럼 새 기록·확인함으로 올림 */
const INQ_CLOSE_DAYS = 30;
function inqAutoClose(r){
  if(r.status === '완료' || r.autoDoneOff || typeof replyState !== 'function') return false;
  const rs = replyState(r); if(!rs || rs.k !== 'replied') return false;
  const d = String(rs.at).slice(0, 10); if(daysLeft(d) > -INQ_CLOSE_DAYS) return false;
  if((r.deadlines || []).some(x => !x.done)) return false;
  r.status = '완료'; r.date = d;
  const reason = `문의 회신 완료 ${d} 뒤 ${INQ_CLOSE_DAYS}일 동안 추가 질의 없음`;
  r.autoDone = {at:nowIso(), reason, assignee:r.assignee || ""}; addHist(r, '자동 완료: ' + reason);
  if(!String(r.summary || '').trim()) r.summary = `[자동 완료] ${reason}`;
  r.updatedAt = nowIso();
  return true;
}
function evalStages(){
  let n = 0, done = 0, ck = 0;
  if(typeof certPhase === 'function') n += certPhase();                    // 12/21 b P0-2: 필증 재판단을 먼저(자동 완료 판단보다 앞)
  n += expStmtScan();                                                       // 12/20 ②: 월 수출내역서 메일 → 그 달 수출 기록 청구 완료
  db.records.filter(r => r.status === '완료' && r.autoDone && /^문의 회신 완료/.test(r.autoDone.reason || '')).forEach(r => {   // 12/09: 자동 종결 뒤 추가 질의가 오면 다시 진행 중으로
    const d = m => String(m.date || '').replace(' ', 'T'), lo = (r.mails || []).filter(m => isOwn(m.from)).map(d).sort().slice(-1)[0] || '';   // 마지막 우리 답장보다 뒤에 받은 메일(늦게 들어온 메일도)
    const nw = (r.mails || []).filter(m => !isOwn(m.from) && d(m) > lo).sort((x, y) => d(x) < d(y) ? 1 : -1)[0];
    if(nw){ r.status = '진행중'; r.date = ''; delete r.autoDone; addHist(r, `다시 진행: 자동 종결 뒤 추가 질의 메일 (${String(nw.date).slice(0, 10)} ${nw.subject || ''})`); r.updatedAt = nowIso(); n++; }
  });
  db.records.filter(r => isExp(r) || isImp(r)).forEach(r => { if(delivRecheck(r)) n++; });
  db.records.filter(r => r.status === '완료' && (r.mails || []).length).slice().forEach(r => { n += followCheck(r); });   // 12/20 P1: 완료 뒤 정정·취소·반송·추가   // 12/20 P0-01: 필증 전달 근거 재판단
  db.records.filter(r => r.status !== '완료' && r.status !== '보류').forEach(r => {
    const m = (r.mails || []).filter(settleMail).slice(-1)[0];
    if(m && setStage(r, 'settle', m.date, `메일: ${m.subject}`, 'ok', {mail:m.id})) n++;
    if(r.type === '수입·수출 미정' || r.type === '상담'){                     // 12/09: 미정·상담 → 신고번호 끝자리·필증이 오면 수입·수출로
      const hd = declIO(r) || (r.mails || []).map(m => typeof certMail === 'function' && certMail({...m, files:m.files || []})).filter(Boolean).map(x => x.kind).find(k => k === 'E' || k === 'I');
      if(hd) retypeRecord(r, hd === 'E' ? '수출신고' : '수입통관', declIO(r) ? '신고번호 끝자리' : '필증 송부 메일');
    }
    if(r.type === 'FTA 원산지증명') ftaIssueTag(r);
    if(typeof autoAssignStaff === 'function' && autoAssignStaff(r)) n++;   // 12/09 f: 담당자 빈 기록에 회신한 직원
    if(inqAutoClose(r)){ done++; return; }
    if(autoChecklist(r)) ck++;
    if(autoComplete(r)) done++;
  });
  return {n, done, ck};
}
/* 근거 자료가 빠졌을 때: UNI-PASS로 따로 확인된 단계는 그대로, 아니면 남은 근거가 없을 때 '확인 필요'(+Re: 완료 기록도 확인함에) + 자동 완료 되돌림.
   예전 기록(Src 없음)은 근거 글이 '메일'이고 뗀 메일이 필증 송부·정산서 메일이거나 제목이 근거 글에 있으면 같은 처리. */
function stageSrcLost(r, kind, gone, why){
  const st = r.stage || {}, ids = new Set(gone.map(x => x.id)), out = [];
  ['accept', 'customs', 'settle'].forEach(k => {
    if(!st[k]) return;
    const by = String(st[k + 'By'] || ''), src = st[k + 'Src'];
    let hit = false;
    if(src && (src[kind] || []).some(id => ids.has(id))){
      src[kind] = src[kind].filter(id => !ids.has(id)); if(!src[kind].length) delete src[kind];
      const left = (src.mail || []).some(id => (r.mails || []).some(m => m.id === id)) || (src.file || []).some(id => (r.files || []).some(f => f.id === id));
      hit = !left;
      if(!src.mail && !src.file) delete st[k + 'Src'];
    } else if(!src && kind === 'mail' && /^메일/.test(by)){
      hit = gone.some(x => (x.subject && by.includes(String(x.subject).slice(0, 30))) || (k === 'settle' ? SETTLE_RE.test(x.subject || '') : typeof certMail === 'function' && certMail({...x, files:x.files || []})));
    } else if(!src && kind === 'file' && /자동 수집|필증 자료/.test(by)) hit = true;
    if(!hit || /UNI-PASS/.test(by)) return;
    if(st[k + 'Lv'] === 'chk' && st[k + 'Re']) return;
    st[k + 'Lv'] = 'chk'; st[k + 'Re'] = today();
    addHist(r, `${stageName(r, k)} — 근거 ${kind === 'mail' ? '메일이' : '자료가'} 빠져 다시 확인 필요${why ? ` (${why})` : ''}`);
    out.push(stageName(r, k));
  });
  if(out.length && r.autoDone) undoAuto(r);
  if(out.length) r.updatedAt = nowIso();
  return out;
}
function unsetStage(r, k, why){
  if(!r.stage) return;
  delete r.stage[k]; delete r.stage[k + 'By']; delete r.stage[k + 'Lv']; delete r.stage[k + 'Re']; delete r.stage[k + 'Src'];
  addHist(r, `${stageName(r, k)} 표시 취소${why ? ` (사유: ${why})` : ''}`);
  if(r.autoDone) undoAuto(r);
  r.updatedAt = nowIso();
}
function undoAuto(r){
  r.status = '진행중'; r.date = ''; r.autoDoneOff = true;
  addHist(r, '자동 완료 되돌림');
  if(String(r.summary || '').startsWith('[자동 완료]')) r.summary = '';
  delete r.autoDone; r.updatedAt = nowIso();
}

/* ---------- 제안 (자동으로 정하기 어려운 것만) ---------- */
const MAIL_HINTS = [
  {key:'mail-clear', re:/수리|필증|면허|면장 발급|cleared/i, not:/요청|신청|부탁|예정/, when:r => r.status !== '완료' && !stageOf(r).customs && !(isExp(r) && stageOf(r).accept), text:'수리·필증 관련 메일이 왔습니다', act:'customs', label:'통관완료로 표시'},
  {key:'mail-amend', re:/정정|보완|기각|반려/, when:r => !r.special, text:'정정·보완 관련 메일이 왔습니다', act:'special', label:'특이로 표시'},
  {key:'mail-insp', re:/검역.*(합격|완료|결과)|검사.*(완료|결과|합격)|합격/, when:r => (r.checklist || []).some(x => ckOpen(x) && /검역|검사/.test(x.text)), text:'검역·검사 결과 메일이 왔습니다', act:'check', label:'해당 단계 체크'}
];
function suggestions(r){
  if(r.status === '완료') return [];
  const off = new Set(r.sugOff || []), out = [];
  const recent = r.mails || [];
  MAIL_HINTS.forEach(h => {
    const m = recent.slice().reverse().find(x => h.re.test(x.subject || '') && !(h.not && h.not.test(x.subject || '')));
    const key = m ? `${h.key}:${m.id}` : '';
    const exA = h.act === 'customs' && isExp(r);                    // 수출은 수리·필증 메일 = 수리완료(선적은 UNI-PASS·직접)
    if(m && h.when(r) && !off.has(key)) out.push({key, text:`${h.text}: “${m.subject}” (${String(m.date).slice(5, 10)})`, act:exA ? 'accept' : h.act, label:exA ? '수리완료로 표시' : h.label, date:m.date});
  });
  const u = r.unipass || {};
  const k1 = 'up-req:' + (u.reqRqst || '');
  if(u.reqRqstDone && (r.checklist || []).some(x => ckOpen(x) && /검역|검사|요건/.test(x.text)) && !off.has(k1)) out.push({key:k1, text:`UNI-PASS 요건신청 처리: ${u.reqRqst}`, act:'check', label:'해당 단계 체크'});
  const k2 = 'up-zero:' + (u.condTxt || '');
  if(r.cond && r.cond.zero && !off.has(k2)) out.push({key:k2, text:`UNI-PASS 잔량 0 — ${u.condTxt}`, act:'complete', label:'완료 처리'});
  const k3 = 'up-ldp:' + (u.ldp || '');
  if(u.ldp === '검사대상' && !r.special && !off.has(k3)) out.push({key:k3, text:'수출 적재지 검사대상으로 지정됐습니다', act:'special', label:'특이로 표시'});
  return out;
}
function fmtDttm(s){ s = String(s || ''); return s.length >= 12 ? `${s.slice(4, 6)}/${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}` : s; }
function fmtYmd(s){ s = String(s || '').replace(/[^0-9]/g, ''); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ''; }
function suggestHTML(r){
  const ss = suggestions(r);
  if(!ss.length) return '';
  return `<div class="suggest">${ss.map(s => `<div><span class="sg-label">제안</span> ${esc(s.text)} <button class="mini strong" data-sug="${esc(r.id)}|${esc(s.key)}">${esc(s.label)}</button><button class="mini" data-sug-off="${esc(r.id)}|${esc(s.key)}">무시</button></div>`).join('')}</div>`;
}
function applySuggestion(r, key){
  const s = suggestions(r).find(x => x.key === key);
  if(!s) return;
  r.sugOff = [...new Set([...(r.sugOff || []), key])].slice(-50);
  if(s.act === 'special'){ r.special = true; openRecord(r); return; }
  if(s.act === 'complete'){ openRecord(r, {complete:true}); return; }
  if(s.act === 'customs'){ setStage(r, 'customs', s.date, '메일 확인(직접)'); autoComplete(r); }
  if(s.act === 'accept' && setStage(r, 'accept', s.date, '메일 확인(직접)')) setLoadDue(r, r.stage.accept);
  if(s.act === 'check'){ const i = (r.checklist || []).findIndex(x => ckOpen(x) && /검역|검사|요건/.test(x.text)); if(i >= 0){ r.checklist[i].done = true; r.checklist[i].doneAt = today(); } }
  r.updatedAt = nowIso(); commit(); toast('반영했습니다.');
}

/* ---------- UNI-PASS로 통관 단계 확인 (진행 중 수입·수출 건, 12시간마다, 한 번에 15건) ---------- */
async function uni(api, params){ return collectApi({uni:api, ...params}); }
const pick = (j, k) => { if(!j) return ''; if(j.info && j.info[k]) return j.info[k]; const it = (j.items || []).find(x => x[k]); return it ? it[k] : ''; };
/* 11/22 b: 화물 진행 조회 — B/L(Master·House) → 없거나 결과가 없으면 필증의 화물관리번호로. 결과와 조회 방법을 돌려줌 */
async function uniCargo(r){
  let j = null, how = '';
  if(r.bl){
    for(const blType of ['M', 'H']){
      try{ j = await collectApi({bl:r.bl, blType, year:(r.startDate || today()).slice(0, 4)}); if(j && (j.main || []).length){ how = 'bl'; break; } }
      catch(e){ j = {err:e.message}; if(/인증키|연결하지/.test(e.message)) return {j, how}; }
    }
  }
  const cg = String(r.cargoNo || '').replace(/[^0-9A-Za-z]/g, '');
  if(!how && cg){
    try{ const k = await collectApi({cargMtNo:cg}); if(k && (k.main || []).length){ j = k; how = 'cargo'; } else if(!j) j = k; }
    catch(e){ if(!j || !r.bl) j = {err:e.message}; }
  }
  return {j, how};
}
async function checkImport(r, u){
  if(r.bl || r.cargoNo){
    const {j, how} = await uniCargo(r);
    if(j && !j.err && (j.main || []).length){
      const m = j.main[0], det = (j.details || []).slice().sort((a, b) => String(a.prcsDttm || '').localeCompare(String(b.prcsDttm || '')));
      const last = det[det.length - 1] || {};
      const all = det.map(x => x.cargTrcnRelaBsopTpcd || '').join(' ') + ' ' + (m.csclPrgsStts || '') + ' ' + (m.prgsStts || '');
      const dcl = det.slice().reverse().find(x => x.dclrNo && /수입신고/.test(x.cargTrcnRelaBsopTpcd || ''));
      Object.assign(u, {stts:m.prgsStts || '', cscl:m.csclPrgsStts || '', last:last.cargTrcnRelaBsopTpcd || '', lastAt:last.prcsDttm || m.prcsDttm || '',
        cleared:/수입신고수리|수리/.test(all), released:/반출신고/.test(all), dclrNo:dcl ? dcl.dclrNo : (u.dclrNo || ''), by:how});
      const rel = det.find(x => /반출신고/.test(x.cargTrcnRelaBsopTpcd || ''));
      if(rel) u.releasedAt = fmtYmd(rel.prcsDttm);
      const clr = det.find(x => /수입신고수리/.test(x.cargTrcnRelaBsopTpcd || ''));
      if(clr) u.clearedAt = fmtYmd(clr.prcsDttm);
      const inn = det.slice().reverse().find(x => x.shedSgn && /반입/.test(x.cargTrcnRelaBsopTpcd || ''));
      if(inn){ u.shedSgn = inn.shedSgn; u.shedNm = inn.shedNm || ''; u.shedIn = fmtYmd(inn.rlbrDttm || inn.prcsDttm); }
      const eta = fmtYmd(m.etprDt || '');                                  // 12/09: 입항(예정)일 = UNI-PASS 화물진행정보의 입항일자
      if(eta){ u.arrived = det.some(x => /입항|하선|반입/.test(x.cargTrcnRelaBsopTpcd || '')); setEta(r, eta, 'UNI-PASS'); }
      if(!r.cargoNo && m.cargMtNo){ r.cargoNo = m.cargMtNo; }                        // 관세청 값
      const b = String(m.hblNo || m.mblNo || '').trim();
      if(how === 'cargo' && !r.bl && b){ r.bl = b; addHist(r, `B/L ${b} 채움 (UNI-PASS 화물관리번호 조회)`); }
    } else if(j && j.err) u.err = j.err;
  }
  if(!r.refNo && u.dclrNo) r.refNo = u.dclrNo;                         // 신고번호는 관세청 값이므로 바로 넣음
  else if(u.dclrNo && !hasRef(r, u.dclrNo)) addRef(r, u.dclrNo, 'decl', 'UNI-PASS — 같은 B/L의 다른 신고번호(분할·정정)');
  const decl = kDecl(r.refNo || u.dclrNo);
  if(decl && (u.cleared || !r.bl) && !u.paid){
    try{ const j = await uni('API049', {impDclrNo:decl}); if(pick(j, 'fpayYn') === 'Y'){ u.paid = true; u.paidAt = fmtYmd(pick(j, 'fpayDt')); } else if(pick(j, 'fpayYn')) u.paid = false; }
    catch(e){ u.err049 = e.message; }
  }
  if(u.shedSgn && u.shedIn && !u.released){                           // 장치기간 만료일을 기한에 자동 등록(반출되면 처리 표시)
    if(!u.shedPeriod || u.shedPeriodSgn !== u.shedSgn){
      try{ const j = await uni('API047', {snarSgn:u.shedSgn}); u.shedPeriod = pick(j, 'dvcePridval'); u.shedPeriodSgn = u.shedSgn; } catch(e){ u.err047 = e.message; }
    }
    const pm = /(\d+)\s*([DMY])/i.exec(u.shedPeriod || '');
    if(pm){
      const due = addPeriod(u.shedIn, Number(pm[1]), pm[2].toLowerCase());
      u.shedTxt = `장치기간 ${u.shedPeriod} · ${due.slice(5)}까지`;
      r.deadlines = r.deadlines || [];
      if(!r.deadlines.some(x => x.kind === '장치기간 만료')) r.deadlines.push({id:uid(), kind:'장치기간 만료', base:u.shedIn, due, done:false, auto:true});
    }
  }
  if(u.released) (r.deadlines || []).filter(x => x.kind === '장치기간 만료').forEach(x => x.done = true);
  r.deadlines = r.deadlines || [];
  if(u.shedIn && !u.cleared && !u.dclrNo && !r.deadlines.some(x => x.kind === '수입신고 기한(반입 후)'))   // 반입 후 30일 (지정 보세구역 물품, 넘기면 가산세)
    r.deadlines.push({id:uid(), kind:'수입신고 기한(반입 후)', base:u.shedIn, due:addPeriod(u.shedIn, 30, 'd'), done:false, auto:true});
  if(u.cleared || u.dclrNo) r.deadlines.filter(x => x.kind === '수입신고 기한(반입 후)' && x.auto).forEach(x => x.done = true);
  if(decl && /담보/.test([r.title, r.summary, (r.tags || []).join(' '), (r.causes || []).join(' ')].join(' '))){
    try{ const j = await uni('API050', {impDclrNo:decl}); const nm = pick(j, 'mgPrcsStcdNm'); if(nm) u.bond = nm + (pick(j, 'mgAprvDt') ? ' ' + fmtYmd(pick(j, 'mgAprvDt')).slice(5) : ''); }
    catch(e){ u.err050 = e.message; }
  }
  if(u.clearedAt && u.paid === false && dutyNeedsPay(r) && !r.deadlines.some(x => x.kind === '관세 납부기한'))                 // 수리 후 미납이면 납부기한(수리일 + 15일), 납부 확인되면 처리 표시
    r.deadlines.push({id:uid(), kind:'관세 납부기한', base:u.clearedAt, due:dutyDue(r, u.clearedAt), done:false, auto:true, ...(dutyNote(r) ? {note:dutyNote(r)} : {})});
  if(u.paid) r.deadlines.filter(x => x.kind === '관세 납부기한' && x.auto).forEach(x => x.done = true);
  /* 11/22 b: 수입 통관 단계 = UNI-PASS 수입신고수리(수리일). 관세 납부는 단계와 따로 '관세 납부기한'으로 관리하고, 납부 확인 전이면 종결만 대기(doneBlockers) */
  if(u.cleared){
    const dt = u.clearedAt || u.releasedAt || u.paidAt || '';
    const pay = u.paid ? ', 납부 확인' : !dutyNeedsPay(r) ? ', 납부할 세액 없음(부가세 납부유예·관세 0)' : u.paid === false ? ', 관세 납부 확인 전(납부기한으로 관리)' : '';
    setStage(r, 'customs', dt, `UNI-PASS: 수입신고수리${u.by === 'cargo' ? '(화물관리번호 조회)' : ''}${pay}${u.released ? ', 반출신고' : ''}${dt ? '' : ' (날짜 미확인)'}`, 'ok', dt ? null : {est:true});
  }
}
async function checkExport(r, u){
  const decl = kDecl(r.refNo);
  if(!decl && !r.bl) return;
  let j;
  try{ j = await uni('API002', decl ? {expDclrNo:decl} : {blNo:r.bl}); }
  catch(e){ u.err = e.message; return; }
  const yn = pick(j, 'shpmCmplYn') || pick(j, 'shpmcmplYn'), acpt = pick(j, 'acptDt'), due = pick(j, 'loadDtyTmIm'), tk = pick(j, 'tkofDt');
  Object.assign(u, {accepted:!!acpt, acceptedAt:fmtYmd(acpt), loaded:yn === 'Y', loadDue:fmtYmd(due), departAt:fmtYmd(tk), last:yn === 'Y' ? '선적완료' : (acpt ? '수출신고수리' : '')});
  if(u.accepted) setStage(r, 'accept', u.acceptedAt || '', `UNI-PASS: 수출신고수리${u.acceptedAt ? '' : ' (날짜 미확인)'}`, 'ok', u.acceptedAt ? null : {est:true});   // 수리 시점에 '수리완료' 단계 (11/16: 날짜 없으면 임시 표시)
  if(u.accepted || u.loadDue) setLoadDue(r, u.acceptedAt, u.loadDue);  // 적재기한: UNI-PASS 적재의무기한, 없으면 수리일 + 30일
  if(u.loaded) (r.deadlines || []).filter(x => x.kind === '수출물품 적재기한').forEach(x => x.done = true);
  if(decl && u.accepted && !u.ldpDone){
    try{ const j = await uni('API053', {expDclrNo:decl}); const t = pick(j, 'expInscTrgtYn'), c = pick(j, 'expInscCmplYn');
      if(t) u.ldp = t === 'Y' ? (c === 'Y' ? '검사완료' : '검사대상') : '대상 아님'; u.ldpDone = t !== 'Y' || c === 'Y'; }
    catch(e){ u.err053 = e.message; }
  }
  if(u.loaded) setStage(r, 'customs', u.departAt || '', `UNI-PASS: 선적완료${u.departAt ? '' : ' (출항일 미확인)'}`, 'ok', u.departAt ? null : {est:true});   // 11/16: 조회한 날을 선적일로 넣지 않음
}
async function checkExtra(r, u){
  if(r.reqRqstNo){
    try{ const j = await uni('API025', {reqRqstNo:kDecl(r.reqRqstNo)}); const nm = pick(j, 'reqRqstPrcsSttsNm');
      if(nm){ u.reqRqst = nm + (pick(j, 'reqIttRsltInfmNo') ? ' (통보 ' + pick(j, 'reqIttRsltInfmNo') + ')' : ''); u.reqRqstDone = /완료|통보|발급|합격|승인|수리/.test(nm); } }
    catch(e){ u.err025 = e.message; }
  }
  const cd = r.cond || {}, decl = kDecl(r.refNo);
  if(cd.kind === 'reimp' && decl && cd.ln){                            // 재수입조건부 수출: 잔량
    try{ const j = await uni('API034', {expDclrNo:decl, expDclrLnNo:cd.ln, expDclrStszSrno:cd.stsz || '01'});
      const rs = pick(j, 'rsqty');
      if(rs !== ''){ u.condTxt = `재수입 잔량 ${Number(rs).toLocaleString('ko-KR')} ${pick(j, 'rsqtyUt')}`.trim() + (pick(j, 'ttwg') ? ` / ${Number(pick(j, 'ttwg')).toLocaleString('ko-KR')}` : ''); cd.zero = Number(rs) === 0; } }
    catch(e){ u.err034 = e.message; }
  }
  if(cd.kind === 'reexp' && decl){                                     // 재수출면세 수입: 잔량과 이행기한
    try{ const j = await uni('API042', {impDclrNo:decl});
      const rows = (j.items || []).filter(x => x.qtyRsqty !== undefined || x.wghtRsqty !== undefined).filter(x => !cd.ln || String(x.lnNo || '').replace(/^0+/, '') === String(cd.ln).replace(/^0+/, ''));
      if(rows.length){ const q = rows.reduce((a, x) => a + Number(x.qtyRsqty || 0), 0), w = rows.reduce((a, x) => a + Number(x.wghtRsqty || 0), 0);
        u.condTxt = `재수출 잔량 ${q.toLocaleString('ko-KR')}${w ? ` (중량 ${w.toLocaleString('ko-KR')})` : ''}`; cd.zero = q === 0 && w === 0; } }
    catch(e){ u.err042 = e.message; }
    if(cd.ln){
      try{ const j = await uni('API045', {impDclrNo:decl, lnNo:cd.ln}); const xs = (j.items || []).map(x => x.xtnsDt).concat(pick(j, 'xtnsDt')).filter(Boolean).sort();
        if(xs.length){ const due = fmtYmd(xs[xs.length - 1]); r.deadlines = r.deadlines || []; const d = r.deadlines.find(x => x.kind === '재수출 이행기한');
          if(d){ if(d.auto) d.due = due; } else r.deadlines.push({id:uid(), kind:'재수출 이행기한', base:null, due, done:false, auto:true}); } }
      catch(e){ u.err045 = e.message; }
    }
    if(cd.zero) (r.deadlines || []).filter(x => x.kind === '재수출 이행기한').forEach(x => x.done = true);
  }
  const md = r.mdfy || {};
  if(md.dcshSbmtNo && md.dgcnt && md.date){
    try{ const j = await uni('API052', {dcshSbmtNo:md.dcshSbmtNo, imexTpcd:recIO(r) === 'E' ? 'E' : 'I', mdfyRqstDgcnt:md.dgcnt, mdfyRqstDt:md.date.replace(/-/g, '')}); u.mdfy = pick(j, 'mdfyRqstPrcsStcdNm') || u.mdfy || ''; }
    catch(e){ u.err052 = e.message; }
  }
  if(r.reqApreNo){
    try{ const j = await uni('API003', {imexTpcd:recIO(r) === 'E' ? 'E' : 'I', reqApreNo:kDecl(r.reqApreNo)}); const iss = pick(j, 'issDt'); u.req = iss ? `승인 ${fmtYmd(iss)}` : (u.req || ''); }
    catch(e){ u.err003 = e.message; }
  }
}
let customsBusy = false;
async function refreshCustoms(force){                                     // 11/15: 중복 실행 방지
  if(customsBusy) return;
  customsBusy = true;
  try{ return await refreshCustoms0(force); } finally { customsBusy = false; }
}
async function refreshCustoms0(force){
  const cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token) return;
  const cutoff = new Date(Date.now() - 12 * 3600e3).toISOString();
  const ldOpen = r => isExp(r) && (r.deadlines || []).some(d => d.kind === '수출물품 적재기한' && !d.done) && (r.date || '') >= addPeriod(today(), -60, 'd');   // 12/20 ②: 수출은 필증 회신으로 완료한 뒤에도 적재(선적)까지 확인
  const alertRec = new Set(openAlerts().filter(a => a.kind === 'ledger').map(a => a.tid));
  const pri = r => (!r.unipass ? 0 : 3) - (alertRec.has(r.id) ? 2 : 0) - (((r.doneBlock || {}).ks || []).includes('duty') ? 2 : 0) - (['accept', 'customs'].some(k => (r.stage || {})[k + 'Lv'] === 'chk') ? 1 : 0);   // 12/28 ③④: 근거 확인·납부 확인 대기 먼저
  const list = db.records.filter(r => (r.status !== '완료' || ldOpen(r)) && r.status !== '보류' && recIO(r) && (r.bl || r.cargoNo || r.refNo || r.mdfy || r.reqApreNo || r.reqRqstNo)
    && (force || !r.unipass || (r.unipass.at || '') < cutoff))
    .sort((a, b) => pri(a) - pri(b) || (((a.unipass || {}).at || '') < ((b.unipass || {}).at || '') ? -1 : 1)).slice(0, 15);   // 한 번도 확인 안 한 기록(새로 접수한 건)부터 15건씩
  for(const r of list){
    const u = {...(r.unipass || {}), at:nowIso()};
    delete u.err;
    const before = JSON.stringify(r.stage || {}) + [(r.unipass || {}).last, (r.unipass || {}).mdfy, (r.unipass || {}).reqRqst, (r.unipass || {}).condTxt, (r.unipass || {}).ldp].join('|');
    if(recIO(r) === 'E') await checkExport(r, u); else await checkImport(r, u);   // 11/16: 신고번호 끝자리가 유형보다 우선
    await checkExtra(r, u);
    r.unipass = u;
    ledgerCheck(r, u);
    if(before !== JSON.stringify(r.stage || {}) + [u.last, u.mdfy, u.reqRqst, u.condTxt, u.ldp].join('|')) r.updatedAt = nowIso();
  }
  if(list.length && typeof markRun === 'function'){                         // 수집 상태 (11/13 c): 이번에 확인한 건이 모두 오류면 실패
    const errs = list.map(r => (r.unipass || {}).err).filter(Boolean);
    if(errs.length === list.length) markRun('uni', false, errs[0]); else markRun('uni', true);
  }
  const ev = evalStages();
  if(list.length || ev.n || ev.done || ev.ck){ commit(); if(ev.done) toast(`통관·정산이 확인된 ${ev.done}건을 자동으로 완료했습니다.`); }
}
const refreshUnipass = refreshCustoms;

/* ---------- 누락 방지: 오래된 미연결 대화, 새 의뢰 후보 ---------- */
const OVERDUE_H = 24;
/* 새 의뢰 후보: 대화의 첫 메일이 외부(또는 대표 전달)이고 회신(RE:)이 아니며, 제목이나 본문 첫머리에 의뢰 표현이 있을 때.
   본문은 '부탁드립니다' 같은 인사말에 걸리지 않도록 업무 단어와 붙은 경우만 본다. */
const REQ_SUBJ = /요청|의뢰|부탁|신청|문의|request|inquiry/i;
const REQ_BODY = /(신고|통관|면장|면허|수입|수출|검역|요건|진행|발급|확인)[^.\n]{0,15}(요청|부탁|의뢰|바랍니다)/;
const IS_REPLY = /^\s*(\[[^\]]*\]\s*)*(re|답장|회신)\s*(\[\d+\])?\s*[:：]/i;
/* 11/17: 수집기 지연은 '메일을 불러온 시각' 기준 — 창을 오래 열어 둬서 값이 낡은 것을 수집기 멈춤으로 보지 않음 */
function collectorLagH(){ if(!mailCollectorAt) return null; const t = new Date(String(mailCollectorAt).slice(0, 16) + ':00+09:00').getTime(); if(isNaN(t)) return null; return ((mailLoadedAt || Date.now()) - t) / 3600e3; }
function hoursSince(kst){ const t = new Date(String(kst).slice(0, 16) + ':00+09:00').getTime(); return isNaN(t) ? 0 : (Date.now() - t) / 3600e3; }
function isOwn(addr){ return /@bsgc\.co\.kr\b/i.test(String(addr || '')); }
/* 누락 경고 기준일: 이 날짜 이전에 끝난 대화는 '이전 메일'로 따로 두고 경고에 넣지 않는다(처음 연결할 때 쌓인 과거 메일 제외) */
function mailWatchFrom(){
  db.settings.mailWatchFrom = db.settings.mailWatchFrom || addPeriod(today(), -1, 'd');
  return db.settings.mailWatchFrom;
}
/* 업무 시작 서류 (11/9): 포워더·업체가 보낸 Arrival Notice(A/N)·선적 서류·입항(도착) 안내·통관 서류 전달은 의뢰가 시작된 것으로 본다.
   회신(RE:)이어도 외부에서 온 메일이면 인정. ETA는 제목에서만 본다(본문 서명·일정표에 흔함). */
const DOC_RE = /arrival\s*notice|(?<![a-z])a\s*\/\s*n(?![a-z])|도착\s*(통지|안내|예정)|입항\s*(안내|예정|일|통보|정보)|선적\s*서류|shipping\s*(doc|document|advice)|custom(s)?\s*clearance|통관\s*(서류|자료)|(서류|documents?)\s*(전달|송부)|pre[-\s]?alert|cargo\s*arriv|b\s*\/\s*l\s*(copy|사본|draft)/i;
const DOC_SUBJ_ONLY = /(?<![a-z])eta(?![a-z])/i;
const ARRIVAL_RE = /arrival|(?<![a-z])a\s*\/\s*n(?![a-z])|도착|입항|(?<![a-z])eta(?![a-z])|cargo\s*arriv/i;
/* 직원이 보낸 청구서·정산서 (11/9): 업무가 이미 진행됐다는 근거. B/L이 있을 때만 접수 근거로 쓴다(주별 정산 내역서 등 제외) */
const BILL_RE = /청구서|정산서|정산\s*내역/;
/* 포워더 운송 안내 (11/13 f): 제목에 운송 단어(항공·해상·LCL·FOB·입항·부킹…)가 있고 B/L(운송장)이 있으면 서류·도착 안내와 같이 본다 */
const SHIP_SUBJ = /(?<![a-z])(lcl|fcl|cfs|air|sea|ocean|exw|fob|cif|cfr|fca|dap|ddp)(?![a-z])|항공|해상|특송|컨테이너|\d{2}\s*(ft|피트|'|dc|dry)|입항|출항|(?<![a-z])et[ad](?![a-z])|부킹|booking|선적|화물/i;
function docMail(m){
  if(isOwn(m.from) && !m.fwdFrom) return false;
  return DOC_RE.test(m.subject || '') || DOC_SUBJ_ONLY.test(m.subject || '') || DOC_RE.test(String(m.snippet || '').slice(0, 200))
    || (SHIP_SUBJ.test(m.subject || '') && mailBLs(m).length > 0);
}
function billMail(m){ return isOwn(m.from) && !m.fwdFrom && BILL_RE.test(m.subject || ''); }
/* 참고 메일 (11/13 f): 업무 기록과 이을 일이 없는 메일은 '미연결' 경고에서 뺀다(메일 화면 아래 '참고 메일'에 따로 보임).
   noise 반송·자동 회신·메일함 안내 / tax 세금계산서·거래명세서(포워더·국세청) / news 광고·교육 안내 /
   report 직원이 보낸 정기 보고(월·주 내역서, 통관 현황, 입고 정보, ETA 목록 — B/L 한 건짜리는 제외) / quote 견적(견적 화면에서 관리).
   필증 파일을 보낸 대화는 어느 경우에도 참고로 보지 않는다. */
const REF_LABEL = {noise:'반송·자동 회신', tax:'세금계산서·명세서', news:'광고·교육·운임 안내', report:'보고·안내(내역서·현황)', quote:'견적'};
const NOISE_FROM = /^(root|postmaster|mailer-daemon|mail-daemon|administrator|no-?reply|donotreply|do-not-reply|system|notification)@/i;
const NOISE_SUBJ = /email\s*return|returned\s*mail|undeliver|delivery\s*(status|failure|has\s*failed)|메일함\s*(저장\s*)?(공간|용량)|용량\s*부족|^\s*(\[[^\]]*\]\s*)?(자동\s*회신|자동\s*응답|automatic\s*reply|auto[-\s]?reply|out\s*of\s*office|부재\s*중)/i;
const TAX_RE = /세금\s*계산서|전자\s*세금|거래\s*명세서|tax\s*invoice/i, TAX_FROM = /hometax|ktnet|logisbill|bill36524|esero|taxbill|smartbill|ebill/i;
const NEWS_RE = /\(광고\)|\[광고\]|뉴스\s*레터|newsletter|웨비나|webinar|세미나|교육\s*(안내|과정|홍보|신청|모집)|무료\s*교육|unsubscribe|수신\s*거부|설문\s*조사/i;
const REPORT_RE = /내역서|통관\s*현황|거래\s*내역|월말\s*청구|고지서|(월|주)별|주간\s*(현황|보고)|수입\s*화물\s*(eta|<|예정분)|예정분|입고\s*정보|운임\s*(표|업데이트|안내)|rate\s*update|본사\s*진행\s*(x|안\s*함|없음)|목록\s*통관/i;
const REPORT_WEAK = /정산\s*내역|청구\s*내역/;                                   // B/L 한 건짜리 '정산내역'은 그 건의 정산 근거라 참고로 보지 않음
const QUOTE_RE = /견적/;
/* 업무 요청이 확실한 제목 — 회신(RE:)이어도 의뢰로 본다 */
const STRONG_REQ = /(통관|신고|면장|면허|필증)\s*(발급|발행|진행)?\s*(요청|의뢰)|(수출|수입|반송)\s*신고\s*(요청|의뢰)/;
function threadRefKind(t, bls){
  const first = t.ms[0], subj = first.subject || '', all = t.ms.map(m => m.subject || '').join(' ');
  if(t.ms.some(m => { const cm = certMail(m); return cm && cm.byFile; })) return '';
  if(t.ms.every(m => NOISE_FROM.test(String(m.from || '')) || NOISE_SUBJ.test(m.subject || ''))) return 'noise';
  const ext = !isOwn(first.from) || !!first.fwdFrom;
  if(ext && (TAX_FROM.test(String(first.from || '')) || TAX_RE.test(subj))) return 'tax';
  if((NEWS_RE.test(subj) || (ext && /운임\s*(표|업데이트|안내|인상)|rate\s*(update|notice)|tariff\s*update|gri\s*notice/i.test(subj))) && !bls.length) return 'news';
  const own = t.ms.filter(m => isOwn(m.from) && !m.fwdFrom);
  if(own.some(m => MONTHLY_NOTICE.test(`${m.subject || ''} ${(m.attachments || []).join(' ')}`)) && !STRONG_REQ.test(all)) return 'report';   // 11/16 e 월별납부고지서 송부는 업무 접수 아님
  if(own.some(m => REPORT_RE.test(m.subject || '')) && !STRONG_REQ.test(all)) return 'report';
  if(own.some(m => REPORT_WEAK.test(m.subject || '')) && bls.length !== 1 && !STRONG_REQ.test(all)) return 'report';
  if(QUOTE_RE.test(all) && !bls.length && !STRONG_REQ.test(all)) return 'quote';
  return '';
}
function threadFlags(t){
  const first = t.ms[0];
  const ext = !isOwn(first.from) || !!first.fwdFrom;
  const bls = threadBLs(t), ref = threadRefKind(t, bls);
  const docs = !ref && t.ms.some(docMail);
  const asked = !ref && ext && ((!IS_REPLY.test(first.subject || '') && (REQ_SUBJ.test(first.subject || '') || REQ_BODY.test((first.snippet || '').slice(0, 200)))) || STRONG_REQ.test(cleanSubj(first.subject)));
  /* 직원 진행 메일 (11/13 f): 직원이 B/L 한 건을 제목에 적어 보낸 메일(도착 안내·D/O 요청·확인 안내 등) = 이미 진행 중인 업무 */
  const work = !ref && bls.length === 1 && t.ms.some(m => isOwn(m.from) && !m.fwdFrom && mailBLs(m).includes(bls[0]));
  const ci = threadClientInfo(t);
  return {ageH:hoursSince(first.date), request:docs || asked, asked, docs, work, bill:!ref && t.ms.some(billMail), ref, client:ci.c, how:ci.how, howWhy:ci.why, old:String(t.last.date).slice(0, 10) < mailWatchFrom()};
}
function mailAlerts(){
  const fl = (mailCache ? mailThreadsList() : []).map(threadFlags), cur = fl.filter(f => !f.old && !f.ref);
  return {total:cur.length, old:fl.filter(f => f.old).length, ref:fl.filter(f => !f.old && f.ref).length, overdue:cur.filter(f => f.ageH >= OVERDUE_H).length, requests:cur.filter(f => f.request).length, nocl:cur.filter(f => !f.client).length};
}

/* ---------- 홈 요약 (저장된 데이터만으로 계산, 추가 호출 없음) ---------- */
let lastCollectRun = '';
function weekStart(){ const d = new Date(today() + 'T00:00:00'), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.toISOString().slice(0, 10); }
function homeWidgetsHTML(){
  const act = db.records.filter(r => r.status !== '완료' && r.status !== '보류');
  const waitP = act.filter(r => isExp(r) && stageOf(r).accept && !stageOf(r).customs).length;
  const waitC = act.filter(r => !stageOf(r).customs).length - waitP, waitS = act.filter(r => stageOf(r).customs && !stageOf(r).settle && settleMode(r) !== 'monthly').length;
  const ws = weekStart(), doneW = perfDedupe(db.records.filter(r => r.status === '완료' && (r.date || '') >= ws)).length;
  const auto7 = db.records.filter(r => r.autoDone && r.status === '완료' && daysLeft((r.autoDone.at || '').slice(0, 10)) >= -7).length;
  const ma = mailAlerts(), dls = openDeadlines(), soon = dls.filter(x => { const n = daysLeft(x.d.due); return n >= 0 && n <= 7; }).length, over = dls.filter(x => daysLeft(x.d.due) < 0).length;
  const tile = (go, n, label, sub, warn) => `<button class="tile${warn ? ' warn' : ''}" ${go}><span class="t-n">${n}</span><span class="t-l">${label}</span><span class="t-s">${sub}</span></button>`;
  const tiles = [
    tile('data-go="active"', act.length, '진행 중', `통관 대기 ${waitC}${waitP ? ` · 선적 대기 ${waitP}` : ''} · 청구 대기 ${waitS}`),
    tile('data-go="report"', doneW, '이번 주 완료', `자동 완료(7일) ${auto7}`),
    tile('data-go="mail"', ma.total, '미연결 메일 대화', `24시간 경과 ${ma.overdue} · 새 의뢰 ${ma.requests}`, ma.overdue > 0),
    tile('data-go="active"', soon + over, '7일 내 기한', over ? `지난 기한 ${over}` : '지난 기한 없음', over > 0),
    tile('data-go="alerts"', openAlerts().length, '확인 알림', '법령·요건·관세율·화학물질·식품', openAlerts().length > 0),
    (() => { const w = waitSummary(); return tile('data-wait-list', mailCache ? w.n : '–', '회신 대기', mailCache ? `3일 이상 ${w.d3} · 7일 이상 ${w.d7}` : '메일을 불러오면 표시', w.d7 > 0); })()
  ].join('');
  // 시스템 상태: 이미 받아 둔 값으로만 표시
  const lastMail = (mailCache || []).map(m => m.collectedAt || '').sort().slice(-1)[0] || '';
  const mailAge = lastMail ? hoursSince(lastMail) : null;
  const uniAt = db.records.map(r => (r.unipass || {}).at || '').sort().slice(-1)[0] || '';
  const uniErr = db.records.map(r => r.unipass || {}).filter(u => u.at === uniAt).map(u => u.err).find(Boolean);
  const t16 = s => s ? String(s).replace('T', ' ').slice(5, 16) : '';
  const st = [
    mailCollectorAt   // 수집기가 15분마다 보고한 실행 시각 기준. 새 메일이 없는 주말·야간에는 경고하지 않음
      ? `메일 수집기 ${t16(mailCollectorAt)} 실행${collectorLagH() > 1 ? ' <b class="bad">(1시간 넘게 실행 안 됨 — 사무실 PC 수집기 확인)</b>' : ''}${mailLoadedAt ? ` <span class="hint">(확인 ${new Date(mailLoadedAt).toLocaleTimeString('ko-KR', {hour:'2-digit', minute:'2-digit', hour12:false})})</span>` : ''} · 최근 메일 ${lastMail ? t16(lastMail) : '없음'}`
      : `최근 메일 수집 ${lastMail ? t16(lastMail) : '기록 없음'}${mailAge !== null && mailAge > 48 ? ' <b class="bad">(48시간 넘게 새 메일 없음 — 사무실 PC 수집기 확인)</b>' : ''}`,
    `UNI-PASS 확인 ${uniAt ? t16(new Date(uniAt).toLocaleString('sv-SE', {timeZone:'Asia/Seoul'})) : '아직 없음'}${uniErr ? ` <b class="bad">(${esc(uniErr)})</b>` : ''}`,
    `Drive 자료 수집 ${lastCollectRun ? t16(new Date(lastCollectRun).toLocaleString('sv-SE', {timeZone:'Asia/Seoul'})) : '기록 없음'}`
  ];
  const people = accounts.length > 1 ? accounts.map(a => [a.name, act.filter(r => r.assignee === a.id).length]).filter(x => x[1]) : [];
  return `<div class="tiles">${tiles}</div>
    <p class="sys-state">${st.join(' · ')}${people.length ? ` · 담당별 진행 ${people.map(([n, c]) => `${esc(n)} ${c}`).join(', ')}` : ''}</p>`;
}

/* ---------- 무변동 알림 (C4) ---------- */
const STALE_DAYS = 3;
const bizMemo = new Map();                                               // 12/20 P2 성능: 같은 날짜는 한 번만 셈(오늘이 바뀌면 키가 달라짐)
function bizDaysSince(iso){
  if(!iso) return 99;
  const mk = today() + '|' + String(iso).slice(0, 10); if(bizMemo.has(mk)) return bizMemo.get(mk);
  if(bizMemo.size > 5000) bizMemo.clear();
  const v = bizDaysSince0(iso); bizMemo.set(mk, v); return v;
}
function bizDaysSince0(iso){
  let d = new Date(String(iso).slice(0, 10) + 'T00:00:00'), n = 0;
  const end = new Date(today() + 'T00:00:00');
  while(d < end){ d.setDate(d.getDate() + 1); const w = d.getDay(); if(w !== 0 && w !== 6) n++; }
  return n;
}
function lastActivity(r){
  const ds = [r.updatedAt, r.startDate, ...(r.mails || []).map(m => m.date), ...(r.checklist || []).map(x => x.doneAt), ...(r.files || []).map(f => f.date)].filter(Boolean).map(String);
  return ds.sort().slice(-1)[0] || '';
}
function staleRecords(){
  return db.records.filter(r => r.status !== '완료' && r.status !== '보류' && !(typeof waitHold === 'function' && waitHold(r)) && !(typeof replyState === 'function' && (replyState(r) || {}).k === 'replied')).map(r => ({r, n:bizDaysSince(lastActivity(r))})).filter(x => x.n >= STALE_DAYS).sort((a, b) => b.n - a.n);
}

/* 11/22 ③: 종결 대기 — 결과 전달을 다른 경로로 했을 때 근거 남기기 / 업체가 결과 전달을 따로 받는 경우 */
document.addEventListener('click', e => {
  const b = db && e.target.closest('[data-deliv-set],[data-deliv-skip]'); if(!b || e.target.closest('dialog')) return;
  e.preventDefault();
  if(b.dataset.delivSet){ const r = db.records.find(x => x.id === b.dataset.delivSet); if(!r) return;
    r.delivered = {at:today(), by:me ? me.id : ''}; addHist(r, '결과(필증) 전달 확인 — 직접'); r.updatedAt = nowIso();
    const ok = autoComplete(r); commit(); toast(ok ? '결과 전달을 기록하고 자동 완료했습니다.' : '결과 전달을 기록했습니다.'); return; }
  const c = db.clients.find(x => x.id === b.dataset.delivSkip); if(!c) return;
  if(!confirm(`${c.name}: 결과(필증) 전달을 Workspace에서 확인하지 않고 종결할까요? (업체 설정 — 업체 창에서 되돌릴 수 있음)`)) return;
  c.delivSkip = {at:today(), by:me ? me.id : ''}; c.updatedAt = nowIso();
  let n = 0; db.records.filter(r => r.clientId === c.id && r.doneBlock).forEach(r => { if(autoComplete(r)) n++; });
  commit(); toast(`${c.name}은 결과 전달 확인을 빼고 종결합니다.${n ? ` ${n}건 자동 완료.` : ''}`);
});

/* ---------- 12/20 P1 후속 업무 감지 ----------
   완료한 신고 건에 완료 뒤 정정·취소(취하)·반송(반품·재수출입)·추가(추가 선적·분할·잔량) 메일이 붙으면:
   ㉠ 취소·취하 = 종결 근거(수리)가 무효일 수 있음 → 원 사건만 다시 진행 중(그 단계 재확인)
   ㉡ 정정·반송·추가 = 독립 업무 → 원 사건과 연결된 후속 건을 새로 만들고, 그 메일(같은 대화)을 후속 건으로 옮김. 원 사건은 완료 그대로.
   대화마다 한 번만(r.follows[].key). 사람이 고른 연결·뗀 메일은 존중(mailBlock). */
const FOLLOW_KINDS = [['취소', /(신고|수리|면허)\s*(취하|취소)|취하\s*(신청|요청|승인)|취소\s*(신청|요청)\s*(건|드립)/], ['정정', /정정|수정\s*신고|보정\s*신고/], ['반송', /반송|반품|재수출|재수입|회송/], ['추가', /추가\s*(선적|의뢰|건|분|물량)|분할\s*선적|\b2차\b|잔량/]];
function followKind(subj){ const s = cleanSubj(subj || ''); const k = FOLLOW_KINDS.find(([, re]) => re.test(s)); return k ? k[0] : ''; }
function followCheck(r){
  if(r.status !== '완료' || !['I', 'E'].includes(caseCode(r.type)) || !r.date) return 0;
  const done = String(r.date).slice(0, 10), key = m => (typeof threadKey === 'function' ? threadKey(m.subject || '') : '') || m.id;
  const base = followKind(r.title), seen = new Set((r.follows || []).map(x => x.key));
  const cand = (r.mails || []).filter(m => String(m.date || '').slice(0, 10) > done).map(m => ({m, k:followKind(m.subject)})).filter(x => x.k && x.k !== base && !seen.has(key(x.m)));
  if(!cand.length) return 0;
  const {m, k} = cand.sort((a, b) => String(a.m.date) < String(b.m.date) ? -1 : 1)[0], tk = key(m);
  r.follows = [...(r.follows || []), {key:tk, kind:k, mid:m.id, at:today()}];
  if(k === '취소'){
    r.status = '진행중'; if(r.autoDone){ r.autoDoneUndo = {...r.autoDone, undoAt:today()}; delete r.autoDone; } r.date = '';
    r.tags = [...new Set([...(r.tags || []), '취하·취소 확인'])]; r.autoDoneOff = true;   // 사람이 확인하고 완료할 때까지 자동 완료 안 함
    addHist(r, `완료 뒤 신고 취하·취소 메일(${String(m.date).slice(0, 10)} “${String(m.subject || '').slice(0, 60)}”) — 종결 근거(수리)를 다시 확인하도록 진행 중으로`);
    r.updatedAt = nowIso(); return 1;
  }
  const moved = (r.mails || []).filter(x => key(x) === tk && String(x.date || '').slice(0, 10) > done);
  const f = {id:uid(), clientId:r.clientId, type:r.type, title:`[${k}] ${cleanSubj(m.subject || r.title).slice(0, 80)}`, status:'진행중', startDate:String(m.date || today()).slice(0, 10), date:'',
    refNo:k === '정정' ? (r.refNo || '') : '', bl:k === '정정' ? (r.bl || '') : '', assignee:r.assignee || '', createdBy:'auto', createdAt:nowIso(), updatedAt:nowIso(),
    tags:['후속', k], followOf:r.id, mails:moved.map(x => ({...x, how:'follow'})), history:[], checklist:[], docs:[], deadlines:[], links:[]};
  if(typeof applyProcAuto === 'function') try{ applyProcAuto(f); }catch(e){}
  db.records.push(f);
  const ids = new Set(moved.map(x => x.id));
  r.mails = (r.mails || []).filter(x => !ids.has(x.id));
  db.mailBlock = db.mailBlock || {}; moved.forEach(x => { db.mailBlock[x.id] = [...new Set([...(db.mailBlock[x.id] || []), r.id])]; });   // 원 사건에 다시 붙지 않게
  if(typeof threadKey === 'function'){ db.mailThreads = db.mailThreads || {}; if(tk && tk !== m.id) db.mailThreads[tk] = f.id; }
  r.follows[r.follows.length - 1].rid = f.id;
  addHist(r, `완료 뒤 ${k} 메일 — 후속 건으로 따로 진행: “${f.title}” (메일 ${moved.length}통 옮김)`);
  addHist(f, `${k} 후속 건 — 원 사건 ${r.caseNo || ''} ${r.title} (완료 ${done})`.trim());
  ensureCaseNos(db); r.updatedAt = nowIso();
  return 1;
}
/* ---------- 12/20 P1 누락 대조 ----------
   ㉠ 등록되지 않은 신고: 최근 메일 목록에 신고번호(필증 파일·제목·수집기 표시)가 있는데 그 번호를 가진 기록이 없음
   ㉡ 사람이 완료한 신고 건 중 근거가 빠진 것(최근 60일): 필증 전달, 정산서(수입·건별·전도금), 관세 납부(수입·건별·세액 있음).
      자동 완료는 이 근거를 다 갖춰야 하므로 제외. 진행 중 건은 '종결 대기'·'정산서 미발송' 등 기존 묶음이 맡음(같은 건 두 번 안 나옴).
   근거가 들어오면 저절로 빠짐. '직접 확인함'은 그 기록에 남김(r.reconOk). */
/* 12/28 ⑤ 메일 id → 붙은 기록(기록에 붙은 메일 + 같은 대화로 정해진 기록) */
function reconMailRecs(){
  const m = new Map(); db.records.forEach(r => (r.mails || []).forEach(x => m.set(x.id, r)));
  if(typeof threadRecId === 'function'){ const byId = new Map(db.records.map(r => [r.id, r])); (mailCache || []).forEach(x => { if(m.has(x.id)) return; const id = threadRecId(x.subject || ''), r = id && byId.get(id); if(r) m.set(x.id, r); }); }
  return m;
}
/* 12/28 ⑤ 신고번호가 없는 수출입 기록에 붙은 메일이 신고번호 하나(필증 파일·메일 신고번호)만 가리키면 기록 신고번호로 채움(출처 refNoBy.mail) */
function reconFill(){
  if(!(mailCache || []).length) return 0;
  const byId = new Map((mailCache || []).map(m => [m.id, m])); let n = 0;
  db.records.forEach(r => {
    if(r.refNo || !['I', 'E'].includes(caseCode(r.type)) || (r.refs || []).some(x => x.kind === 'decl')) return;
    const ds = new Map(); (r.mails || []).forEach(x => { const m = byId.get(x.id); if(!m) return; const cm = typeof certMail === 'function' ? certMail(m) : null, d = (cm && cm.byFile && cm.decl) || m.declNo || ''; if(d && DECL_LIKE.test(String(d).replace(/\s/g, ''))) ds.set(refTail(d), {d, m}); });
    if(ds.size !== 1) return;
    const {d, m} = [...ds.values()][0];
    if(typeof refLookup === 'function'){ const L = refLookup({declNo:d}); if(L.cands.some(x => x.id !== r.id)) return; }   // 다른 기록이 이미 가진 번호면 건드리지 않음
    r.refNo = d; r.refNoBy = {mail:m.id, at:today()}; r.updatedAt = nowIso(); addHist(r, `신고번호 채움(자동): ${d} — 붙은 메일 “${String(m.subject || '').slice(0, 40)}”`); n++;
  });
  return n;
}
function reconRows(){
  const out = [], since60 = addPeriod(today(), -60, 'd');
  const tails = new Set(); db.records.forEach(r => recKeys(r, 'decl').forEach(k => { const t = refTail(k); if(t) tails.add(t); }));
  const suf = new Set(); tails.forEach(x => { for(let i = 0; x.length - i >= 7; i++) suf.add(x.slice(i)); });   // 12/20 P2 성능: 뒷자리 맞춤을 기록마다 훑지 않고 끝부분 모음으로
  const has = no => { const t = refTail(no); if(!t) return true; if(tails.has(t)) return true; if(t.length < 7) return false; if(suf.has(t)) return true; for(let i = 1; t.length - i >= 7; i++) if(tails.has(t.slice(i))) return true; return false; };
  const seen = new Map(), onRec = reconMailRecs();
  (mailCache || []).forEach(m => {
    if((db.mailIgnored || []).includes(m.id)) return;
    const cm = typeof certMail === 'function' ? certMail(m) : null, d = (cm && cm.byFile && cm.decl) || m.declNo || '';
    if(!d || !DECL_LIKE.test(String(d).replace(/\s/g, '')) || has(d)) return;
    const on = onRec.get(m.id);                                           // 12/28 ⑤ 기록에 붙은 메일: 그 기록에 신고번호가 없으면 reconFill이 채우므로 뺌, 다른 번호가 있으면 분할·추가 신고일 수 있어 남김
    if(on && !recKeys(on, 'decl').length) return;
    const k = refTail(d); if(!seen.has(k)) seen.set(k, {d, m, n:0, on}); seen.get(k).n++;
  });
  seen.forEach(({d, m, n, on}, k) => out.push({key:'rc:decl:' + k, t1:`등록되지 않은 신고 ${d}`, t2:`${on ? `[기록 ${on.caseNo || on.title}에 붙은 메일 — 그 기록 번호와 다름(분할·추가 신고?)] ` : ''}메일 ${n}통 · ${String(m.date || '').slice(5, 10)} “${String(m.subject || '').slice(0, 50)}” — 신고 기록이 없음(실적·청구 누락 가능)`, lvl:'act',
    acts:BTN.link(`data-go="mail"`, 'customs@ 메일') + BTN.later('rc:decl:' + k)}));
  db.records.filter(r => r.status === '완료' && !r.autoDone && !r.reconOk && (r.date || '') >= since60 && ['I', 'E'].includes(caseCode(r.type))).forEach(r => {
    const st = stageOf(r), u = r.unipass || {}, miss = [];
    if(!recDelivered(r)) miss.push('필증 전달');
    if(isImp(r)){
      if(settleMode(r) !== 'monthly' && !st.settle) miss.push('정산서');
      if(recPayKind(r) !== 'monthly' && dutyNeedsPay(r)){ const dl = (r.deadlines || []).filter(x => x.kind === '관세 납부기한'); if(!(u.paid === true || (dl.length && dl.every(x => x.done)))) miss.push('관세 납부'); }
    }
    if(miss.length) out.push({key:'rc:rec:' + r.id, t1:`${r.caseNo || ''} ${r.title}`.trim(), t2:`${clientName(r.clientId)} · 완료 ${r.date} — 근거 없음: ${miss.join(', ')}`, lvl:'chk',
      acts:BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.ok(`data-recon-ok="${esc(r.id)}"`, '직접 확인함') + BTN.later('rc:rec:' + r.id)});
  });
  return out;
}
