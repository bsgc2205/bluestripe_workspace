'use strict';
/* ---------- 메뉴 5개·확인함·수집 상태 (구조 개편 4단계, 11/13 c) ----------
   왼쪽 메뉴: ① 오늘 할 일 ② 업무케이스 ③ 업체 ④ 매뉴얼·자료 ⑤ 관리. 각 묶음의 세부 화면은 화면 위 탭으로 오간다(예전 화면 이름·주소는 그대로).
   확인함(check): 사람이 판단해야 하는 것만 한 화면에 — 미연결 메일·업체 미인식 메일·자동 수집 미분류·필증 업체 다름·메일↔UNI-PASS 불일치·'확인 필요' 단계·수집 실패.
   수집 상태(status): 메일 수집기·메일 불러오기·Drive 자료 수집·필증 읽기·UNI-PASS·공공데이터·법령 확인·Drive 자동 저장의 마지막 성공·실패(이 PC 기준, 메일 수집기는 서버 기준).
   사유서·B/L 조회는 케이스 요약 줄에서 바로(도구 탭에도 남김). */
const NAV = [
  {k:'home', go:'home', tabs:[['home', '오늘 할 일']]},                    // 11/20: 확인 알림은 확인함 '기타 › 알림'으로
  {k:'cases', go:'active', tabs:[['active', '진행 중'], ['check', '확인함'], ['mail', 'customs@ 메일']]},
  {k:'clients', go:'clientlist', tabs:[['clientlist', '거래업체 리스트'], ['contacts', '연락처']]},
  {k:'docs', go:'manual', tabs:[['manual', '업무 매뉴얼'], ['inquiries', '세관 질의 DB'], ['itemdb', '품목 DB'], ['library', '자료실'], ['tools', '도구']]},
  {k:'admin', go:'weekly', tabs:[['weekly', '업무일지', ['weekly', 'report']], ['calendar', '일정', ['calendar']], ['status', '시스템 관리', ['status', 'inbox']], ['accounts', '설정', ['accounts', 'rates']]]}   // 12/20 P2: 관리 7개 → 4개(예전 화면 주소는 그대로, 묶음 안에서 아래 탭)
];
const TOOL_ROUTES = ['fee', 'quote', 'bl'];
function navOf(name){
  if(name === 'client') return NAV[2];
  if(name === 'common') return NAV[3];
  if(TOOL_ROUTES.includes(name)) return NAV[3];
  if(name === 'alerts') return NAV[1];                                     // 11/20: 알림 화면은 확인함에서 여는 상세
  return NAV.find(n => n.tabs.some(t => t[0] === name || (t[2] || []).includes(name))) || null;
}
function navTabsHTML(){
  const n = navOf(route.name);
  if(!n || route.name === 'client' || route.name === 'home') return '';   // 11/15: 홈은 자체 필터 줄(확인 알림·회신 대기 포함)
  const cur = TOOL_ROUTES.includes(route.name) ? 'tools' : route.name === 'common' ? 'manual' : route.name === 'alerts' ? 'check' : route.name;
  const cnt = {check:checkCount(), mail:0, alerts:openAlerts().length, inbox:(db.collectPending || []).length,
    status:runFails().length, '@wait':mailCache && typeof waitSummary === 'function' ? waitSummary().n : 0};
  const SUB = {weekly:'주간', report:'월간', status:'수집 상태', inbox:'자동 수집', accounts:'계정·보안', rates:'수수료 요율표', calendar:'일정·휴가'};   // 12/20 P2 묶음 안 탭
  const grp = n.tabs.find(t => t[0] === cur || (t[2] || []).includes(cur));
  const subs = grp && grp[2] && grp[2].length > 1 ? grp[2].filter(k => k !== 'accounts' || isAdmin()) : [];
  const subBar = subs.length > 1 ? `<div class="nav-tabs sub">${subs.map(k => `<button class="nav-tab sm${route.name === k ? ' on' : ''}" data-go="${k}">${SUB[k] || k}${cnt[k] ? ` <span class="cnt${k === 'status' ? ' warn' : ''}">${cnt[k]}</span>` : ''}</button>`).join('')}</div>` : '';
  const tab = ([k, l, g]) => g ? `<button class="nav-tab${grp && grp[0] === k ? ' on' : ''}" data-go="${k === 'accounts' && !isAdmin() ? 'rates' : k}">${l}${(g || []).reduce((s, x) => s + (cnt[x] || 0), 0) ? ` <span class="cnt${g.includes('status') ? ' warn' : ''}">${(g || []).reduce((s, x) => s + (cnt[x] || 0), 0)}</span>` : ''}</button>` : k === '@wait'
    ? `<button class="nav-tab" data-wait-list>${l}${cnt[k] ? ` <span class="cnt">${cnt[k]}</span>` : ''}</button>`
    : `<button class="nav-tab${cur === k ? ' on' : ''}" data-go="${k}">${l}${cnt[k] ? ` <span class="cnt${['check', 'status'].includes(k) ? ' warn' : ''}">${cnt[k]}</span>` : ''}</button>`;
  const tools = cur === 'tools' ? `<div class="nav-tabs sub">${[['fee', '수수료 계산'], ['quote', '운임 견적'], ['bl', 'B/L 조회']].map(([k, l]) => `<button class="nav-tab sm${route.name === k ? ' on' : ''}" data-go="${k}">${l}</button>`).join('')}<button class="nav-tab sm" data-letter>사유서 작성</button></div>` : '';
  return `<div class="nav-tabs" role="tablist">${n.tabs.map(tab).join('')}</div>${tools}${subBar}`;
}
function viewTools(){
  const card = (go, t, d) => `<button class="tool-card" ${go}><strong>${t}</strong><span class="hint">${d}</span></button>`;
  return `<header class="client-head"><div><h2>도구</h2><p class="client-meta">자주 쓰는 계산·조회 도구입니다. 사유서와 B/L 조회는 업무 케이스의 요약 줄에서도 바로 열립니다.</p></div></header>
    <div class="tool-grid">${card('data-go="fee"', '수수료 계산', '통관 수수료 요율·최저 수수료로 계산')}${card('data-go="quote"', '운임 견적', '포워더 견적 요청·비교')}${card('data-go="bl"', 'B/L 조회', 'UNI-PASS 화물진행정보')}${card('data-letter', '사유서 작성', '정정·지연 사유서 초안')}</div>`;
}

/* ---- 수집 상태 ---- */
const RUN_KEYS = {mail:'메일 불러오기 (customs@ 색인)', drive:'Drive 자료 수집', cert:'필증 읽기', settle:'정산서 확인', uni:'UNI-PASS 통관 확인', ext:'공공데이터 (요건·관세율 등)', law:'법령 시행일 확인'};
const RUN_LS = 'bsgc-runstat';
let runStat = (() => { try{ return JSON.parse(localStorage.getItem(RUN_LS) || '{}') || {}; }catch(e){ return {}; } })();
/* 11/15 H-01: 자동 처리 결과를 잠깐 뜨는 알림뿐 아니라 '수집 상태 › 최근 처리 기록'에 남김(200건, 모든 PC 공유) */
function logProc(kind, text){
  if(!db || !text) return;
  const L = db.procLog = db.procLog || [], last = L[L.length - 1], t = String(text).slice(0, 300);
  if(last && last.kind === kind && last.text === t && hoursSince(last.at) < 6) { last.n = (last.n || 1) + 1; last.at = nowIso(); return; }
  L.push({id:uid(), at:nowIso(), kind, text:t, by:me ? me.name || me.id : ''});
  if(L.length > 200) db.procLog = L.slice(-200);
  if(typeof schedulePersist === 'function'){ schedulePersist(); if(typeof scheduleSync === 'function' && kind !== 'fail') scheduleSync(); }   // 11/15 b: 기록을 남기면 바로 저장 예약(실패 기록은 이 PC 먼저)
}
let procPage = 0;
function markRun(k, ok, err){
  const s = runStat[k] = runStat[k] || {};
  if(ok){ s.ok = nowIso(); delete s.err; s.fails = 0; }
  else { s.fail = nowIso(); s.err = String(err || '오류').slice(0, 200); s.fails = (s.fails || 0) + 1; logProc('fail', `${RUN_KEYS[k] || k} 실패: ${s.err}`); }
  try{ localStorage.setItem(RUN_LS, JSON.stringify(runStat)); }catch(e){}
}
const isUtc = t => /Z$|[+-]\d\d:\d\d$/.test(String(t || ''));   // 이 PC 기록은 UTC(nowIso), 서버·메일 시각은 한국 시각 문자열
const hrsAgo = t => isUtc(t) ? (Date.now() - Date.parse(t)) / 3600e3 : hoursSince(t);
const ago = iso => { if(!iso) return ''; const h = hrsAgo(iso); return h < 1 ? '방금' : h < 24 ? `${Math.floor(h)}시간 전` : `${Math.floor(h / 24)}일 전`; };
const kstT = t => !t ? '' : isUtc(t) ? new Date(t).toLocaleString('sv-SE', {timeZone:'Asia/Seoul'}).slice(5, 16) : String(t).replace('T', ' ').slice(5, 16);
function runFails(){
  const out = Object.entries(runStat).filter(([, s]) => s.err && (!s.ok || s.fail > s.ok)).map(([k, s]) => ({k, label:RUN_KEYS[k] || k, s}));
  if(mailCollectorAt && collectorLagNowH() > 1) out.unshift({k:'collector', label:'메일 수집기 (수집기 PC)', s:{err:`${ago(mailCollectorAt)} 마지막 실행 — 수집기 PC 확인`}});
  if(typeof sync !== 'undefined' && ['fail', 'mismatch'].includes(sync.state)) out.push({k:'sync', label:'Drive 자동 저장', s:{err:sync.err || (sync.state === 'mismatch' ? '다른 열쇠의 Workspace — 오른쪽 위 저장 상태를 누르세요' : '저장 실패')}});
  return out;
}
function viewStatus(){
  const row = (label, s, note) => {
    const bad = s && s.err && (s.bad || !s.ok || (s.fail || '') > s.ok);
    return `<tr class="${bad ? 'bad-row' : ''}"><td>${label}</td><td>${s && s.ok ? `${esc(kstT(s.ok))} <span class="hint">${ago(s.ok)}</span>` : '<span class="hint">기록 없음</span>'}</td>
      <td>${bad ? `<b class="bad">${s.fail ? esc(kstT(s.fail)) : '지금'}</b> ${esc(s.err)}${s.fails > 1 ? ` <span class="hint">(연속 ${s.fails}회)</span>` : ''}` : s && s.fail ? `<span class="hint">${esc(kstT(s.fail))} 이후 정상</span>` : '-'}</td><td class="hint">${note || ''}</td></tr>`;
  };
  const lastMail = (mailCache || []).map(m => m.collectedAt || '').sort().slice(-1)[0] || '', lastArr = (mailCache || []).map(m => String(m.date || '')).sort().slice(-1)[0] || '';
  const lagN = collectorLagNowH(), coll = mailCollectorAt ? {ok:mailCollectorAt, ...(lagN > 1 ? {err:'1시간 넘게 실행 기록 없음 — 수집기 PC 확인', bad:true} : lagN > 0.5 ? {err:'30분 넘게 실행 기록 없음 — 자동으로 다시 확인 중', bad:true} : {})} : null;   // 12/20 P1: 수집기 실행과 메일 도착을 따로
  const sy = typeof sync !== 'undefined' ? {ok:sync.at || '', ...(['fail', 'mismatch'].includes(sync.state) ? {err:sync.err || (sync.state === 'mismatch' ? '다른 열쇠의 Workspace' : '저장 실패'), bad:true} : {})} : null;
  return `<header class="client-head"><div><h2>수집 상태</h2><p class="client-meta">자동으로 도는 일들의 마지막 성공·실패입니다. 메일 수집기는 서버 기준, 나머지는 <b>이 PC 기준</b>(이 PC에서 Workspace를 열어 둔 동안 실행된 것)입니다. 같은 자료는 파일 id·메일 id로 걸러 다시 수집해도 중복으로 들어가지 않습니다.</p></div>
      <div class="client-act"><button class="ghost" data-collect-now>Drive 지금 확인</button><button class="ghost" data-run-uni>UNI-PASS 지금 확인</button><button class="primary" data-run-mail>메일 다시 불러오기</button></div></header>
    <div class="table-wrap"><table class="grid status-grid"><thead><tr><th>작업</th><th>마지막 성공</th><th>실패</th><th>주기</th></tr></thead><tbody>
      ${row('메일 수집기 정상 실행 (수집기 PC)', coll, '15분마다 — 새 메일이 없어도 실행 기록이 남음')}
      <tr><td>마지막 메일 도착</td><td>${lastArr ? `${esc(String(lastArr).slice(5, 16).replace('T', ' '))} <span class="hint">${ago(lastArr)}</span>` : '<span class="hint">없음</span>'}</td><td>-</td><td class="hint">메일 시각 기준 · 마지막 색인 ${lastMail ? esc(String(lastMail).slice(5, 16).replace('T', ' ')) : '없음'} — 메일이 뜸한 것은 장애가 아님</td></tr>
      ${row(RUN_KEYS.mail, runStat.mail, '로그인·메일 화면·15분마다')}
      ${row(RUN_KEYS.drive, runStat.drive, '매일 08시(수입·수출), 월 15시(BSGC-Backup)')}
      ${row(RUN_KEYS.cert, runStat.cert, '자동 수집 뒤 6개씩')}
      ${row(RUN_KEYS.uni, runStat.uni, '진행 중 수입·수출 12시간마다 15건씩')}
      ${row(RUN_KEYS.ext, runStat.ext, '품목 요건·관세율 자동 확인')}
      ${row(RUN_KEYS.law, runStat.law, '7일마다')}
      ${row('Drive 자동 저장', sy, '고칠 때마다')}
    </tbody></table></div>
    ${collGapHTML()}
    ${procLogHTML()}
    ${typeof autoCheckHTML === 'function' ? autoCheckHTML() : ''}
    <p class="hint">실패가 이어지면: 메일 수집기는 사무실 PC 확인, 그 밖에는 ‘데이터’ 창의 Apps Script 주소·이 PC 토큰과 인터넷 연결을 확인하세요. 오류 문구에 ‘인증키’·‘허용’이 있으면 관리자에게 알립니다.</p>`;
}

function procLogHTML(){
  const all = (db.procLog || []).slice().reverse();
  if(!all.length) return '';
  if(procPage * 20 >= all.length) procPage = 0;
  const L = all.slice(procPage * 20, (procPage + 1) * 20);
  const lab = {mail:'메일', drive:'Drive 자료', cert:'필증 읽기', settle:'정산서', fail:'실패', move:'연결 변경', uni:'UNI-PASS'};
  return `<details class="proc-log"><summary>최근 처리 기록 <span class="cnt">${(db.procLog || []).length}</span></summary><ul class="plain">${L.map(x => `<li><span class="rec-date">${esc(kstT(x.at))}</span> <span class="tag${x.kind === 'fail' ? ' bad' : ''}">${esc(lab[x.kind] || x.kind)}</span> ${esc(x.text)}${x.n > 1 ? ` <span class="hint">×${x.n}</span>` : ''} <span class="hint">${esc(x.by || '')}</span></li>`).join('')}</ul>${pagerHTML('proc-page', procPage, all.length)}</details>`;
}
/* ---- 확인함 ---- */
/* 11/15: 확인함 처리 뜻 통일 — 확정(근거 보고 반영) · 연결 변경(기록·업체 바꿈) · 나중에(날짜까지 숨김) · 업무 아님(목록에서 빼되 '나중에·제외' 탭에서 복구)
   종류별 탭 + 20건 페이지. 행마다 key가 있어 '나중에'를 기억한다(db.checkLater). */
const CHK_PAGE = 20;
const CHK_BUNDLES = [['link', '메일·자료 연결', ['mail', 'nocl', 'amb', 'pend', 'cert', 'recdup', 'viachk']], ['stage', '업무 단계', ['collchk', 'ledger', 'typechk', 'procpick', 'pver', 'doneblk', 'billtbd', 'loaddue', 'recon']], ['money', '정산·관세', ['stlduty', 'stlun', 'stlmiss', 'expstmt']], ['ask', '문의 회신', ['rvdraft']], ['etc', '알림·기타', []]];   // 11/20
function chkBundleOf(k){ if(k === 'off') return 'off'; const b = CHK_BUNDLES.find(x => x[2].includes(k)); return b ? b[0] : 'etc'; }
let checkTab = '', checkPage = 0;
const BTN = {
  ok:(attr, label = '확정') => `<button class="mini strong" ${attr}>${label}</button>`,
  link:(attr, label = '연결 변경') => `<button class="mini" ${attr}>${label}</button>`,
  later:key => `<button class="mini ghosty" data-chk-later="${esc(key)}" title="정한 날짜까지 목록에서 숨깁니다">나중에</button>`,
  no:attr => `<button class="mini ghosty" ${attr} title="목록에서 빼고 '나중에·제외' 탭에 남깁니다(복구 가능)">업무 아님</button>`
};
function checkGroups(){
  const g = [], later = [];
  if(mailCache){
    const th = mailThreadsList().map(t => ({t, f:threadFlags(t)})).filter(x => !x.f.old && !x.f.ref && threadKind(x.t) !== 'review');   // 참고 메일(반송·세금계산서·내역서·견적)은 뺌 (11/13 f) · 12/09: 검토 문의는 '문의 회신' 묶음에서만
    const nocl = th.filter(x => !x.f.client), unl = th.filter(x => x.f.client && (x.f.request || x.f.ageH >= OVERDUE_H));
    if(unl.length) g.push({k:'mail', s:'연결 안 된 메일', title:'기록과 연결 안 된 메일 대화', why:'새 의뢰 후보이거나 24시간 넘게 연결이 안 된 대화', rows:unl.map(({t, f}) => ({key:'mail:' + t.key, t1:t.last.subject || '(제목 없음)', t2:`${f.client.name}${f.how && f.how !== 'manual' ? '(추정)' : ''} · ${t.ms.length}통 · ${Math.floor(f.ageH / 24) ? Math.floor(f.ageH / 24) + '일' : Math.floor(f.ageH) + '시간'} 전${f.request ? ' · 새 의뢰 후보' : ''}`, lvl:f.request ? 'act' : 'chk',
      acts:BTN.ok(`data-mail-make="${esc(t.key)}"`, '업무 시작') + BTN.link(`data-mail-attach="${esc(t.key)}"`, '기록에 붙이기') + BTN.later('mail:' + t.key) + BTN.no(`data-mail-ignore="${esc(t.key)}"`)}))});
    if(nocl.length) g.push({k:'nocl', s:'업체 모름', title:'업체를 알아보지 못한 메일', why:'업체를 지정하고 검색어를 넣으면 다음부터 자동으로 알아봅니다', rows:nocl.map(({t}) => ({key:'mail:' + t.key, t1:t.last.subject || '(제목 없음)', t2:`${t.last.fromName || t.last.from || ''} · ${t.ms.length}통`, lvl:'chk',
      acts:BTN.ok(`data-mail-client="${esc(t.key)}"`, '업체 지정') + BTN.later('mail:' + t.key) + BTN.no(`data-mail-ignore="${esc(t.key)}"`)}))});
  }
  const pend = db.collectPending || [], pk = x => 'pend:' + x.id + '|' + (x.declNo || '');
  const amb = pend.map((x, i) => ({x, i})).filter(({x}) => (x.cands || []).some(id => db.records.some(r => r.id === id)));
  const recLab = r => `${r.caseNo ? r.caseNo + ' · ' : ''}${clientName(r.clientId)} · ${r.status} · ${recDate(r)}`;
  if(amb.length) g.push({k:'amb', s:'후보 여러 건', title:'같은 번호 기록이 여러 건 — 자료를 넣을 기록 고르기', why:'정정·분할·같은 B/L의 다른 건일 수 있어 자동으로 고르지 않았습니다', rows:amb.map(({x, i}) => ({key:pk(x), t1:x.name, t2:`${x.declNo || x.bl || ''} · 후보 ${x.cands.length}건 · ${x.created || ''}`, lvl:'chk',
    acts:`<select data-pend-cand="${esc(pendKey(x))}">${x.cands.map(id => db.records.find(r => r.id === id)).filter(Boolean).map(r => `<option value="${esc(r.id)}">${esc(recLab(r))}</option>`).join('')}</select>` + BTN.ok(`data-pend-rec="${esc(pendKey(x))}"`) + BTN.later(pk(x)) + BTN.no(`data-pend-drop="${esc(pendKey(x))}"`)}))});
  const pendN = pend.map((x, i) => ({x, i})).filter(({x}) => !(x.cands || []).some(id => db.records.some(r => r.id === id)));
  if(pendN.length) g.push({k:'pend', s:'미분류 자료', title:'자동 수집 미분류 자료', why:'신고번호·B/L이 없거나 업체를 알아보지 못한 Drive 자료', rows:pendN.map(({x, i}) => ({key:pk(x), t1:x.name, t2:`${x.kind} / ${x.path || ''} · ${x.created || ''}`, lvl:'ref',
    acts:`<select data-pend-client="${esc(pendKey(x))}"><option value="">업체 선택</option>${opts(sortedClients().map(c => [c.id, c.name]), x.sug || '')}</select>` + BTN.ok(`data-pend-apply="${esc(pendKey(x))}"`) + BTN.later(pk(x)) + BTN.no(`data-pend-drop="${esc(pendKey(x))}"`)}))});
  /* 12/21 필증 업체·사건: 자동 재판단(certChk)에서 남은 예외만. 표시 전에 바뀐 기록은 미리 다시 봐서(저장 없이) 해소된 것은 뺌 */
  const cm = db.records.filter(r => r.certMismatch && !r.certMismatch.ok && !(typeof certChk === 'function' && r.certChkSig !== certSig(r) && (certChk(r, {dry:true, force:true}) || {ex:[1]}).ex.length === 0));
  const cmAct = r => { const m = r.certMismatch, f = (r.files || []).find(x => x.name === m.file), b = [];
    if(m.kind === 'agency') b.push(BTN.ok(`data-cm-rel="${esc(r.id)}"`, '대행 관계 맞음'));
    if(m.pm && (m.kind === 'party' || m.kind === 'agency' || m.kind === 'manual-client' || m.kind === 'multi')) b.push(BTN.link(`data-cm-move="${esc(r.id)}"`, `${esc(clientName(m.pm))}(으)로 옮기기`));
    if(m.kind === 'conflict' || m.kind === 'bundle'){ if(f) b.push(BTN.link(`data-file-mv="${esc(r.id)}|${esc(f.id)}"`, '필증 옮기기·떼기')); b.push(BTN.ok(`data-cm-ok="${esc(r.id)}|case"`, '같은 사건 맞음')); }
    else b.push(BTN.ok(`data-cm-ok="${esc(r.id)}"`, '이대로 맞음'));
    return b.join('') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('cert:' + r.id); };
  const CMW = {conflict:'신고번호·B/L이 이 기록과 다른 필증 — 맞는 기록으로 옮기세요(옮기면 그 필증으로 채운 번호·세액·단계·자동 완료를 다시 판단)', bundle:'이 기록의 필증이 없는 묶음 파일 — 다른 업체 필증은 이미 각 기록으로 나눔', party:'필증 화주가 다른 등록 업체 — 기록 업체가 틀렸으면 옮기기', agency:'이 업체가 필증의 대행 역할 — 맞으면 ‘대행 관계 맞음’(같은 수출입·역할·화주 조합은 다음부터 자동)', 'manual-client':'사람이 지정한 업체와 필증 화주가 다름', multi:'필증마다 화주가 다르거나 근거가 약함 — 맞는 화주를 고르세요', unreg:'필증 화주가 등록 업체가 아님 — 다른 업체 필증인지 확인', unverified:'필증에서 화주를 읽지 못함 — 다시 읽기를 기다리거나 필증을 직접 확인'};
  if(cm.length) g.push({k:'cert', s:'필증 확인', title:'필증 업체·사건 예외(자동 재판단 뒤 남은 것)', why:'정상 포워더·대행 관계, 이미 바로잡힌 건은 자동으로 빠집니다 — 남은 건만 사유대로 처리', rows:cm.map(r => ({key:'cert:' + r.id, t1:`${r.caseNo || ''} ${r.title}`,
    t2:`[${(typeof CERT_KIND_LAB !== 'undefined' && CERT_KIND_LAB[r.certMismatch.kind]) || '필증 업체 다름'}] ${r.certMismatch.why || `${clientName(r.clientId)} 기록 ← 필증 ${r.certMismatch.file} (${r.certMismatch.party})`}${r.certMismatch.n > 1 ? ` 외 ${r.certMismatch.n - 1}장` : ''} — ${CMW[r.certMismatch.kind] || '필증 파일 ' + (r.certMismatch.file || '')}`, lvl:'chk',
    acts:cmAct(r)}))});
  const chkK = r => ['accept', 'customs', 'settle'].find(k => (r.stage || {})[k + 'Lv'] === 'chk' && (r.status !== '완료' || (r.stage || {})[k + 'Re']));   // 11/15 b: 근거가 빠진 완료 기록(Re)도
  const isColl = (r, k) => /^자동 수집/.test(String((r.stage || {})[k + 'By'] || ''));
  const chkAll = db.records.filter(r => chkK(r)), chk = chkAll.filter(r => !isColl(r, chkK(r))), coll = chkAll.filter(r => isColl(r, chkK(r)));
  if(coll.length) g.push({k:'collchk', s:'UNI-PASS 확인 대기', title:'폴더 자료로 생긴 기록 — UNI-PASS·필증 확인 대기', why:'자료를 올린 날로 단계를 임시 표시했습니다. UNI-PASS 조회(12시간마다)나 필증 읽기로 실제 날짜가 확인되면 저절로 빠집니다', rows:coll.map(r => { const k = chkK(r);
    return {key:`stage:${r.id}|${k}`, t1:`${r.caseNo || ''} ${r.title}`, t2:`${clientName(r.clientId)} · ${stageName(r, k)}? ${(r.stage || {})[k]} (자료 올린 날)${k === 'customs' && !r.bl && !r.cargoNo ? ' · B/L·화물관리번호 없음 — 필증 읽기로 채워지면 조회' : ''}${(r.unipass || {}).err ? ' · 조회 오류: ' + String(r.unipass.err).slice(0, 40) : ''}`, lvl:'ref',
      acts:BTN.ok(`data-stage-ok="${esc(r.id)}|${k}"`) + BTN.link(`data-run-uni`, 'UNI-PASS 지금 확인') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later(`stage:${r.id}|${k}`)}; })});
  const led = openAlerts().filter(a => a.kind === 'ledger');
  if(chk.length || led.length) g.push({k:'ledger', s:'단계 근거 확인', title:'근거 확인이 필요한 단계 · UNI-PASS와 다름', why:'필증 파일 없이 글로만 “필증 송부”한 메일, 근거 메일·자료가 빠진 단계 — UNI-PASS나 필증으로 확인', rows:[
    ...led.map(a => ({key:'alert:' + a.id, t1:a.title, t2:String(a.text || '').split('\n')[0], lvl:'act', acts:`${alertTargetHTML(a)}` + BTN.ok(`data-alert-done="${esc(a.id)}"`) + BTN.later('alert:' + a.id)})),
    ...chk.filter(r => !led.some(a => a.tid === r.id)).map(r => { const k = chkK(r), re = (r.stage || {})[k + 'Re'];
      return {key:`stage:${r.id}|${k}`, t1:`${r.caseNo || ''} ${r.title}${r.status === '완료' ? ' (완료 기록)' : ''}`, t2:`${clientName(r.clientId)} · ${stageName(r, k)}? ${(r.stage || {})[k]} — ${re ? `근거 자료가 빠짐(${re}) · ` : ''}${(r.stage || {})[k + 'By'] || ''}`, lvl:'chk',
        acts:BTN.ok(`data-stage-ok="${esc(r.id)}|${k}"`) + BTN.link(`data-unstage="${esc(r.id)}|${k}"`, '틀림(취소)') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later(`stage:${r.id}|${k}`)}; })]});
  const pv = db.records.filter(r => r.status !== '완료' && typeof procVerHTML === 'function' && / 새 버전/.test(procVerHTML(r)));
  const pa = typeof procAmbig === 'function' ? db.records.filter(r => r.status !== '완료' && r.status !== '보류' && procAmbig(r).length) : [];   // 11/16 d
  if(pa.length) g.push({k:'procpick', s:'매뉴얼 후보 여럿', title:'매뉴얼 후보가 여러 개인 진행 중 업무', why:'같은 업체·유형에 범위·조건이 같은 매뉴얼이 둘 이상 — 이 건에 맞는 매뉴얼을 고르세요(첫 번째를 임시로 씀)', rows:pa.map(r => ({key:'procpick:' + r.id, t1:`${r.caseNo || ''} ${r.title}`, t2:`${clientName(r.clientId)} · 후보 ${procAmbig(r).map(p => p.title).join(' / ')}`, lvl:'ref', acts:BTN.ok(`data-proc-pick="${esc(r.id)}"`, '매뉴얼 고르기') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('procpick:' + r.id)}))});
  if(pv.length) g.push({k:'pver', s:'매뉴얼 변경', title:'매뉴얼이 바뀐 진행 중 업무', why:'시작한 뒤 매뉴얼이 고쳐졌습니다 — 차이를 보고 필요한 단계만 넣으세요', rows:pv.map(r => ({key:'pver:' + r.id, t1:`${r.caseNo || ''} ${r.title}`, t2:`${clientName(r.clientId)} · ${(r.procVer || {}).s || ''}`, lvl:'ref', acts:BTN.ok(`data-proc-diff="${esc(r.id)}"`, '차이 보기') + BTN.later('pver:' + r.id)}))});
  if(typeof recDupCandidates === 'function'){                              // 11/14 P2: 같은 신고번호·B/L 기록
    const rd = recDupCandidates();
    const lab = r => `${r.caseNo ? r.caseNo + ' ' : ''}${r.title}`.slice(0, 50) + ` (${r.status}, ${recDate(r)})`;
    if(rd.length) g.push({k:'recdup', s:'중복 기록', title:'같은 신고번호·B/L·인보이스 기록', why:'두 PC·Drive 합치기·묶음 필증 등으로 한 건이 두 기록이 됐을 수 있습니다 — 합치면 메일·자료·단계가 한 기록에 모입니다', rows:rd.map(x => { const [k, o] = recKeepFirst(x.a, x.b) <= 0 ? [x.a, x.b] : [x.b, x.a], key = 'rdup:' + dupPairKey(k.id, o.id);
      return {key, t1:`${clientName(k.clientId)} · ${x.why}`, t2:`남김: ${lab(k)} ← ${lab(o)}`, lvl:x.lvl === 3 ? 'chk' : 'ref', acts:BTN.ok(`data-rdup-merge="${esc(k.id)}|${esc(o.id)}"`, '합치기') + BTN.link(`data-rdup-swap="${esc(o.id)}|${esc(k.id)}" title="반대쪽을 남기고 합치기"`, '반대로') + BTN.link(`data-rdup-no="${esc(k.id)}|${esc(o.id)}"`, '다른 건') + BTN.later(key)}; })});
  }
  if(typeof rvCheckRows === 'function'){                                    // 11/22 e: 검토 문의 — 자동 1차 초안(규칙 기반), 우리가 답장을 보내면 저절로 빠짐
    const rr = rvCheckRows();
    if(rr.length) g.push({k:'rvdraft', s:'문의 답변 초안', title:'문의 답변 초안 — HS·요건·FTA·통관 문의', why:'자동 처리 PC가 품목 DB·UNI-PASS 조회로 1차 초안을 만들어 둡니다(AI 아님). 확인·수정 후 회신하면 저절로 빠집니다. 판단이 필요하면 창 안의 검토 요청문을 Claude 앱에 붙여 넣으세요',
      rows:rr.map(x => ({...x.row, acts:BTN.ok(`data-rv="${esc(x.t.key)}"`, x.rv ? '초안 보기' : '초안 만들기') + BTN.later(x.row.key) + `<button class="mini ghosty" data-rv-skip="${esc(x.t.key)}" title="회신할 필요가 없는 문의로 뺍니다. 이 대화에 새 메일이 오면 다시 봅니다">답변 불필요</button>`}))});
  }
  { const fresh = r => isExp(r) && (r.doneBlock.ks || []).every(k => k === 'deliv') && (stageOf(r).accept || stageOf(r).customs || '') > addPeriod(today(), -3, 'd');   // 12/20 ②: 수출 수리 직후 필증 회신 전은 3일 동안 보통 상태
    const db2 = db.records.filter(r => r.status !== '완료' && r.doneBlock && !fresh(r) && ((r.doneBlock.ks || []).some(k => k !== 'duty') || (r.doneBlock.due && r.doneBlock.due < today())));   // 11/22 b: 관세 납부만 남은 건은 UNI-PASS·정산서로 저절로 풀리므로 기한이 지났을 때만   // 11/22 ③: 통관·청구는 확인됐는데 필수 업무가 남아 자동 종결을 멈춘 건(새 근거가 오면 저절로 풀림)
    const dbk = {}; db2.forEach(r => ((r.doneBlock || {}).ks || ['기타']).forEach(k => dbk[k] = (dbk[k] || 0) + 1));   // 12/28 ④ 막힌 이유별 건수
    const DBK = {deliv:'필증 전달 근거', duty:'관세 납부', cert:'필증 확인', wait:'회신 대기', logi:'물류 후속', ship:'선적 전'};
    if(db2.length) g.push({k:'doneblk', s:'종결 대기', title:`종결 대기 — ${Object.entries(dbk).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${DBK[k] || k} ${v}`).join(' · ')}`, why:'결과(필증) 전달·물류 후속·회신 대기·관세 납부가 확인되면 저절로 완료됩니다(관세 납부만 남은 건은 납부기한이 지났을 때만 보임). 다른 경로로 처리했으면 아래 버튼으로 근거를 남기세요', rows:db2.map(r => ({key:'done:' + r.id, t1:`${r.caseNo || ''} ${clientName(r.clientId)} · ${r.title}`.slice(0, 90), t2:r.doneBlock.why, lvl:'chk',
      acts:((r.doneBlock.ks || []).includes('deliv') ? BTN.ok(`data-deliv-set="${esc(r.id)}"`, '결과 전달함') + BTN.link(`data-deliv-skip="${esc(r.clientId)}"`, '이 업체는 결과 전달 별도') : '') + ((r.doneBlock.ks || []).includes('wait') ? BTN.link(`data-cs-clear="${esc(r.id)}"`, '대기 해제') : '') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('done:' + r.id)}))}); }
  if(typeof resolveBillTo === 'function'){                                 // 11/14 P2: 포워더 의뢰 건 청구처 미정 — 11/21: '옮길 때 넣은 추정'도
    const cut = addPeriod(today(), -60, 'd');
    const cut2 = addPeriod(today(), -180, 'd');                             // 11/22 ⑤: 진행 중은 기간 무관, 완료는 180일(청구가 늦게 끝나는 건 포함)
    const vc = db.records.filter(r => ((r.viaCands || []).length > 1 && viaStOf(r) !== 'sure' || r.viaConflict) && !r.viaOff && billDue(r) && (r.status !== '완료' || recDate(r) >= cut2));   // 11/21 F1 의뢰처 후보 여럿 — 새 메일로 자동 재판단, 청구 단계까지 안 풀리면 확인함
    if(vc.length) g.push({k:'viachk', s:'의뢰처 확인', title:'의뢰처(포워더) 확인 — 후보 여럿', why:'사건번호·B/L로 붙은 메일·의뢰 메일·지난 거래로도 하나로 좁히지 못했습니다(청구 단계 건만 표시). 새 메일이 오면 자동으로 다시 판단하고, 고르면 수동 확인', rows:vc.map(r => ({key:'via:' + r.id, t1:`${r.caseNo || ''} ${clientName(r.clientId)} · ${r.title}`.slice(0, 90), t2:`${r.via ? `지금: ${clientName(r.via)}(${ST_LAB[viaStOf(r)]}) · ` : '지금: 미정 · '}${r.viaConflict ? `다른 근거: ${clientName(r.viaConflict.id)}(${r.viaConflict.why})` : '근거: ' + (r.viaWhy || '메일 주소·제목')}`, lvl:r.via ? 'act' : 'chk',
      acts:[...new Set([...(r.viaCands || []), ...(r.viaConflict ? [r.via, r.viaConflict.id] : [])])].map(id => BTN.ok(`data-via-set="${esc(r.id)}|${esc(id)}"`, clientName(id))).join('') + BTN.link(`data-via-set="${esc(r.id)}|"`, '직거래(포워더 없음)') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('via:' + r.id)}))});
    const tb = db.records.filter(r => r.via && billDue(r) && (!r.billTo || r.billBy === 'move' || billStOf(r) === 're') && (r.status !== '완료' || recDate(r) >= cut2 || billStOf(r) === 're'));   // 청구 단계 건만(그 전엔 단계·완료 자동 처리에 영향 없음)
    if(tb.length) g.push({k:'billtbd', s:'청구처 확인', title:'청구처 미정·추정·재확인 — 포워더 의뢰 건', why:'근거(이 사건에 확실히 붙은 청구서 메일·확정된 지난 건·기본값)로 정하지 못했거나, 화주로 옮길 때 넣은 추정값, 근거 메일·의뢰처가 바뀐 건입니다. 한 번 정하면 같은 화주·포워더의 다음 건은 따라갑니다', rows:tb.map(r => ({key:'bill:' + r.id, t1:`${r.caseNo || ''} ${clientName(r.clientId)} · 의뢰 ${clientName(r.via)}`, t2:`${r.billTo ? `지금: ${billLabel(r)}(${ST_LAB[billStOf(r)]}${r.billWhy ? ' — ' + r.billWhy : ''}) · ` : '지금: 미정 · '}${r.title}`.slice(0, 140), lvl:billStOf(r) === 're' ? 'act' : 'chk',
      acts:BTN.ok(`data-bill-set="${esc(r.id)}|via"`, '포워더 청구') + BTN.ok(`data-bill-set="${esc(r.id)}|self"`, '화주 청구') + BTN.later('bill:' + r.id)}))});
  }
  const tc = db.records.filter(r => r.typeChk && r.typeChk.to && r.typeChk.to !== r.type && (r.status !== '완료' || recDate(r) >= addPeriod(today(), -60, 'd')));   // 11/16 업무 유형 확인
  if(tc.length) g.push({k:'typechk', s:'업무 유형 확인', title:'업무 유형 확인 — 수입·수출·특수 업무 구분', why:'자동으로 정한 유형과 제목·메일 단서가 다릅니다. 유형에 따라 UNI-PASS 조회·단계·매뉴얼이 달라집니다', rows:tc.map(r => ({key:'type:' + r.id, t1:`${r.caseNo || ''} ${r.title}`.trim(), t2:`${clientName(r.clientId)} · 지금 ${r.type} → 단서 ${r.typeChk.to} (${r.typeChk.why})`, lvl:'chk',
    acts:BTN.ok(`data-type-set="${esc(r.id)}|${esc(r.typeChk.to)}"`, `${r.typeChk.to}${josa(r.typeChk.to, "으로")}`) + BTN.link(`data-type-ok="${esc(r.id)}"`, `${r.type} 맞음`) + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('type:' + r.id)}))});
  const sc = (db.syncConflicts || []).filter(x => !x.done);               // 11/15 D-01: 두 PC가 같은 칸을 다르게 고친 것
  const FLD = {title:'제목', status:'상태', refNo:'신고번호', bl:'B/L', summary:'요약', assignee:'담당자', clientId:'업체', fee:'수수료', via:'의뢰처', billTo:'청구처', type:'업무 유형', name:'이름', keyword:'검색어', date:'완료일', startDate:'시작일', due:'기한'};
  const confLab = x => { const ks = x.path.split('/').filter(Boolean), kind = ks[0], o = (db[kind] || []).find(y => y.id === ks[1]);
    const who = kind === 'records' ? (o ? `${o.caseNo || ''} ${o.title || ''}`.trim() : '지운 기록') : kind === 'clients' ? (o ? o.name : '지운 업체') : (o ? o.name || o.title || kind : kind);
    return `${who} · ${ks.slice(2).map(k => FLD[k] || k).join(' › ') || '기록 전체'}`; };
  const cv = v => v == null ? '(비움)' : typeof v === 'object' ? (v.title || v.name || '(묶음 값)') : String(v);
  if(sc.length) g.push({k:'conflict', s:'동시 수정', title:'동시 수정 — 두 PC가 같은 칸을 다르게 고침', why:'이 PC 값을 남겼습니다. 다른 PC 값이 맞으면 바꾸세요', rows:sc.map(x => ({key:'conf:' + x.id, t1:confLab(x), t2:x.del
      ? `${x.del === 'mine' ? '이 PC에서 지움' : `${x.by || '다른 PC'}에서 지움`} ↔ 다른 쪽에서 고침 → 고친 쪽을 살려 둠 · ${String(x.at).slice(5, 16).replace('T', ' ')}`
      : `이 PC: “${cv(x.mine).slice(0, 40)}” · ${x.by || '다른 PC'}: “${cv(x.theirs).slice(0, 40)}” · ${String(x.at).slice(5, 16).replace('T', ' ')}`, lvl:'chk',
    acts:x.del ? BTN.ok(`data-conf-ok="${esc(x.id)}"`, '살린 대로 확정') + BTN.link(`data-conf-theirs="${esc(x.id)}"`, '지우기')
      : BTN.ok(`data-conf-ok="${esc(x.id)}"`, '이대로 확정') + BTN.link(`data-conf-theirs="${esc(x.id)}"`, '다른 PC 값으로')}))});
  if(typeof expStmtDue === 'function'){                                     // 12/20 ②: 월 수출내역서
    const es = expStmtDue();
    if(es.length) g.push({k:'expstmt', s:'수출내역서', title:'월 수출내역서 — 보낸 메일이 아직 없음', why:'수출은 건별 정산서 대신 월말에 수출(통관)내역서를 화주에게 보내 그달 진행 건을 확인합니다. customs@가 받는(참조) 내역서 메일이 오면 저절로 빠지고, 그 달 수출 건이 청구 완료(월 내역서)로 바뀝니다',
      rows:es.map(x => ({key:`exps:${x.c.id}:${x.ym}`, t1:`${x.c.name} · ${+x.ym.slice(5)}월 수출내역서`, t2:x.sent ? `내역서 보낸 뒤 수리된 수출 ${x.n}건 — 추가 발송·포함 여부 대조` : `수리된 수출 ${x.n}건${x.late ? ' — 지난달 분, 내역서 메일 없음' : ' — 이번 달 말일 발송'}`, lvl:x.late ? 'act' : 'chk',
        acts:BTN.ok(`data-expstmt-set="${esc(x.c.id)}|${esc(x.ym)}"`, '보냄으로 표시') + BTN.link(`data-go="client" data-id="${esc(x.c.id)}"`, '업체 화면') + BTN.later(`exps:${x.c.id}:${x.ym}`)}))});
  }
  { const cut = addPeriod(today(), -30, 'd');                               // 12/20 ②: 수입 — 통관 뒤 30일 지났는데 정산서 발송 근거 없음(돈이 걸려 자동 완료하지 않음)
    const sm = db.records.filter(r => r.status !== '완료' && r.status !== '보류' && isImp(r) && settleMode(r) !== 'monthly' && stageOf(r).customs && stageOf(r).customs <= cut && !stageOf(r).settle);
    if(sm.length) g.push({k:'stlmiss', s:'정산서 미발송', title:'통관 30일 지남 — 정산서 발송 근거 없음', why:'정산서 메일(PDF)·정산서 폴더 파일이 오면 저절로 빠지고 자동 완료됩니다. 다른 경로로 보냈으면 기록에서 청구 완료를 표시하세요',
      rows:sm.map(r => ({key:'stlm:' + r.id, t1:`${r.caseNo || ''} ${r.title}`.trim(), t2:`${clientName(r.clientId)} · 통관 ${stageOf(r).customs} · ${daysLeft(stageOf(r).customs) * -1}일 지남`, lvl:'chk', acts:BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('stlm:' + r.id)}))});
  }
  { const ld = db.records.filter(r => isExp(r) && r.status !== '보류' && (r.deadlines || []).some(d => d.kind === '수출물품 적재기한' && !d.done && daysLeft(d.due) <= 5));   // 12/20 ②: 완료한 수출 건 포함
    if(ld.length) g.push({k:'loaddue', s:'적재기한', title:'수출 적재기한 임박·지남 — 선적완료 전', why:'수출신고수리일부터 30일 안에 적재해야 합니다(관세법 제251조, 넘기면 수리가 취소될 수 있음). UNI-PASS 선적완료가 확인되면 저절로 빠집니다. 늦어지면 적재기간 연장을 신청하세요',
      rows:ld.map(r => { const d = r.deadlines.find(x => x.kind === '수출물품 적재기한' && !x.done), n = daysLeft(d.due);
        return {key:'ld:' + r.id, t1:`${r.caseNo || ''} ${r.title}`.trim(), t2:`${clientName(r.clientId)} · 적재기한 ${d.due} (${n < 0 ? -n + '일 지남' : 'D-' + n})${r.status === '완료' ? ' · 업무는 완료' : ''}`, lvl:n < 0 ? 'act' : 'chk',
          acts:BTN.ok(`data-dl-done="${esc(r.id)}|${esc(d.id)}"`, '선적 확인함') + BTN.link(`data-edit-rec="${esc(r.id)}"`, '기록 열기') + BTN.later('ld:' + r.id)}; })});
  }
  if(typeof reconRows === 'function'){ const rc = reconRows(); if(rc.length) g.push({k:'recon', s:'누락 대조', title:'누락 대조 — 등록 안 된 신고·근거 없이 완료한 건', why:'메일·필증·정산서·납부 자료와 기록을 맞춰 본 결과입니다. 기록이 생기거나 근거가 들어오면 저절로 빠집니다. 진행 중 건은 종결 대기·정산서 미발송 묶음에서 봅니다.', rows:rc}); }   // 12/20 P1
  if(typeof settleCheckGroups === 'function') settleCheckGroups(g);   // 11/19 정산서
  { const al = openAlerts().filter(a => a.kind !== 'ledger').sort((a, b) => String(b.at).localeCompare(String(a.at)));   // 11/20: '확인 알림' 화면을 확인함으로 합침(법령·요건·관세율·업체 정보 등)
    if(al.length) g.push({k:'alerts', s:'알림', title:'확인 알림 — 법령·요건·관세율·업체 정보 변경', why:'공공데이터·자동 처리에서 바뀐 점입니다. 자세한 내용·지난 알림은 ‘알림 화면’에서', rows:al.map(a => ({key:'alert:' + a.id, t1:`[${(typeof EXT_NAMES !== 'undefined' && EXT_NAMES[a.kind]) || a.kind}] ${a.title}`, t2:String(a.text || '').split('\n')[0].slice(0, 160), lvl:'chk',
      acts:alertTargetHTML(a) + BTN.ok(`data-alert-done="${esc(a.id)}"`, '확인함') + BTN.link('data-go="alerts"', '알림 화면') + BTN.later('alert:' + a.id)}))}); }
  const rf = runFails();
  if(rf.length) g.push({k:'run', s:'수집 실패', title:'수집 실패', why:'자동 수집·확인이 실패하고 있습니다', rows:rf.map(x => ({key:'run:' + x.label, t1:x.label, t2:`${x.s.fail ? kstT(x.s.fail) + ' · ' : ''}${x.s.err}`, lvl:'act', acts:`<button class="mini" data-go="status">수집 상태</button>`}))});
  const L = db.checkLater || {}, td = today();                             // '나중에' 날짜가 남은 행은 빼서 later로
  g.forEach(x => { x.rows = x.rows.filter(r => { const l = L[r.key]; if(l && l.until > td){ later.push({...r, grp:x.s, until:l.until}); return false; } return true; }); });
  const out = g.filter(x => x.rows.length);
  out.later = later;
  return out;
}
let checkMemo = {stamp:'', n:0};
function checkCount(){                                                     // 메뉴 숫자용 — 데이터·메일·수집 기록이 바뀔 때만 다시 셈
  const stamp = [db.meta.updatedAt || '', today(), mailCache ? mailCache.length : -1, (db.mailSeen || []).length, (db.collectPending || []).length, (db.alerts || []).length, JSON.stringify(runStat), mailCollectorAt, typeof sync !== 'undefined' ? sync.state : ''].join('|');
  if(checkMemo.stamp === stamp) return checkMemo.n;
  let n = 0; try{ n = checkGroups().reduce((s, x) => s + x.rows.length, 0); }catch(e){}
  checkMemo = {stamp, n}; return n;
}
/* '나중에·제외' 탭: 날짜까지 숨긴 것 + 업무 아님으로 뺀 메일·자료 — 복구 가능 */
function checkOffRows(g){
  const rows = (g.later || []).map(r => ({t1:r.t1, t2:`${r.grp} · ${r.until}까지 숨김`, lvl:'ref', acts:`<button class="mini" data-chk-unlater="${esc(r.key)}">지금 보기</button>`}));
  if(mailCache){
    const ig = new Set(db.mailIgnored || []);
    threadsOf(mailCache.filter(m => ig.has(m.id))).forEach(t => rows.push({t1:t.last.subject || '(제목 없음)', t2:`업무 아님(메일) · ${t.ms.length}통 · ${String(t.last.date || '').slice(0, 10)}`, lvl:'ref', acts:`<button class="mini" data-mail-unignore="${esc(t.key)}">복구</button>`}));
  }
  (db.intakeUndone || []).slice().reverse().filter(x => x.at >= addPeriod(today(), -90, 'd')).forEach(x => rows.push({t1:x.title || '(제목 없음)', t2:`접수 취소 · ${clientName(x.clientId) || '업체 미지정'} · 메일 ${x.mails.length}통 · ${String(x.at).slice(0, 10)}${x.by ? ' · ' + accountName(x.by) : ''}`, lvl:'ref', acts:`<button class="mini" data-intake-redo="${esc(x.id)}" title="메일을 접수 전으로 돌려 확인함 ‘미연결 메일’에 다시 올립니다">접수 전으로</button>`}));   // 12/09
  (db.collectDropped || []).slice().reverse().forEach(x => rows.push({t1:x.name, t2:`업무 아님(자료) · ${String(x.droppedAt || '').slice(0, 10)}${x.droppedBy ? ' · ' + x.droppedBy : ''}`, lvl:'ref', acts:`<button class="mini" data-pend-undrop="${esc(x.id)}|${esc(x.declNo || '')}">복구</button>`}));
  return rows;
}
function viewCheck(){
  const g = checkGroups(), n = g.reduce((s, x) => s + x.rows.length, 0), off = checkOffRows(g);
  const tabs = [...g.map(x => ({k:x.k, s:x.s, n:x.rows.length, act:x.rows.some(r => r.lvl === 'act')})), ...(off.length ? [{k:'off', s:'나중에·제외', n:off.length}] : [])];
  if(!tabs.some(t => t.k === checkTab)){ checkTab = (tabs.find(t => t.act) || tabs[0] || {}).k || ''; checkPage = 0; }
  /* 11/20: 종류(약 20가지)를 4묶음 + 나중에·제외로 — 묶음 안에 종류가 둘 이상이면 아래 줄에 작은 탭 */
  const bund = [...CHK_BUNDLES.map(([b, l]) => ({b, l, ts:tabs.filter(t => t.k !== 'off' && chkBundleOf(t.k) === b)})), {b:'off', l:'나중에·제외', ts:tabs.filter(t => t.k === 'off')}].filter(x => x.ts.length);
  const curB = chkBundleOf(checkTab), inB = (bund.find(x => x.b === curB) || {ts:[]}).ts;
  const bTab = x => { const n = x.ts.reduce((a, t) => a + t.n, 0), act = x.ts.some(t => t.act), first = (x.ts.find(t => t.k === checkTab) || x.ts.find(t => t.act) || x.ts[0]).k;
    return `<button class="tab${x.b === curB ? ' on' : ''}${act ? ' act' : ''}" data-chk-tab="${first}">${esc(x.l)} <span class="cnt">${n}</span></button>`; };
  const subTabs = inB.length > 1 ? `<div class="tabs chk-sub" role="tablist">${inB.map(t => `<button class="tab sm${t.k === checkTab ? ' on' : ''}${t.act ? ' act' : ''}" data-chk-tab="${t.k}">${esc(t.s)} <span class="cnt">${t.n}</span></button>`).join('')}</div>` : '';
  const cur = checkTab === 'off' ? {k:'off', title:'나중에 볼 것 · 업무 아님으로 뺀 것', why:'복구하면 원래 목록으로 돌아갑니다', rows:off} : g.find(x => x.k === checkTab);
  const row = x => `<div class="todo lv-${x.lvl}"><div class="t-main"><strong>${esc(x.t1)}</strong><span class="hint">${esc(x.t2)}</span></div><div class="t-act">${x.acts}</div></div>`;
  const pages = cur ? Math.max(1, Math.ceil(cur.rows.length / CHK_PAGE)) : 1;
  if(checkPage >= pages) checkPage = pages - 1;
  const pager = pages > 1 ? `<div class="pager"><button class="mini" data-chk-page="${checkPage - 1}"${checkPage ? '' : ' disabled'}>‹ 이전</button><span>${checkPage + 1} / ${pages} 쪽 · ${cur.rows.length}건</span><button class="mini" data-chk-page="${checkPage + 1}"${checkPage < pages - 1 ? '' : ' disabled'}>다음 ›</button></div>` : '';
  return `<header class="client-head"><div><h2>확인함 <span class="cnt">${n}건</span></h2><p class="client-meta">자동으로 정하지 못한 것만 모았습니다. <b>확정</b> = 보고 반영 · <b>연결 변경</b> = 기록·업체 바꿈 · <b>나중에</b> = 날짜까지 숨김 · <b>업무 아님</b> = 빼되 복구 가능${mailCache ? '' : ' (메일을 불러오는 중이면 메일 항목은 잠시 뒤 보입니다)'}</p></div></header>
    ${bund.length ? `<div class="tabs chk-tabs" role="tablist">${bund.map(bTab).join('')}</div>${subTabs}` : ''}
    ${cur ? `<section class="chk-grp"><div class="sec-head"><h3>${esc(cur.title)}</h3><span class="hint">${esc(cur.why)}</span></div>${cur.rows.slice(checkPage * CHK_PAGE, (checkPage + 1) * CHK_PAGE).map(row).join('')}${pager}</section>` : '<p class="empty">확인할 것이 없습니다.</p>'}`;
}
function openCheckLater(key){
  openDialog({title:'나중에 확인', saveLabel:'숨기기',
    body:`<p class="hint">정한 날짜가 되면 확인함에 다시 나타납니다. 그 전에는 ‘나중에·제외’ 탭에서 볼 수 있습니다.</p>
      <label>다시 볼 날짜<input type="date" name="until" value="${addPeriod(today(), 3, 'd')}" min="${addPeriod(today(), 1, 'd')}"></label>
      <div class="pick-bar">${[[1, '내일'], [3, '3일 뒤'], [7, '다음 주']].map(([n, l]) => `<button type="button" class="mini" data-d="${addPeriod(today(), n, 'd')}">${l}</button>`).join('')}</div>
      <label>메모 (선택)<input name="note" placeholder="예: 고객 회신 기다림"></label>`,
    onSave(fd){ const u = String(fd.get('until') || ''); if(!u || u <= today()) return false;
      db.checkLater = db.checkLater || {}; db.checkLater[key] = {until:u, note:String(fd.get('note') || ''), at:nowIso(), by:me ? me.id : ''};
      Object.keys(db.checkLater).forEach(k => { if(db.checkLater[k].until < addPeriod(today(), -30, 'd')) delete db.checkLater[k]; });   // 지난 것 정리
      toast(`${u}까지 숨깁니다.`); },
    onOpen(f){ f.querySelectorAll('[data-d]').forEach(b => { b.onclick = () => { f.until.value = b.dataset.d; }; }); }});
}

/* ---- B/L 조회 (케이스 안에서) ---- */
async function openBlDialog(bl){
  openDialog({title:`B/L 조회 — ${bl}`, saveLabel:'닫기', body:'<div data-x="blRes"><p class="hint">UNI-PASS 조회 중…</p></div>', onSave(){ return true; }});
  const el = document.querySelector('#dlg [data-x="blRes"]');
  try{ const j = await collectApi({bl:String(bl).toUpperCase(), blType:'M', year:new Date().getFullYear()}); if(el) el.innerHTML = blResultHTML(j); }
  catch(e){ if(el) el.innerHTML = `<p class="msg">${esc(e.message)}</p>`; }
}
function caseToolLinks(r){
  return `${r.bl ? `<button class="linkish" data-case-bl="${esc(r.bl)}">B/L 조회</button>` : ''}<button class="linkish" data-letter data-client="${esc(r.clientId)}">사유서</button>`;
}

/* ---- 화면 그리기에 끼우기 ---- */
const NAV_VIEWS = {check:() => viewCheck(), status:() => viewStatus(), tools:() => viewTools(), library:() => viewLibrary(), rates:() => viewRates(), weekly:() => viewWeekly(), calendar:() => viewCalendar()};   // 12/09 자료실·요율표   // 11/20: 나중에 덮어쓴 viewStatus(모든 PC·자동 처리 PC)도 보이게 — 예전엔 처음 함수가 고정돼 '모든 PC' 칸이 안 나왔음
const renderViewBase4 = renderView;
renderView = function(){
  const v = $('#view');
  if(NAV_VIEWS[route.name]){ hlRe = null; const vs = viewState(v), y = window.scrollY; v.innerHTML = NAV_VIEWS[route.name](); restoreView(v, vs); if(Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y); }   // 11/15 b ⑤: 확인함·수집 상태도 위치·선택값 보존
  else renderViewBase4();
  const tabs = navTabsHTML();
  if(tabs) v.insertAdjacentHTML('afterbegin', tabs);
};
const sideActiveBase4 = sideActive;
sideActive = function(){
  sideActiveBase4();
  const n = navOf(route.name);
  document.querySelectorAll('.side-link[data-go]').forEach(b => b.classList.toggle('on', !!n && b.dataset.go === n.go));
};
const renderSidebarNowBase4 = renderSidebarNow;
renderSidebarNow = function(){
  renderSidebarNowBase4();
  const ck = checkCount(), cc = $('#cntCheck'); if(cc){ cc.textContent = ck ? `확인 ${ck}` : ''; cc.classList.toggle('warn', ck > 0); }
  const rf = runFails().length, ca = $('#cntAdmin'); if(ca){ ca.textContent = rf ? '!' : ''; ca.classList.toggle('warn', rf > 0); ca.title = rf ? `수집 실패 ${rf}건 — 관리 → 수집 상태` : ''; }
};
document.addEventListener('click', e => {
  if(!db || e.target.closest('dialog')) return;
  const b = e.target.closest('[data-case-bl],[data-cm-ok],[data-cm-rel],[data-cm-move],[data-run-mail],[data-run-uni]'); if(!b) return;
  const d = b.dataset;
  if('caseBl' in d) openBlDialog(d.caseBl);
  else if('cmOk' in d){                                                 // 12/21: 이 업체(또는 같은 사건)로 직접 확인 — 업체가 바뀌면 다시 판단
    const [id, how] = d.cmOk.split('|'), r = db.records.find(x => x.id === id); if(!r || !r.certMismatch) return;
    const key = r.certMismatch.declNo ? String(r.certMismatch.declNo).split(',')[0].trim() : r.certMismatch.file;
    r.certOk = {...(r.certOk || {}), [key]:{at:today(), by:me ? me.id : '', cid:r.clientId, kind:how === 'case' ? 'case' : 'party'}};
    if(r.certMismatch.kind === 'bundle') r.certMismatch.ok = today();
    addHist(r, `필증 확인 — ${how === 'case' ? '같은 사건 맞음' : '이 업체 맞음'}(직접)`); if(typeof certChk === 'function') certChk(r, {force:true}); r.updatedAt = nowIso(); commit(); toast('확인했습니다.');
  }
  else if('cmRel' in d){                                               // 대행 관계 학습: 수출입·이 업체·역할·주 역할 업체 — 사람이 확정한 것만
    const r = db.records.find(x => x.id === d.cmRel), m = r && r.certMismatch; if(!m || m.kind !== 'agency' || !m.pm || !m.role) return;
    const c = (r.certs || []).find(x => x.file === m.file && (x.declNo || '') === (m.declNo || '')) || {kind:caseCode(r.type)};
    db.certRel = db.certRel || {}; db.certRel[certRelKey(c, r.clientId, m.role, m.pm)] = {at:today(), by:me ? me.id : '', rec:r.id}; db.certRelV = (db.certRelV || 0) + 1;
    addHist(r, `대행 관계 확정: ${clientName(r.clientId)} = 필증 ${m.role}, ${m.prim} ${clientName(m.pm)} — 같은 조합은 다음부터 자동`); certChk(r, {force:true}); r.updatedAt = nowIso(); if(typeof certChkAll === 'function'){ histAutoDepth++; try{ certChkAll(); } finally { histAutoDepth--; } } commit();
    const n = db.records.filter(x => x.certMismatch && !x.certMismatch.ok).length; toast(`대행 관계를 기억했습니다. 남은 필증 확인 ${n}건.`);
  }
  else if('cmMove' in d){
    const r = db.records.find(x => x.id === d.cmMove), m = r && r.certMismatch, to = m && db.clients.find(c => c.id === m.pm); if(!to) return;
    if(!confirm(`이 기록을 ${to.name}(으)로 옮길까요? 의뢰처·청구처·담당자·이력은 그대로 둡니다.`)) return;
    certMoveRec(r, to, `필증 ${m.prim || ''} ${to.name}(직접)`, false); certChk(r, {force:true}); commit(); toast(`${to.name}(으)로 옮겼습니다.`);
  }
  else if('runMail' in d) loadMail(true);
  else if('runUni' in d){ toast('UNI-PASS로 진행 중 수입·수출 건을 확인합니다…'); refreshCustoms(true).then(() => { renderView(); toast('UNI-PASS 확인을 마쳤습니다.'); }); }
});
/* 11/20: ⑤ 관리에 '!'(수집 실패)가 있으면 메뉴를 눌렀을 때 바로 수집 상태로 */
document.addEventListener('click', e => {
  const b = db && e.target.closest('.side-link[data-go="weekly"]'); if(!b || !runFails().length) return;
  e.stopImmediatePropagation(); e.preventDefault(); $('#q').value = ''; go('status');
}, true);

/* ---------- 12/20 P1 수집 장애 감지 ----------
   수집기 정상 실행 시각(서버 COLLECTOR_AT)과 마지막 메일 도착을 따로 본다. 실행이 30분 넘게 없으면 5분마다 메일 목록을 다시 받아 재점검,
   60분이 넘으면 관리자에게 확인함 '수집 장애'. 서버가 남긴 끊긴 구간(30분 초과)은 복구 뒤 그 구간에 도착한 메일이 모두 색인됐는지 대조 */
function collectorLagNowH(){ if(!mailCollectorAt) return null; const t = new Date(String(mailCollectorAt).slice(0, 16) + ':00+09:00').getTime(); return isNaN(t) ? null : (Date.now() - t) / 3600e3; }
const kstMs = s => new Date(String(s || '').slice(0, 16) + ':00+09:00').getTime();
function collGapInfo(g){
  const a = kstMs(g.from), b = kstMs(g.to), ms = (mailCache || []).filter(m => { const t = kstMs(m.date); return t > a && t <= b; });
  const late = ms.map(m => (kstMs(m.collectedAt) - kstMs(m.date)) / 3600e3).filter(x => !isNaN(x)), wd = new Date(a + 9 * 3600e3), we = new Date(b + 9 * 3600e3), work = wd.getUTCDay() > 0 && wd.getUTCDay() < 6 && (b - a > 864e5 || (wd.getUTCHours() < 18 && (we.getUTCHours() >= 9 || we.getUTCDate() !== wd.getUTCDate())));   // 평일 근무 시간(09~18시)에 걸친 구간
  const inCache = a >= Date.now() - 59 * 864e5;                                  // 메일 목록은 최근 60일
  return {n:ms.length, maxLate:late.length ? Math.max(...late) : 0, sus:inCache && !ms.length && g.min >= 120 && work, checkable:inCache};
}
function collGapHTML(){
  const gs = (mailCollectorGaps || []).slice(-10).reverse(); if(!gs.length) return '';
  return `<section class="items"><div class="sec-head"><h3>수집기가 멈췄던 구간 <span class="cnt">${gs.length}</span></h3></div><table class="grid"><thead><tr><th>멈춘 때</th><th>다시 돈 때</th><th class="num">분</th><th>구간 메일 대조</th></tr></thead><tbody>
    ${gs.map(g => { const x = collGapInfo(g); return `<tr${x.sus ? ' class="bad-row"' : ''}><td>${esc(String(g.from).slice(5, 16).replace('T', ' '))}</td><td>${esc(String(g.to).slice(5, 16).replace('T', ' '))}</td><td class="num">${g.min}</td><td class="hint">${!x.checkable ? '메일 목록(60일) 밖' : x.n ? `도착 ${x.n}통 — 복구 뒤 모두 색인됨(최대 ${x.maxLate.toFixed(1)}시간 늦게)` : x.sus ? '<b class="bad">근무 시간 2시간 넘게 도착 메일 0통 — 한비로 메일함과 대조</b>' : '도착 메일 없음'}</td></tr>`; }).join('')}</tbody></table>
    <p class="hint">수집기가 다시 돌면 그동안 온 메일을 이어서 가져옵니다(처리 기록 기준). 메일함과 개수가 다르면 수집기 PC의 collector.log를 확인하세요.</p></section>`;
}
setInterval(() => {                                                        // 30분 넘게 실행 기록이 없으면 5분마다 다시 받아 확인(메일 목록만 — 자동 처리는 원래 주기)
  if(!db || !mailCollectorAt || typeof loadMail !== 'function' || mailLoading) return;
  const lag = collectorLagNowH(); if(lag > 0.5 && Date.now() - (mailLoadedAt || 0) > 5 * 60e3) loadMail(false).catch(() => {});
}, 60e3);
{ const base = checkGroups; checkGroups = function(...a){ const g = base.apply(this, a); if(!db || !isAdmin() || !Array.isArray(g)) return g;
  const lag = collectorLagNowH(), rows = [];
  if(mailCollectorAt && lag > 1) rows.push({key:'coll:down:' + String(mailCollectorAt).slice(0, 13), t1:`메일 수집기 ${lag >= 24 ? Math.floor(lag / 24) + '일' : Math.floor(lag) + '시간'} 넘게 실행 기록 없음`, t2:`마지막 실행 ${String(mailCollectorAt).slice(5, 16).replace('T', ' ')} — 수집기 PC가 켜져 있는지, 작업 스케줄러·collector.log 확인`, lvl:'act', acts:BTN.link('data-go="status"', '수집 상태')});
  (mailCollectorGaps || []).filter(x => String(x.to).slice(0, 10) >= addPeriod(today(), -7, 'd')).forEach(x => { const i = collGapInfo(x); if(i.sus) rows.push({key:'coll:gap:' + x.from, t1:`수집기 ${x.min}분 멈춤 ${String(x.from).slice(5, 16).replace('T', ' ')} ~ ${String(x.to).slice(11, 16)}`, t2:'근무 시간인데 그 구간 도착 메일 0통 — 한비로 메일함과 대조', lvl:'chk', acts:BTN.link('data-go="status"', '수집 상태') + BTN.later('coll:gap:' + x.from)}); });
  if(db.settings.certSrvOld === today()){ const n = db.records.filter(r => r.certAgainRole).length;   // 12/28 ② 서버가 필증 역할을 못 읽음
    rows.push({key:'coll:certsrv:' + today(), t1:`Apps Script 예전 판 — 필증 역할(수입자·납세의무자 등) 읽기 안 됨`, t2:`다시 읽기 대기 ${n}건 · gs-deploy\\배포.bat로 새 판 배포 → 다음 날 저절로 다시 읽음`, lvl:'act', acts:BTN.later('coll:certsrv:' + today())}); }
  { const p = typeof autoPcInfo === 'function' ? autoPcInfo() : null, a = typeof autoPcSet === 'function' ? autoPcSet() : '', pv = p && p.stat && p.stat.ver && p.stat.ver.ok;   // 12/28 ② 자동 처리 PC 판
    if(a && a !== pcId() && pv && APP_VER && pv < APP_VER) rows.push({key:'coll:autover:' + pv, t1:`자동 처리 PC가 예전 판(${pv}) — 이 PC는 ${APP_VER}`, t2:`${(p && p.name) || ''} PC에서 Workspace 창을 Ctrl+F5로 새로 고쳐야 새 자동 판단(필증 재판단 등)이 돕니다`, lvl:'act', acts:BTN.later('coll:autover:' + pv)}); }
  if(rows.length) g.unshift({k:'collector', s:'수집 장애', title:'메일 수집기 장애·누락 구간', why:'수집기 실행 기록(서버 기준)으로 판단합니다. 다시 돌면 저절로 빠집니다.', rows});
  return g; }; }
