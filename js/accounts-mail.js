'use strict';
/* ---------- 계정 관리 ---------- */
function viewAccounts(){
  if(!me || me.role !== 'admin') return '<h2>계정 관리</h2><p class="empty">관리자만 볼 수 있습니다.</p>';
  return `<header class="client-head"><div><h2>계정 관리</h2><p class="client-meta">계정마다 자기 아이디와 비밀번호로 같은 Workspace에 로그인합니다.</p></div>
      <div class="client-act"><button class="primary" data-acct-new>계정 추가</button></div></header>
    <div class="narrow table-wrap"><table class="grid"><thead><tr><th>아이디</th><th>이름</th><th>권한</th><th>업무 메일·별칭 <span class="hint">주간 업무일지·담당 자동 지정의 직원 판정</span></th><th></th></tr></thead><tbody>
      ${accounts.map(a => `<tr><td>${esc(a.id)}${a.id === me.id ? ' <span class="hint">(나)</span>' : ''}</td><td>${esc(a.name)}</td><td>${a.role === 'admin' ? '관리자' : '일반'}</td><td><input class="staff-in" data-staff-in="${esc(a.id)}" value="${esc(((db.settings.staffMail || {})[a.id]) || '')}" placeholder="예: name@회사도메인, 별칭"> <button class="mini" data-staff-save="${esc(a.id)}">저장</button></td><td><button class="mini" data-acct-edit="${esc(a.id)}">수정</button></td></tr>`).join('')}
    </tbody></table>
    <p class="hint">업무 메일: 그 직원이 실제로 보내는 주소(쉼표로 여러 개). 별칭: 주소 @ 앞부분. 이름은 표시 이름이 한 사람과만 맞을 때 씁니다. 공용 주소로 보낸 메일은 표시 이름·본문 첫머리 이름이 한 사람일 때만 셉니다.</p>
    <p class="narrow">공용 주소 앞부분 <span class="hint">(직원 판정 안 함, 기본 customs·bsgc·info·admin·office)</span> <input class="staff-in" data-shared-in value="${esc(db.settings.sharedMail || '')}" placeholder="추가할 것만, 쉼표로"> <button class="mini" data-shared-save>저장</button></p></div>
    <p class="hint narrow">계정을 추가·수정·삭제하면 Drive 자동 저장으로 다른 PC에 반영됩니다(자동 저장을 쓰지 않으면 암호화 파일을 새로 받아 Drive에 저장하세요). 계정을 지워도 그 전에 받아 둔 파일은 그 계정으로 열리므로, 퇴사자 계정을 지울 때는 Drive 공유와 이전 버전도 함께 정리하세요.</p>
    ${pcLinkSectionHTML()}
    ${typeof pubScanHTML === 'function' ? pubScanHTML() : ''}`;
}
/* ---------- PC 연결: 1회용 연결 코드와 직원별 토큰 (11/11) ----------
   관리자가 계정마다 6자리 코드를 만들면(10분, 한 번만) 직원은 첫 화면에서 그 코드로 연결해 그 PC 전용 토큰을 받는다.
   연결 링크(#pair=웹 앱 주소)는 비밀이 아니므로 메신저로 보내도 되고, 코드만 말로 불러 준다. 토큰 원문은 화면에 나오지 않는다. */
let pcLink = {list:null, err:'', who:null, code:null, busy:false};
function pairLinkUrl(){ const ep = (db.settings.mail || {}).endpoint || ''; return location.origin + location.pathname + '#pair=' + btoa(unescape(encodeURIComponent(ep))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function pcLinkLoad(){
  const cfg = syncCfg(); if(!cfg){ pcLink.err = 'Apps Script 연동이 꺼져 있습니다.'; return; }
  try{
    const w = await syncPost(cfg, {op:'whoami'}); pcLink.who = w.ok ? w : null;
    if(w.ok && w.admin){ const j = await syncPost(cfg, {op:'tokens'}); if(!j.ok) throw new Error(j.error || '응답 오류'); pcLink.list = j.items || []; pcLink.err = ''; }
    else pcLink.err = w.ok ? '이 PC는 직원 토큰으로 연결돼 있어 연결 코드를 만들 수 없습니다. 관리자 토큰이 있는 PC에서 하세요.' : (w.error || '');
  }catch(e){ pcLink.err = /알 수 없는 요청/.test(e.message) ? 'Apps Script를 새 버전으로 배포해야 PC 연결을 쓸 수 있습니다.' : e.message; }
  if(route.name === 'accounts') renderView();
}
function pcLinkSectionHTML(){
  if(pcLink.list === null && !pcLink.err && !pcLink.busy){ pcLink.busy = true; setTimeout(() => pcLinkLoad().finally(() => { pcLink.busy = false; }), 30); }
  const w = pcLink.who, c = pcLink.code, left = c ? Math.max(0, Math.round((c.until - Date.now()) / 60000)) : 0;
  const rows = (pcLink.list || []).map(t => `<tr class="${t.off ? 'q-hide' : ''}"><td>${esc(t.name || t.sid)} <span class="hint">${esc(t.sid)}</span>${t.admin ? ' <span class="tag">관리자</span>' : ''}</td><td>${esc(t.label || '')}</td><td>${esc(String(t.at || '').replace('T', ' '))}</td><td>${esc(String(t.last || '').replace('T', ' ') || '-')}</td><td>${t.off ? '끊김' : '사용 중'}</td><td>${t.off ? '' : `<button class="mini" data-pc-revoke="${esc(t.id)}">끊기</button>`}</td></tr>`).join('');
  return `<section class="items narrow"><div class="sec-head"><h3>PC 연결 (직원별 토큰)</h3><button class="mini" data-pc-reload>새로고침</button></div>
    <p class="hint">직원 PC·휴대폰을 처음 연결할 때: ① 아래에서 그 직원의 ‘연결 코드 만들기’ → ② ‘연결 링크 복사’로 링크를 보내거나(링크만으로는 열리지 않음) 그 PC에서 Workspace 첫 화면의 ‘서버 주소로 연결’을 엽니다 → ③ 6자리 코드는 말로 불러 주거나 직접 입력합니다. 코드는 10분 동안 한 번만 쓰이고, 그 PC 전용 토큰이 발급됩니다. 퇴사·분실 때는 그 PC만 ‘끊기’ 합니다.</p>
    ${w ? `<p class="hint">이 PC: ${w.master ? '공용(관리자) 토큰' : `직원 토큰 — ${esc(w.name || w.sid)}${w.admin ? ' (관리자)' : ''}`}</p>` : ''}
    ${pcLink.err ? `<p class="msg">${esc(pcLink.err)}</p>` : ''}
    ${c && left > 0 ? `<div class="pc-code"><div>연결 코드 <strong>${esc(c.code.slice(0, 3))} ${esc(c.code.slice(3))}</strong></div><div class="hint">${esc(c.name)}(${esc(c.sid)}) · 약 ${left}분 남음 · 한 번만 쓸 수 있음</div><button class="mini" data-pc-copylink>연결 링크 복사</button> <button class="mini" data-pc-hide>코드 숨기기</button></div>` : ''}
    ${w && w.admin ? `<div class="table-wrap"><table class="grid"><thead><tr><th>계정</th><th></th></tr></thead><tbody>${accounts.map(a => `<tr><td>${esc(a.name)} <span class="hint">${esc(a.id)}${a.role === 'admin' ? ' · 관리자' : ''}</span></td><td><button class="mini strong" data-pc-pair="${esc(a.id)}">연결 코드 만들기</button></td></tr>`).join('')}</tbody></table></div>
      <h4 class="sub">연결된 PC</h4>${rows ? `<div class="table-wrap"><table class="grid"><thead><tr><th>계정</th><th>PC 이름</th><th>연결</th><th>마지막 사용</th><th>상태</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">아직 연결 코드로 연결한 PC가 없습니다.</p>'}
      <details class="more fold"><summary>공용 토큰 정리 (테스트 주간 뒤 한 번)</summary><ol class="hint">
        <li>직원 PC마다 연결 코드로 다시 연결합니다(잠그기 → 첫 화면 ‘서버 주소로 연결’ → 코드 입력). 위 목록에 모두 보이는지 확인합니다.</li>
        <li>Apps Script 편집기에서 <code>resetToken</code>을 실행해 공용 토큰을 바꿉니다(실행 기록에 새 토큰이 나옴).</li>
        <li>관리자 PC: 데이터 → ‘이 PC의 토큰’에 새 토큰을 넣습니다. 사무실 PC 메일 수집기: <code>python bsgc_mail_collector.py --setup</code>으로 새 토큰을 넣습니다.</li>
        <li>예전 공용 토큰을 아는 PC는 이제 연결되지 않습니다. 직원 토큰은 그대로입니다.</li></ol></details>` : ''}
  </section>`;
}
document.addEventListener('click', async e => {
  if(typeof db === 'undefined' || !db) return;
  const b = e.target.closest('[data-pc-pair],[data-pc-revoke],[data-pc-reload],[data-pc-copylink],[data-pc-hide]'); if(!b) return;
  const d = b.dataset, cfg = syncCfg();
  if('pcReload' in d){ pcLink.list = null; pcLink.err = ''; renderView(); return; }
  if('pcHide' in d){ pcLink.code = null; renderView(); return; }
  if('pcCopylink' in d){ try{ await navigator.clipboard.writeText(pairLinkUrl()); toast('연결 링크를 복사했습니다. 링크만으로는 열리지 않고, 코드는 따로 불러 주세요.'); }catch{ prompt('연결 링크', pairLinkUrl()); } return; }
  if(!cfg){ toast('Apps Script 연동이 꺼져 있습니다.'); return; }
  if('pcPair' in d){
    const a = accounts.find(x => x.id === d.pcPair); if(!a) return;
    try{ const j = await syncPost(cfg, {op:'pair', sid:a.id, name:a.name, admin:a.role === 'admin'}); if(!j.ok) throw new Error(j.error || '응답 오류');
      pcLink.code = {code:j.code, sid:a.id, name:a.name, until:Date.now() + (j.ttl || 600) * 1000}; renderView();
      setTimeout(() => { if(pcLink.code && Date.now() > pcLink.code.until){ pcLink.code = null; if(route.name === 'accounts') renderView(); } }, (j.ttl || 600) * 1000 + 500);
    }catch(err){ toast('연결 코드를 만들지 못했습니다: ' + err.message); }
  }
  if('pcRevoke' in d){
    const t = (pcLink.list || []).find(x => x.id === d.pcRevoke);
    if(!t || !confirm(`${t.name || t.sid}의 ‘${t.label || 'PC'}’ 연결을 끊을까요? 그 PC는 다음 요청부터 Workspace에 연결되지 않습니다.`)) return;
    try{ const j = await syncPost(cfg, {op:'revoke', id:t.id}); if(!j.ok) throw new Error(j.error || '응답 오류'); pcLink.list = j.items || pcLink.list; renderView(); toast('연결을 끊었습니다.'); }
    catch(err){ toast('끊지 못했습니다: ' + err.message); }
  }
});
function openAccount(a){
  const isNew = !a;
  openDialog({
    title: isNew ? '계정 추가' : '계정 수정',
    body: `<div class="row2"><label>아이디 (영문·숫자)<input name="id" value="${esc(a ? a.id : '')}" ${isNew ? 'required' : 'readonly'}></label><label>이름<input name="name" required value="${esc(a ? a.name : '')}"></label></div>
      <label>권한<select name="role">${opts([['member','일반'],['admin','관리자']], a ? a.role : 'member')}</select></label>
      <div class="row2"><label>${isNew ? '처음 비밀번호 (10자 이상)' : '새 비밀번호 (비우면 유지)'}<input type="password" name="pw" autocomplete="new-password"></label><label>비밀번호 확인<input type="password" name="pw2" autocomplete="new-password"></label></div>
      <p class="hint">처음 비밀번호는 본인에게 따로 전하고, 첫 로그인 뒤 데이터 메뉴의 ‘내 비밀번호 변경’에서 바꾸게 하세요.</p>`,
    onSave(fd){
      const id = fd.get('id').trim(), name = fd.get('name').trim(), role = fd.get('role'), pw = fd.get('pw'), pw2 = fd.get('pw2');
      const admins = accounts.filter(x => x.role === 'admin').length;
      if(isNew){
        if(!/^[A-Za-z0-9._-]{3,20}$/.test(id)){toast('아이디는 영문·숫자 3~20자로 정하세요.'); return false;}
        if(accounts.some(x => x.id.toLowerCase() === id.toLowerCase())){toast('이미 있는 아이디입니다.'); return false;}
        if(pw.length < 10){toast('처음 비밀번호는 10자 이상이어야 합니다.'); return false;}
      } else if(a.role === 'admin' && role !== 'admin' && admins < 2){toast('관리자가 한 명은 있어야 합니다.'); return false;}
      if(pw && pw.length < 10){toast('비밀번호는 10자 이상이어야 합니다.'); return false;}
      if(pw !== pw2){toast('두 비밀번호가 다릅니다.'); return false;}
      (async () => {
        if(isNew) accounts = [...accounts, await wrapFor(id, name, role, pw)];
        else {
          const w = pw ? await wrapFor(a.id, name, role, pw) : {...a, name, role};
          accounts = accounts.map(x => x.id === a.id ? w : x);
          if(a.id === me.id) me = {...me, name, role};
        }
        $('#dlg').close(); commit();
        toast(isNew ? `계정 ‘${id}’를 만들었습니다.${saveTip()}` : '계정을 수정했습니다.');
      })();
      return false;
    },
    onDelete: isNew || a.id === me.id ? null : () => {
      if(a.role === 'admin' && accounts.filter(x => x.role === 'admin').length < 2){toast('관리자가 한 명은 있어야 합니다.'); return false;}
      if(!confirm(`계정 ‘${a.id}’를 삭제할까요?`)) return false;
      accounts = accounts.filter(x => x.id !== a.id); toast('계정을 삭제했습니다.' + saveTip());
    }
  });
}

function viewCommon(){
  const ps = db.procedures.filter(p => !p.clientId).sort((a,b) => typeOrder(a.type) - typeOrder(b.type));
  return `<header class="client-head">
      <div><h2>공통 절차</h2><p class="client-meta">모든 업체에 적용하는 기본 처리 순서입니다. 업체 화면에서 업무 유형을 고르면 함께 보입니다.</p></div>
      <div class="client-act"><button class="primary" data-new-proc data-client="">공통 절차 추가</button></div>
    </header>
    <div class="narrow">${ps.length ? ps.map(p => procHTML(p)).join('') : '<p class="empty">아직 공통 절차가 없습니다.</p>'}</div>`;
}

function viewSearch(){
  const q = $('#q').value.trim();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  hlRe = new RegExp('(' + terms.map(t => esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  const sq = x => x.replace(/[\s\-\/.]/g, '');
  const has = s => { const s2 = sq(s); return terms.every(t => s.includes(t) || s2.includes(sq(t))); };
  const tOk = x => !sOpt.type || x.type === sOpt.type;
  const narrowed = sOpt.special || sOpt.type;
  const cl = narrowed ? [] : sortedClients().filter(c => has(hay(c.name, c.bizNo, c.industry, c.contact, c.notes, c.keyword)));
  const its = narrowed ? [] : db.items.filter(i => has(hay(i.name, i.hs, (i.hs||'').replace(/[.\-\s]/g,''), i.tariff, i.reqs, i.agency, i.notes, clientName(i.clientId))));
  const pr = sOpt.special ? [] : db.procedures.filter(p => tOk(p) && has(hay(p.title, p.type, p.steps, p.docs, p.cautions, clientName(p.clientId))));
  const rc = db.records.filter(r => tOk(r) && (!sOpt.special || r.special) && has(hay(r.caseNo, r.title, r.type, r.status, r.refNo, r.bl, r.summary, (r.files || []).map(f => f.name).join(' '), (r.mails || []).map(x => x.subject + ' ' + x.from + ' ' + (x.files || []).join(' ')).join(' '), r.specialNote, r.tags, r.checklist, causesOf(r), clientName(r.clientId), (db.items.find(i => i.id === r.itemId)||{}).name))).sort(byDateDesc);
  const kcs = narrowed ? [] : db.kc.filter(k => has(hay(k.a, k.m, k.no, k.n)));
  const iqs = sOpt.special ? [] : (db.inquiries || []).filter(x => (!sOpt.type || !x.recId || ((db.records.find(r => r.id === x.recId) || {}).type === sOpt.type)) && has(inqHay(x)));
  const total = cl.length + its.length + pr.length + rc.length + kcs.length + iqs.length;
  return `<h2>‘${esc(q)}’ 검색 결과</h2>
    <div class="filters">
      <label class="inline">업무 유형 <select id="sType"><option value="">전체</option>${opts(db.settings.taskTypes, sOpt.type)}</select></label>
      <label class="check"><input type="checkbox" id="sSpecial"${sOpt.special ? ' checked' : ''}> 특이 처리만</label>
      <span class="hint">업체 ${cl.length}곳, 품목 ${its.length}개, 절차 ${pr.length}건, 기록 ${rc.length}건${iqs.length ? `, 세관 질의 ${iqs.length}건` : ''}${kcs.length ? `, KC ${kcs.length}건` : ''}</span>
    </div>
    ${/^[A-Za-z0-9\-]{8,}$/.test(q) ? `<div class="setup"><div class="btn-row"><span>‘${esc(q)}’를 B/L 번호로 UNI-PASS 화물진행정보에서 찾아볼까요?</span><button class="mini strong" data-bl-q="${esc(q)}">UNI-PASS 조회</button></div><div id="blInline"></div></div>` : ''}
    ${total ? '' : '<p class="empty">찾는 내용이 없습니다. 단어를 줄이거나 다른 표현으로 검색해 보세요. 여러 단어는 모두 포함된 결과만 보여 줍니다.</p>'}
    ${cl.length ? `<section class="result-block"><div class="sec-head"><h3>업체</h3></div><div class="chips">${cl.map(c => `<button class="chip" data-go="client" data-id="${esc(c.id)}">${hl(c.name)}</button>`).join('')}</div></section>` : ''}
    ${its.length ? `<section class="result-block"><div class="sec-head"><h3>품목·요건</h3></div><div class="table-wrap"><table class="grid"><thead><tr><th>업체</th><th>품목</th><th>HS 코드</th><th>세율·FTA</th><th>수입요건</th></tr></thead><tbody>
      ${its.map(i => `<tr><td><button class="linkish" data-go="client" data-id="${esc(i.clientId)}">${esc(clientName(i.clientId))}</button></td><td>${hl(i.name)}</td><td class="hs">${hl(i.hs)}</td><td>${hl(i.tariff)}</td><td class="pre">${hl(i.reqs)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
    ${kcs.length ? `<section class="result-block"><div class="sec-head"><h3>KC 인증 목록 <span class="cnt">${kcs.length}건</span></h3></div>${kcTableHTML(kcs, true)}</section>` : ''}
    ${iqs.length ? `<section class="result-block narrow"><div class="sec-head"><h3>세관 질의</h3></div>${iqs.map(inquiryHTML).join('')}</section>` : ''}
    ${pr.length ? `<section class="result-block narrow"><div class="sec-head"><h3>처리 절차</h3></div>${pr.map(p => procHTML(p, {showClient:true})).join('')}</section>` : ''}
    ${rc.length ? `<section class="result-block narrow"><div class="sec-head"><h3>업무 기록</h3></div>${rc.map(r => recordHTML(r, {showClient:true})).join('')}</section>` : ''}`;
}

function monthLabel(ym){const [y,m] = ym.split('-'); return `${y}년 ${Number(m)}월`;}
function shiftMonth(ym, n){const [y,m] = ym.split('-').map(Number); const t = (m-1) + n; return `${y + Math.floor(t/12)}-${String(((t%12)+12)%12 + 1).padStart(2,'0')}`;}
/* 실적 (11/12 e): 완료 기록 중 BSGC-Backup '자료 갱신' 기록은 빼고, 같은 신고번호는 1건 */
function doneIn(ym){return perfDedupe(db.records.filter(r => r.status === '완료' && (r.date || '').startsWith(ym)));}
function viewReport(){
  const mon = rptMonth || today().slice(0,7);
  const done = doneIn(mon).sort(byDateDesc);
  const sp = done.filter(r => r.special).length;
  const fee = done.reduce((s,r) => s + (r.fee || 0), 0);
  const opened = db.records.filter(r => (r.startDate || '').startsWith(mon)).length;
  const dueIn = db.records.flatMap(r => r.deadlines || []).filter(d => d.due.startsWith(mon)).length;
  const byClient = {}, byType = {};
  done.forEach(r => {
    const c = byClient[r.clientId] = byClient[r.clientId] || {n:0, sp:0, fee:0};
    c.n++; if(r.special) c.sp++; c.fee += r.fee || 0;
    byType[r.type] = (byType[r.type] || 0) + 1;
  });
  const months = Array.from({length:12}, (_,i) => shiftMonth(mon, i - 11));
  const counts = months.map(m => doneIn(m).length), max = Math.max(1, ...counts);
  const clientRows = Object.entries(byClient).sort((a,b) => b[1].n - a[1].n);
  const typeRows = Object.entries(byType).sort((a,b) => b[1] - a[1]);
  return `<header class="client-head">
      <div><h2>${monthLabel(mon)} 리포트</h2></div>
      <div class="client-act"><label class="inline">월 선택 <input type="month" id="rptMonth" value="${mon}"></label><button class="ghost" data-csv="${mon}">청구용 CSV 받기</button></div>
    </header>
    <p class="report-lead">이 달 완료 ${done.length}건 가운데 특이 처리가 ${sp}건${done.length ? `(${Math.round(sp / done.length * 100)}%)` : ''}이고, 기록된 대행 수수료 합계는 ${won(fee)}입니다. 같은 달에 새로 접수한 업무는 ${opened}건, 기한이 이 달에 돌아오는 항목은 ${dueIn}건입니다.</p>
    <div class="bars" role="group" aria-label="최근 12개월 완료 건수">
      ${months.map((m,i) => `<button class="bar${m === mon ? ' on' : ''}" data-month="${m}" title="${monthLabel(m)} ${counts[i]}건"><b>${counts[i]}</b><i style="height:${Math.round(counts[i] / max * 100)}%"></i><span>${Number(m.slice(5))}월</span></button>`).join('')}
    </div>
    <div class="two-col">
      <section><div class="sec-head"><h3>업체별</h3></div>
        ${clientRows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>업체</th><th class="num">완료</th><th class="num">특이</th><th class="num">수수료</th></tr></thead><tbody>
          ${clientRows.map(([id,v]) => `<tr><td><button class="linkish" data-go="client" data-id="${esc(id)}">${esc(clientName(id))}</button></td><td class="num">${v.n}</td><td class="num">${v.sp}</td><td class="num">${won(v.fee)}</td></tr>`).join('')}
          <tr><td><strong>합계</strong></td><td class="num"><strong>${done.length}</strong></td><td class="num"><strong>${sp}</strong></td><td class="num"><strong>${won(fee)}</strong></td></tr>
        </tbody></table></div>` : '<p class="empty">이 달에 완료한 기록이 없습니다.</p>'}
      </section>
      <section><div class="sec-head"><h3>업무 유형별</h3></div>
        ${typeRows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>업무 유형</th><th class="num">건수</th></tr></thead><tbody>${typeRows.map(([t,n]) => `<tr><td>${esc(t)}</td><td class="num">${n}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">이 달에 완료한 기록이 없습니다.</p>'}
      </section>
    </div>
    ${(() => {
      const m = {}, perClient = {};
      db.records.filter(r => recDate(r).startsWith(mon)).forEach(r => causesOf(r).forEach(k => { m[k] = (m[k] || 0) + 1; perClient[r.clientId] = (perClient[r.clientId] || 0) + 1; }));
      const rows = Object.entries(m).sort((a,b) => b[1] - a[1]);
      if(!rows.length) return '';
      const top = Object.entries(perClient).sort((a,b) => b[1] - a[1]).slice(0,5);
      return `<div class="two-col"><section><div class="sec-head"><h3>정정·보완 원인</h3></div><div class="table-wrap"><table class="grid"><thead><tr><th>원인</th><th class="num">건수</th></tr></thead><tbody>${rows.map(([k,n]) => `<tr><td>${esc(k)}</td><td class="num">${n}</td></tr>`).join('')}</tbody></table></div></section>
        <section><div class="sec-head"><h3>정정이 많은 업체</h3></div><div class="table-wrap"><table class="grid"><thead><tr><th>업체</th><th class="num">원인 건수</th></tr></thead><tbody>${top.map(([id,n]) => `<tr><td><button class="linkish" data-go="client" data-id="${esc(id)}">${esc(clientName(id))}</button></td><td class="num">${n}</td></tr>`).join('')}</tbody></table></div></section></div>`;
    })()}
    <section class="result-block narrow"><div class="sec-head"><h3>완료 기록 <span class="cnt">${done.length}건</span></h3></div>
      ${done.length ? done.map(r => recordHTML(r, {showClient:true, compact:true})).join('') : '<p class="empty">이 달에 완료한 기록이 없습니다.</p>'}
    </section>`;
}
function exportCsv(mon){
  const rows = doneIn(mon).sort((a,b) => (a.date||'').localeCompare(b.date||''));
  const cell = v => `"${String(v ?? '').replace(/"/g,'""')}"`;
  const head = ['완료일','업체','업무 유형','참조번호','제목','특이 처리','대행 수수료','의뢰처','청구처','청구 상태','수금'];
  const body = rows.map(r => [r.date, clientName(r.clientId), r.type, r.refNo, r.title, r.special ? 'Y' : '', r.fee || '', r.via ? clientName(r.via) : '', r.via ? (r.billTo === 'via' ? clientName(r.via) : r.billTo === 'self' ? clientName(r.clientId) : '미정') : clientName(r.clientId), billState(r).t, (() => { const p = payState(r); return PAY_ST[p.st] + (p.at ? ' ' + p.at : ''); })()].map(cell).join(','));
  download(`BSGC-Workspace-${mon}.csv`, '\uFEFF' + [head.map(cell).join(','), ...body].join('\r\n'), 'text/csv;charset=utf-8');
}

/* ---------- customs@ 메일 (한비로 → 사무실 PC 수집기 → Apps Script 'BSGC 메일 색인' 시트) ----------
   같은 대화(제목에서 RE:/FW:와 숫자 없는 [머리말]을 뺀 것)는 한 줄로 묶는다.
   자동 연결 순서: 제목의 케이스 번호 → 이미 기록에 붙인 대화 → B/L·신고번호로 기록이 하나로 정해질 때. 나머지는 화면에서 고른다. */
/* 업체 알아보기 (11/11 c): ① 주소·제목에서 먼저 찾고, ② 못 찾으면 첨부 파일명·본문 앞부분(600자), ③ 그래도 없으면 본문 단서(hints: 수집기가 본문 전체에서 뽑은 회사명 줄·메일 주소)까지 본다.
   본문에 인용된 지난 메일·다른 업체 이름이 제목의 업체를 덮어쓰지 않게 하려는 순서다(제목에 A사, 첨부명·본문에 'A사&B사'가 있으면 A사).
   직원이 '업체 지정'한 대화는 그 업체로 본다(db.mailClient[대화 키]). */
function mailHead(m){return [m.fwdFrom, m.from, m.fromName, m.to, m.cc, m.subject].filter(Boolean).join(' ');}
function mailText(m){return [mailHead(m), (m.attachments || []).join(' '), m.snippet].filter(Boolean).join(' ');}
/* 11/16 B1: 역할 순서 — ① 보낸 사람(외부) ② 우리가 보낸 메일이면 받는 사람 ③ 머리 전체 ④ 본문. 같은 단계에서 서로 다른 업체가 나오면 정하지 않음 */
function mailSender(m){ return [m.fwdFrom, isOwn(m.from) && !m.fwdFrom ? '' : m.from, isOwn(m.from) && !m.fwdFrom ? '' : m.fromName].filter(Boolean).join(' '); }
/* 11/16 b: 제목에 이름이 적힌 업체(포워더 아님). 대행사·포워더가 여러 화주 일을 보내면 주소가 가리키는 업체보다 제목의 '업체명 : ○○'가 맞다 */
function subjClient(ms){
  const sj = (Array.isArray(ms) ? ms : [ms]).map(x => x.subject || '').join(' ');
  const c = sj.trim() ? findClient(sj) : null;
  return c && !(typeof isFwd === 'function' && isFwd(c)) ? c : null;
}
function namedIn(text, c){ const t = String(text || '').toLowerCase(), k = nameKey(c.name).toLowerCase(); return k.replace(/\s/g, '').length >= 2 && nameHit(t, t.replace(/[\s_-]+/g, ''), k); }
function matchClient(m){
  let ms = Array.isArray(m) ? m : [m];
  if(threadIO(ms) === 'E') ms = ms.map(x => { const y = {...x}; ['subject', 'snippet', 'body', 'hints'].forEach(k => { if(y[k]) y[k] = stripCnee(y[k]); }); return y; });   // 11/22 ①: 수출은 수하인(해외 구매자) 표기를 빼고 판별
  const snd = ms.map(mailSender).filter(Boolean).join(' '), rcv = ms.filter(x => isOwn(x.from) && !x.fwdFrom).map(x => [x.to, x.subject].filter(Boolean).join(' ')).join(' ');
  const byAddr = (snd && findClient(snd)) || (rcv && findClient(rcv));
  if(byAddr){ const sc = subjClient(ms); return sc && sc.id !== byAddr.id && !namedIn(ms.map(x => x.subject || '').join(' '), byAddr) ? sc : byAddr; }
  return findClient(ms.map(mailHead).join(' ')) || findClient(ms.map(mailText).join(' '))
    || (ms.some(x => x.hints) ? findClient(ms.map(x => mailText(x) + ' ' + (x.hints || '')).join(' ')) : null);   // ③ 본문 단서는 마지막에(인용된 지난 메일의 포워더 주소가 본문 속 업체명을 덮지 않게)
}
function threadClient(t){ return threadClientInfo(t).c; }
/* 대화의 업체 (11/13 f): ① 직원 지정 ② 메일 주소·제목·본문 단서(matchClient) ③ 추정 — 같은 번호 / 주고받은 주소 / 수하인 이름.
   추정은 다른 대화·기록에서 업체가 정해진 근거가 한 업체만 가리킬 때만 쓰고, how·why로 근거를 남긴다(화면 '업체 추정' 표시, 자동 접수 이력). */
function threadClientInfo(t){
  const mc = db.mailClient || {};
  const id = [t.key, ...t.ms.flatMap(m => threadKeysOf(m.subject))].map(k => mc[k]).find(Boolean);
  const c0 = id && db.clients.find(c => c.id === id);
  if(c0) return {c:c0, how:'manual'};
  const ix = mailIdx(), memo = ix.info.get(t.key);
  if(memo && memo.n === t.ms.length) return memo.v;
  const c1 = matchClient(t.ms);
  let v = c1 ? {c:c1, how:''} : inferClient(t, ix);
  if(c1){                                                                  // 'C/수하인'이 등록된 다른 업체면 그 업체(수입자)로 — 포워더 메일(11/13 f)뿐 아니라 화주 쪽 직원이 보낸 A/N 전달도 (11/16 B1: 역할 우선)
    const cn = cneeClient(t, ix);
    if(cn && cn.c.id !== c1.id) v = {c:cn.c, how:'cnee', why:`${cn.why} — ${isFwdClient(c1) ? '포워더 ' : ''}${c1.name} 메일`};
  }
  ix.info.set(t.key, {n:t.ms.length, v});
  return v;
}
/* 수하인(C/…) 이름: 포워더 A/N 제목 'S/SHIPPER CO C/ABC TRADING H/ABCD2611001'에서 'ABC TRADING' */
/* 수하인 역할 표기 (11/22 ①: 대소문자·언어 무관) — C/…, CNEE, CONSIGNEE, SHIP TO, NOTIFY (PARTY), BUYER, 수하인, 받는 분 */
const CNEE_RE = [
  /(?:^|[\s\[(,])C\s*\/\s*([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)\s*(?=\s(?:H|M|B|S)\s*\/|\s*\/\/|[\])/,]|\s{2,}|\s*[^A-Za-z0-9&.'\- ]|$)/gi,
  /\b(?:CNEE|CONSIGNEE|SHIP\s*TO|NOTIFY(?:\s*PARTY)?|BUYER)\s*[:：\-]?\s*([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)\s*(?=[\])/,;]|\s{2,}|\s(?:H|M|B|S)\s*\/|\s*[^A-Za-z0-9&.'\- ]|$)/gi,
  /(?:수하인|받는\s*분|수입자\(해외\))\s*[:：]?\s*([^\s,/\]\)]{2,30}(?:\s[^\s,/\]\)]{2,20})?)/g
];
function consigneeNames(text){
  const out = [], t = String(text || '');
  CNEE_RE.forEach(re => { re.lastIndex = 0; let m; while((m = re.exec(t))){ const v = m[1].trim(); if(v.length >= 2 && !/^(NO|PO|INV|CI)$|^O\b/i.test(v)) out.push(v); } });
  return [...new Set(out)];
}
/* 수하인 표기 부분을 지운 글 — 수출 건의 업체 판별(제목·본문)에서 해외 구매자 이름이 화주로 잡히지 않게 */
function stripCnee(text){ let t = String(text || ''); CNEE_RE.forEach(re => { re.lastIndex = 0; t = t.replace(re, ' '); }); return t; }
function threadIO(ms){ if(typeof classifyIO !== 'function') return ''; const subj = ms.map(m => m.subject || '').join(' '); const d = ms.map(m => m.declNo || '').join(' '); return classifyIO(subj + ' ' + d, '', null).k || ''; }
function findRefNo(text){const m = String(text||'').match(/\b\d{5}-\d{2}-\d{6,7}[A-Z]?\b/); return m ? m[0] : '';}
const refKey = s => String(s || '').toUpperCase().replace(/[-\s]/g, '');
/* B/L 여러 건 (11/9): 메일 한 통에 B/L이 여러 개면 모두 찾는다(색인의 bl 칸은 첫 번째 하나뿐이라 제목·첨부 파일명에서 다시 찾음).
   제목 → 첨부 → 본문 앞부분 순으로 기준 B/L을 정하고, 접두어·길이가 같은 번호만 같은 묶음으로 본다(ABCDE26100048, ABCDE26100045).
   접두어가 다르면(HBL·MBL, 선적 서류 번호 등) 기준 하나만 쓴다. PO·INV 번호와 케이스 번호는 뺀다. */
const BL_G = /(?<![A-Z0-9]|[A-Z]-)[A-Z]{2,}[A-Z0-9]*\d{5,}[A-Z0-9]*(?![A-Z0-9])/g;   // 'HS-AB2026100355'처럼 하이픈 앞머리가 붙은 문서번호는 뺌
const NOT_BL = /^(PO|INV|CI|PL|PI|TY|SC|OR|HS|EXP|IMP)\d|^[A-Z]{3}[UJZ]\d{7}$/;   // 뒤: 컨테이너 번호(ABCU1234567 — 영문 4자+숫자 7자, 11/13 f)
const blPrefix = b => (String(b).match(/^[A-Z]+/) || [''])[0];
/* 같은 제목에 접두어가 다른 번호가 섞이면(공급사 문서번호 + B/L) B/L다운 것을 앞으로: 이미 기록에 있는 B/L 접두어 → 영문 3자 이상+숫자 6자 이상 */
const BL_SHAPE = /^[A-Z]{3,}\d{6,}$/;
let kpMemo = {k:'', v:null};                                               // 12/20 P2 성능: 한 번 그리는 동안 한 번만(기록이 바뀌면 다시)
function knownPrefixes(){ const k = typeof tickKey === 'function' ? tickKey() : ''; if(k && kpMemo.k === k && kpMemo.src === db.records) return kpMemo.v; const v = knownPrefixes0(); kpMemo = {k, v, src:(typeof db !== 'undefined' && db) ? db.records : null}; return v; }
function knownPrefixes0(){ return new Set(((typeof db !== 'undefined' && db && db.records) || []).map(r => blPrefix(String(r.bl || '').toUpperCase())).filter(p => p.length >= 3)); }
function blList(text){
  const xs = [...new Set(String(text || '').toUpperCase().match(BL_G) || [])].filter(b => !NOT_BL.test(b));
  if(xs.length < 2) return xs;
  const kp = knownPrefixes(), score = b => (kp.has(blPrefix(b)) ? 2 : 0) + (BL_SHAPE.test(b) ? 1 : 0);
  return xs.map((b, i) => [b, i]).sort((a, b) => score(b[0]) - score(a[0]) || a[1] - b[1]).map(x => x[0]);
}
function blGroup(base, more){
  if(!base.length) return [];
  const p = blPrefix(base[0]), n = base[0].length;
  const same = [...new Set([...base, ...more])].filter(b => blPrefix(b) === p && b.length === n);
  return same.length >= 2 ? same : [base[0]];
}
/* 본문에 넣은 이미지 (11/13 f): 한비로 서명 이미지 '<해시>@lw000000.jpg', 'image001.png', 해시 이름 이미지는 첨부가 아니다.
   예전에는 여기서 'LW000000'·해시 앞부분을 B/L로 읽어, 서명 이미지가 있는 직원 메일이 엉뚱한 기록 하나에 계속 붙었다. */
const INLINE_IMG = /(@lw\d+\.(jpe?g|png|gif|bmp)$)|(^image\d{2,4}\.(jpe?g|png|gif|bmp)($|@))|(@[0-9a-f]{8}\.[0-9a-f]{8})|(^~?wrd\d+\.(jpe?g|png|gif|bmp)$)|(^[0-9a-f]{16,}\.(jpe?g|png|gif|bmp)$)|(^(회사)?로고|^logo|^signature|^sign\.)/i;
const IMG_FILE = /\.(jpe?g|png|gif|bmp|webp|heic)$/i;                          // 사진은 번호 근거(같은 번호)로 쓰지 않음
const BOGUS_REF = /^LW\d{4,}$|^[0-9A-F]{20,}$|^([A-Z])\1*0{5,}$/;
function realFiles(m){ return (m.attachments || m.files || []).map(String).filter(f => !INLINE_IMG.test(f.trim())); }
/* 'B/L NO. EASPV2641YB012', 'HB/L# …', 'MBL: …', 'WAYBILL# : …'처럼 이름표가 붙은 번호는 숫자가 끊겨 있어도 B/L로 본다 */
const BL_LABEL = /(?:(?<![A-Z])(?:M|H|HB|MB)?\s*B\s*\/\s*L|(?<![A-Z])[MH]?BL(?![A-Z])|(?<![A-Z])AWB|WAYBILL|운송장)\s*(?:NO\.?|NUMBER|#|번호)?\s*[:#.]?\s*([A-Z0-9][A-Z0-9-]{6,24})/g;
function labeledBLs(text){
  const out = [], t = String(text || '').toUpperCase();
  let m; BL_LABEL.lastIndex = 0;
  while((m = BL_LABEL.exec(t))){ const v = m[1].replace(/-+$/, ''); const d = (v.match(/\d/g) || []).length; if(d >= 3 && (/[A-Z]/.test(v) || d >= 8) && !NOT_BL.test(v) && !BOGUS_REF.test(v)) out.push(v); }
  return [...new Set(out)];
}
/* 수집기가 색인에 넣은 bl 값이 서명 이미지에서 나온 것이면 버린다(제목·본문·실제 첨부 어디에도 없으면) */
function cleanMailBL(m){
  if(!m || !m.bl) return m;
  const k = refKey(m.bl), hay = refKey([m.subject, m.snippet, realFiles(m).join(' ')].join(' '));
  if(BOGUS_REF.test(k) || !hay.includes(k)) m.bl = '';
  return m;
}
function mailBLs(m){
  const subj = [...new Set([...labeledBLs(m.subject), ...blList(m.subject)])], fl = realFiles(m), files = blList(fl.join(' ')).filter(b => !BOGUS_REF.test(b));
  let base = subj.filter(b => !BOGUS_REF.test(b));
  if(!base.length) base = files;
  if(!base.length){ const sn = String(m.snippet || '').slice(0, 300); base = labeledBLs(sn).slice(0, 1); if(!base.length) base = blList(sn).filter(b => !BOGUS_REF.test(b)).slice(0, 1); }
  if(!base.length && m.bl && !NOT_BL.test(String(m.bl).toUpperCase()) && !BOGUS_REF.test(refKey(m.bl))) base = [String(m.bl).toUpperCase()];
  return blGroup(base, files);
}
function threadBLs(t){
  const all = t.ms.map(mailBLs).filter(x => x.length);
  if(!all.length) return [];
  return blGroup(all[0], all.slice(1).flat());
}
/* B/L로 기록 하나 찾기 (여러 건이면 진행 중인 것이 하나일 때만) */
function recordByBL(b){
  const k = refKey(b);
  if(k.length < 6) return null;
  const hits = refIdx ? refIdxHits([k], 'bl') : db.records.filter(r => recKeys(r, 'bl').some(x => refKey(x) === k));
  if(hits.length <= 1) return hits[0] || null;
  const open = hits.filter(r => r.status !== '완료');
  return open.length === 1 ? open[0] : null;
}
/* 메일이 붙을 기록 전부: 기본 연결(mailRecord) + B/L이 여러 개인 메일은 B/L마다 해당 기록 */
function mailRecords(m){
  const out = [], first = mailRecord(m);
  if(first) out.push(first);
  const bls = mailBLs(m);
  if(bls.length >= 2) bls.forEach(b => { const r = recordByBL(b); if(r && !out.includes(r)) out.push(r); });
  return out.filter(r => !mailBlocked(r.id, m.id));                       // 사람이 뗀 기록은 빼고 → 남는 게 없으면 미연결로 남아 확인함에 보임
}
/* 대화 키 (11/13 f): ① '자동 회신:'·'Automatic reply:'·'回复:' 같은 머리말도 뗀다(원래 대화와 한 줄로)
   ② 직원이 앞에 붙인 숫자 든 머리말 '[1차청구서 및 필증] RE: …', '(정정) RE: …', '[최종] 청구서 / RE: …'은 처음 RE:/FW: 앞을 통째로 뗀다
   ③ 끝의 '/ BSGC관세사무소' 서명꼴 꼬리를 뗀다. 예전 키(threadKeyV1)로 저장된 연결·업체 지정도 함께 찾는다. */
const AUTO_PFX = /^\s*(자동\s*회신|자동\s*응답|automatic\s*reply|auto[-\s]?reply|autoreply|out\s*of\s*office|부재\s*중|trả\s*lời|回复|答复|转发|aw|wg|sv|antw|rv|tr)\s*[:：]\s*/i;
const tkMemo = new Map();
function threadKey(subject){
  const s0 = String(subject || '');
  if(tkMemo.has(s0)) return tkMemo.get(s0);
  if(tkMemo.size > 20000) tkMemo.clear();
  const v = threadKeyV2(s0); tkMemo.set(s0, v); return v;
}
function threadKeyV2(subject){
  let s = String(subject || '');
  for(let i = 0; i < 3 && AUTO_PFX.test(s); i++) s = s.replace(AUTO_PFX, '');
  if(/^\s*[\[(]/.test(s) || /^\s*\[?[^\s:]{0,12}\]?\s*(청구서|정산서|필증)[^:]{0,20}\/\s*(re|fw)/i.test(s)){
    const m = /(^|[\s\]\)\/])(re|fw|fwd|답장|회신|전달)\s*(\[\d+\])?\s*[:：]/i.exec(s);
    if(m && m.index > 0) s = s.slice(m.index + m[1].length);
  }
  s = s.replace(/\[[^\]]{0,40}\]\s*(?=(re|fw|fwd|답장|회신|전달)\s*(\[\d+\])?\s*[:：])/gi, '');   // 중간의 '[3차 청구서 및 필증]RE:'처럼 RE: 바로 앞 머리말
  s = s.replace(/\s*[\/|]\s*(bsgc\s*(관세사무소|customs(\s*networks)?)?|비에스지씨)\s*$/i, '');
  return threadKeyV1(s);
}
function threadKeyV1(subject){
  let t = String(subject || '').toLowerCase();
  t = t.replace(/\[[^\]\d]*\]/g, ' ');                                   // [정산서], [BSGC-ABC] 같은 숫자 없는 머리말
  t = t.replace(/(^|\s|\]|:)(re|fw|fwd|답장|회신|전달|r)\s*(\[\d+\])?\s*[:：]/g, ' ');
  return t.replace(/[\s:：\-_/|,.]+/g, ' ').trim().slice(0, 120);
}
/* 신고번호: 색인 값 → 제목·본문 → 첨부 파일명(EXP_1367526100793X_….pdf / IMP_…: 하이픈 없는 UNI-PASS 필증 파일) */
const CERT_FILE = /(?:^|[^A-Z])(EXP|IMP)[_-]?(\d{5})-?(\d{2})-?(\d{6,7}[A-Z]?)(?=[_.\-\s]|$)/i;
function mailDecl(m){
  if(m.declNo) return m.declNo;
  const t = findRefNo((m.subject || '') + ' ' + (m.snippet || ''));
  if(t) return t;
  for(const f of (m.attachments || m.files || [])){ const x = CERT_FILE.exec(String(f)); if(x) return `${x[2]}-${x[3]}-${x[4].toUpperCase()}`; }
  return '';
}
/* 우리 직원이 필증을 보낸 메일 = 수리된 것. 수출 → 수리완료, 수입 → 통관완료 근거
   (첨부가 EXP_/IMP_ 필증 파일이거나, 제목·본문 앞부분에 '필증·면장'과 '송부·드립니다·첨부'가 함께 있을 때) */
const CERT_NEG = /예정|요청|누락|취소|미발송|발송\s*전|못\s*(드|보내)|안\s*(드|보내)|보내\s*드릴|드릴\s*예정/;
function certMail(m){
  const from = m.fwdFrom ? '' : (m.from || '');
  if(!isOwn(from)) return null;
  const files = (m.attachments || m.files || []).map(String);
  const f = files.map(x => CERT_FILE.exec(x)).find(Boolean);
  const head = `${m.subject || ''} ${String(m.snippet || '').slice(0, 160)}`;
  const byText = /필증|면장/.test(head) && /송부|드립니다|드려요|첨부|보내/.test(head) && !/요청|부탁|주시/.test(String(m.snippet || '').slice(0, 80));
  if(!f && !byText) return null;
  if(CERT_NEG.test(head) && (!f || /취소/.test(head))) return null;   // 12/20 P0-01: '송부 예정·요청·누락·취소·미발송'은 송부 사실이 아님(취소 필증 파일도 제외)
  const kind = f ? (f[1].toUpperCase() === 'EXP' ? 'E' : 'I') : /수출|export/i.test(head) ? 'E' : /수입|import/i.test(head) ? 'I' : '';
  return {kind, decl:mailDecl(m), date:String(m.date || '').slice(0, 10), who:m.fromName || from, fix:/정정/.test(head), byFile:!!f, mid:m.id};   // byFile: 필증 파일 첨부(확정) / 글만(확인 필요)
}
function applyCert(r, cm){
  if((cm.kind === 'E' || cm.kind === 'I') && caseCode(r.type) !== cm.kind && typeAuto(r)) retypeRecord(r, cm.kind === 'E' ? '수출신고' : '수입통관', '필증 송부 메일');   // 11/16
  const code = caseCode(r.type);
  if(code !== 'E' && code !== 'I') return false;
  let ch = false;
  const lv = cm.byFile ? 'ok' : 'chk', how = cm.byFile ? '필증 파일 첨부' : '글만 — 첨부 확인 필요';
  const src = cm.mid ? {mail:cm.mid} : null;                              // 11/15 b ①: 근거 메일 id
  if(code === 'E'){ if(setStage(r, 'accept', cm.date, `메일: 필증 송부 (${cm.who}, ${how})`, lv, src)){ setLoadDue(r, r.stage.accept); ch = true; } }
  else if(setStage(r, 'customs', cm.date, `메일: 수입필증 송부 (${cm.who}, ${how})`, lv, src)) ch = true;
  if(cm.fix && !(r.tags || []).includes('정정필증')){ r.tags = [...(r.tags || []), '정정필증']; addHist(r, `정정된 필증 송부 메일 (${cm.who}, ${cm.date})`); ch = true; }
  if(!r.refNo && cm.decl){ r.refNo = cm.decl; ch = true; }
  else if(cm.decl && addRef(r, cm.decl, 'decl', `필증 송부 메일 (${cm.date})${cm.fix ? ' — 정정' : ' — 분할·추가'}`)) ch = true;
  if(ch) r.updatedAt = nowIso();
  return ch;
}
/* 진행 중 기록에 붙은 메일 중 필증 송부가 있으면 단계 반영 (붙어 있던 메일도 다시 봄) */
function certStages(){
  let n = 0;
  db.records.filter(r => r.status !== '완료' && r.status !== '보류').forEach(r => {
    (r.mails || []).forEach(x => { const cm = certMail({...x, from:x.from, files:x.files}); if(cm && applyCert(r, cm)) n++; });
  });
  return n;
}
/* 자동 접수: 기록이 없는 대화에서 최근 14일 안에 직원이 필증을 보냈고, 업체를 알아보고 신고번호가 있으면 기록을 만든다 */
function staffAccount(m){
  const nm = String(m.fromName || '').replace(/["']/g, '').trim(), local = String(m.from || '').split('@')[0].toLowerCase();
  const a = accounts.find(x => (nm && x.name && (nm.includes(x.name) || x.name.includes(nm))) || x.id.toLowerCase() === local);
  return a ? a.id : '';
}
/* 자동 접수 (목표 5: 버튼 없이 기록 생성). 대상 대화는 최근 14일·누락 기준일 이후이고, 업체를 알아보며, 기록이 없을 때만.
   ① 직원이 필증을 보낸 대화(신고번호 있음) → 수리 반영까지 ② 업체의 의뢰 메일(새 의뢰 후보) → 진행 중 기록.
   유형·품목은 메일로 추정, 단계·서류는 절차(업체 전용 → 공통)에서, 담당은 보낸 직원 → 절차 담당 → 업체 기본 담당 순. 근거는 이력에 남긴다. */
const cleanSubj = s => String(s || '').replace(/^\s*(\[[^\]\d]*\]\s*|(re|fw|fwd|답장|회신|전달)\s*[:：]\s*)+/i, '').trim();
function applyProcAuto(r){
  const p = procFor(r);
  if(!p) return;
  r.procId = p.id;
  if(!(r.checklist || []).length){ r.checklist = (p.steps || []).map(text => ({text, done:false})); if(typeof setProcVer === 'function') setProcVer(r, p); }
  if(!(r.docs || []).length) r.docs = splitDocs(p.docs).map(text => ({text, done:false}));
  if(!r.assignee && p.assignee && accounts.some(a => a.id === p.assignee)) r.assignee = p.assignee;
}
/* 자동 접수 (11/9 확장). 대상 대화: 기준일 이후, 업체를 알아봄, 기록 없음. 접수 근거(why):
   cert    직원이 필증을 보냄(신고번호 있음) → 수리 반영까지
   asked   업체의 의뢰 메일(요청·의뢰·신청…)
   docs    포워더·업체의 A/N·선적 서류·입항 안내·통관 서류 전달 = 업무 시작 (B/L 필요)
   bill    직원이 보낸 통관예상경비청구서·자금청구서·정산서 (B/L 필요) — 필증을 메일로 보내지 않는 업체 대비
   B/L이 여러 개인 대화('ABCDE26100048, ABCDE26100045')는 B/L마다 기록을 하나씩 만들고, 이미 기록이 있는 B/L에는 메일만 붙인다.
   opts.since: 기준일(없으면 최근 14일·누락 기준일 중 늦은 날) / opts.all: 목록에서 뺀 메일도 다시 봄(놓친 건 일괄 접수) / opts.dry: 미리 보기만 */
const WHY_LABEL = {cert:'필증 송부', asked:'의뢰 메일', docs:'선적 서류·도착 안내', bill:'청구서·정산서', work:'직원 진행 메일'};
function intakeThreads(opts){
  if(!opts.all) return mailThreadsList();
  const attached = new Set(db.records.flatMap(r => (r.mails || []).map(x => x.id)));
  const off = new Set([...(db.intakeOff || []), ...(db.mailIgnored || [])]);
  return threadsOf((mailCache || []).filter(m => !attached.has(m.id) && !off.has(m.id)));
}
function autoIntake(opts = {}){ return holdIdx(() => autoIntake0(opts)); }
function autoIntake0(opts){
  const made = [], linked = [], plan = [];
  const since = opts.since || [addPeriod(today(), -14, 'd'), mailWatchFrom()].sort().slice(-1)[0];
  const newBL = new Set(), off = new Set(db.intakeOff || []);
  intakeThreads(opts).slice().sort((a, b) => a.ms[0].date < b.ms[0].date ? -1 : 1).forEach(t => {   // 오래된 대화부터: 서류 전달 → 청구서 → 정산서 순으로 이어지게
    if(t.ms.some(m => off.has(m.id))){                                                      // 12/20 ③·P0-05: 접수 취소·기록 삭제로 돌려놓은 메일은 다시 자동 접수하지 않음(사람이 고름)
      const ms = t.ms.filter(m => !off.has(m.id)); if(!ms.length) return;                    //  같은 대화라도 그 뒤에 온 새 메일만으로 따로 판단
      t = Object.assign({}, t, {ms, last:ms[ms.length - 1]});
    }
    if(String(t.last.date).slice(0, 10) < since) return;
    const f = threadFlags(t), bls = threadBLs(t);
    const ci = t.ms.map(m => ({m, cm:certMail(m)})).filter(x => x.cm && x.cm.decl && x.cm.date >= since && (!f.ref || x.cm.byFile));
    /* 12/20 ②: 수출은 B/L이 신고·수리 뒤에 나오므로 접수 근거가 아님 — 수출 대화는 CI·PL 첨부(서류 전달)·의뢰 메일로 접수, B/L만 온 대화·청구서로는 새 건을 만들지 않음 */
    const expLike = !ci.length && !!f.client && expThread(t, f.client);
    const docsOk = f.docs && (expLike ? threadHasCiPl(t) : bls.length);
    const why = ci.length ? 'cert' : f.ref ? '' : f.asked ? 'asked' : docsOk ? 'docs' : f.bill && bls.length && !expLike ? 'bill' : f.work ? 'work' : '';
    if(!why) return;
    const c = f.client;
    if(!c) return;                                                                          // 업체 미인식 → 메일 화면 표시, 업체 등록 후 다음 불러오기 때 접수
    if(why === 'cert' || bls.length <= 1 || expLike){
      if(t.ms.some(x => mailRecord(x))) return;                                             // 이미 있는 건은 autoAttachMails가 붙임
      if(ci.length && refLookup({declNo:ci[0].cm.decl}).cands.length) return;   // 같은 번호 기록이 있으면(여러 건이어도) 새로 만들지 않음
      if(why !== 'cert'){                                                                   // 12/20 ①: 같은 업체·같은 인보이스(또는 같은 제목) 기록이 90일 안에 있으면 새로 만들지 않음
        const dup = intakeDup(t, c, bls, expLike ? 'E' : threadDir(t, c));   // B/L 충돌 비교는 수출도 함(새 건을 B/L로 나누지만 않음)
        if(dup && dup.many) return;                                                         // 후보가 여럿 → 이 대화만 미연결로 남김(확인함 '중복 기록'에서 합치면 다음 불러오기 때 저절로 붙음)
        if(dup){
          if(opts.dry) return;
          let n = 0; t.ms.forEach(x => { if(mailBlocked(dup.r.id, x.id)) return; if(attachMail(dup.r, x, 'tok')) n++; seeMail(x.id); });
          if(n){ addHist(dup.r, `메일 ${n}통 연결 — 새로 접수하지 않음(같은 건: ${dup.why}) “${String(t.last.subject || '').slice(0, 80)}”`); linked.push(dup.r); }
          return;
        }
      }
    }
    const targets = why === 'cert' || !bls.length || expLike ? [''] : bls;
    targets.forEach(bl => {
      const ex = bl ? recordByBL(bl) : null;
      if(opts.dry){ if(!ex && !(bl && newBL.has(bl))){ plan.push({client:c.name, bl, why, subject:t.ms[0].subject, date:String(t.ms[0].date).slice(0, 10)}); if(bl) newBL.add(bl); } return; }
      if(ex){ let n = 0; t.ms.forEach(x => { if(mailBlocked(ex.id, x.id)) return; if(attachMail(ex, x)) n++; seeMail(x.id); }); if(n){ addHist(ex, `메일 ${n}통 연결 (B/L ${bl}, ${WHY_LABEL[why]})`); linked.push(ex); } return; }
      const r = intakeRecord(t, c, why, bl, expLike ? [] : bls, ci);
      if(f.how && f.how !== 'manual') addHist(r, `업체 추정: ${HOW_LABEL[f.how] || f.how}${f.howWhy ? ` (${f.howWhy})` : ''} — 업체가 틀리면 기록에서 업체를 바꾸세요`);
      made.push(r);
    });
  });
  return opts.dry ? plan : Object.assign(made, {linked});
}
/* 12/20 ①·P0-05 자동 접수 직전 중복 검사: 같은 업체의 진행 중 기록 또는 90일 안에 시작·완료한 기록 중
   이름표 붙은 인보이스 번호(CI·INV)가 같고, B/L·신고번호가 서로 다르지 않고, 수입·수출 방향이 반대가 아닌 기록.
   PO 번호·제목만 같은 것은 합치지 않음(PO는 분할 선적으로 여러 건). 하나면 그 기록, 여럿이면 {many} */
const normTitle = s => String(s || '').toUpperCase().replace(/[^0-9A-Z가-힣]/g, '');
function intakeDup(t, c, bls, io){
  const since = addPeriod(today(), -90, 'd');
  const lt = new Set(t.ms.flatMap(m => labelRefs([m.subject, docFiles(m).join(' ')].join(' ')).filter(x => x.kind === 'IV').map(x => x.key)));
  if(!lt.size) return null;
  const decl = t.ms.map(mailDecl).find(Boolean), bk = bls.map(refKey), out = [];
  db.records.forEach(r => {
    if(r.clientId !== c.id || r.status === '보류') return;
    if(r.status === '완료' && !((r.date || '') >= since || (r.startDate || '') >= since)) return;
    const code = caseCode(r.type); if(io && (code === 'E' || code === 'I') && code !== io) return;            // 수출입 반대 건
    const rt = new Set([r.title, ...(r.mails || []).map(m => m.subject), ...(r.mails || []).flatMap(m => m.files || [])].flatMap(x => labelRefs(x).map(y => y.key)));
    const tk = [...lt].find(k => rt.has(k)); if(!tk) return;
    if(bk.length && r.bl && !bk.includes(refKey(r.bl))) return;                             // B/L이 다르면 다른 선적
    if(decl && r.refNo && kDecl(decl) !== kDecl(r.refNo)) return;                           // 신고번호가 다르면 다른 신고
    out.push({r, why:`인보이스 ${tk.slice(3)}`});
  });
  return out.length === 1 ? out[0] : out.length > 1 ? {many:true} : null;
}
/* 12/20 ②: 수출 대화인가 — 업체·제목·본문 단서로 추정한 유형이 수출신고 */
function threadDir(t, c){
  const subj = t.ms.map(m => m.subject || '').join(' '), txt = t.ms.map(m => (m.subject || '') + ' ' + String(m.snippet || '').slice(0, 200)).join(' '), g = typeof guessType === 'function' ? guessType(txt, c.id, subj) : '';
  return g === '수출신고' ? 'E' : g === '수입통관' ? 'I' : '';
}
function expThread(t, c){ return threadDir(t, c) === 'E'; }
function threadHasCiPl(t){ return t.ms.some(m => docFiles(m).some(f => docTypes(f).some(x => x === 'Invoice' || x === 'Packing List'))); }
/* 제목: 청구서·서류 메일은 [통관예상경비청구서 품명] 머리말에 품명이 들어 있어 RE:/FW:만 뗀다 */
function intakeTitle(subject, why){
  if(why !== 'bill' && why !== 'docs' && why !== 'work') return cleanSubj(subject);
  return String(subject || '').replace(/^\s*((\[(정산서|청구서)[^\]]*\]\s*)|(re|fw|fwd|답장|회신|전달)\s*[:：]\s*)+/i, '').trim();
}
function intakeRecord(t, c, why, bl, bls, ci){
  const txt = t.ms.map(x => x.subject + ' ' + String(x.snippet || '').slice(0, 200)).join(' ');
  const cm = ci.length ? ci[0].cm : null;
  const subjTxt = t.ms.map(x => x.subject || '').join(' ');
  /* 11/16: 유형 — ① 필증 송부 메일의 수출·수입 ② 신고번호 끝자리 ③ 제목(×3)·본문 단서 점수(guessType/classifyIO) ④ 업체 주 업무 */
  const type = cm && cm.kind === 'E' ? '수출신고' : cm && cm.kind === 'I' ? '수입통관'
    : guessType(txt, c.id, subjTxt) || mainType(c.id) || '수입통관';
  const first = t.ms[0], src = t.ms.find(x => why === 'docs' ? docMail(x) : why === 'bill' ? billMail(x) : why === 'work' ? isOwn(x.from) && !x.fwdFrom : true) || first;
  const multi = bls.length > 1;
  const r = {id:uid(), clientId:c.id, type, status:'진행중', startDate:String(first.date || today()).slice(0, 10), date:'', refNo:cm ? cm.decl : (multi ? '' : t.ms.map(mailDecl).find(Boolean) || ''), bl:bl || t.ms.map(x => x.bl).find(Boolean) || '',
    title:(intakeTitle(first.subject, why) || `[${type}] ${cm ? cm.decl : bl}`) + (multi ? ` (B/L ${bl})` : ''), summary:String(first.snippet || '').slice(0, 300), special:false, specialNote:'', tags:['자동접수'], links:[], fee:null, itemId:'', checklist:[], docs:[], deadlines:[], reflected:[],
    assignee:(cm ? staffAccount(ci[0].m) : '') || t.ms.filter(x => isOwn(x.from)).map(staffAccount).find(Boolean) || '', history:[], createdAt:nowIso(), updatedAt:nowIso(), createdBy:'auto'};
  const gi = guessItem(txt, c.id); if(gi) r.itemId = gi.id;
  if(typeof forwarderPick === 'function' && !isFwd(c)) applyViaPick(r, forwarderPick(t.ms, c.id));   // 의뢰처(포워더) (11/14 P2) — 11/21 F1: 후보가 여럿이면 정하지 않고 후보만(확인함)
  applyProcAuto(r);
  if(!r.assignee) r.assignee = clientAssignee(c.id);
  const who = src.fromName || src.fwdFrom || src.from, at = String(src.date).slice(0, 16);
  addHist(r, cm ? `자동 접수: ${cm.who}가 필증 송부 (${cm.date}, 신고 ${cm.decl})`
    : `자동 접수(${WHY_LABEL[why]}): “${src.subject}” (${who}, ${at})${multi ? ` — 같은 메일의 B/L ${bls.length}건을 하나씩 접수` : ''}`);
  t.ms.forEach(x => { attachMail(r, x, mailHowOf(r, x) || 'intake'); seeMail(x.id); });
  ci.forEach(x => applyCert(r, x.cm));
  if(!r.lawSnap) snapLaws(r);
  db.records.push(r);
  return r;
}
/* 놓친 건 일괄 접수 (11/9): 기준일 이후 색인 메일(최근 60일)을 다시 보고, 기록에 붙지 않은 업무를 미리 보여 준 뒤 접수한다.
   직원이 '접수 취소'한 메일과 하나씩 '무시'한 메일은 빼고, 기준일 이전 일괄 정리분은 다시 본다. */
async function backfillIntake(){
  const since = (document.getElementById('mailBackfillFrom') || {}).value || addPeriod(today(), -45, 'd');
  db.settings.mailBackfillFrom = since;
  if(!mailCache) await loadMail(false);
  if(!mailCache){ toast('메일 색인을 불러오지 못했습니다.'); return; }
  const n0 = autoAttachMails();
  const plan = autoIntake({since, all:true, dry:true});
  if(!plan.length){ if(n0) commit(); toast(`${since} 이후 새로 접수할 업무가 없습니다${n0 ? ` (메일 ${n0}통은 기존 기록에 붙였습니다)` : ''}.`); return; }
  const by = {}; plan.forEach(x => { by[x.client] = (by[x.client] || 0) + 1; });
  const lines = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `· ${k} ${v}건`).join('\n');
  if(!confirm(`${since} 이후 메일에서 기록이 없는 업무 ${plan.length}건을 찾았습니다.\n${lines}\n\n모두 접수할까요? 잘못 접수된 건은 기록의 ‘접수 취소’로 지울 수 있습니다.`)){ if(n0) commit(); return; }
  const made = autoIntake({since, all:true});
  const cs = certStages(), ev = evalStages();
  pruneThreads(); commit(); renderSidebar(); if(route.name === 'mail') renderView();
  toast([`${made.length}건을 접수했습니다`, (made.linked || []).length && `기존 기록 ${made.linked.length}건에 메일 연결`, ev.n && `정산서로 정산완료 ${ev.n}건`, ev.done && `자동 완료 ${ev.done}건`].filter(Boolean).join(' · ') + '. UNI-PASS 수리 확인은 15건씩 이어서 진행합니다.');
  if(made.length) setTimeout(() => refreshCustoms(true), 800);
}
function mainType(cid){ const n = {}; db.records.filter(x => x.clientId === cid && x.type).sort(byDateDesc).slice(0, 10).forEach(x => { n[x.type] = (n[x.type] || 0) + 1; }); return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || ''; }
function lastType(cid){ const r = db.records.filter(x => x.clientId === cid && x.type).sort(byDateDesc)[0]; return r ? r.type : ''; }
/* 업체 인식 학습 (목표 5): 직원이 대화를 업체 기록에 연결하면, 그 대화의 의뢰자 주소(회사 도메인이면 '@도메인', 공용 메일이면 주소)를 업체 검색어에 더한다.
   다른 업체 기록에도 나온 주소·도메인(포워더 등)은 배우지 않는다. */
function learnClient(cid, ms){
  const c = db.clients.find(x => x.id === cid);
  if(!c || !ms || !ms.length) return [];
  const ext = a => a && !isOwn(a);
  const addr = s => (String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/) || [''])[0];
  let src = ms.map(m => addr(m.fwdFrom) || addr(m.from)).filter(ext);
  if(!src.length) src = ms.filter(m => isOwn(m.from)).flatMap(m => String(m.to || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []).filter(ext);
  const first = src[0];
  if(!first) return [];
  const dom = first.split('@')[1], key = FREE_MAIL.includes(dom) ? first : '@' + dom;
  const kws = kwList(c);
  if(kws.includes(key) || (c.kwOff || []).includes(key)) return [];        // 사람이 뺀 검색어는 다시 배우지 않음 (11/16)
  const usedElsewhere = db.clients.some(o => o.id !== cid && (kwList(o).some(k => k === key || (key.startsWith('@') && k.endsWith(key))) || confirmedContacts(o).some(p => String(p.email || '').toLowerCase().endsWith(key))))
    || db.records.some(r => r.clientId && r.clientId !== cid && (r.mails || []).some(m => String(m.from || '').toLowerCase().includes(key)));
  if(usedElsewhere || sharedKey(key, cid) || ms.some(m => { const sc = subjClient([m]); return sc && sc.id !== cid; })) return [];   // 11/16 b: 다른 업체 일을 보내는 주소·제목에 다른 업체가 적힌 대화는 배우지 않음
  /* 11/16 A5: 포워더·운송사로 쓰인 주소는 화주 검색어로 배우지 않음 — 포워더 업체 주소, 의뢰처(via)가 있는 기록에서 그 포워더가 보낸 주소, 제목이 포워더 형식('S/… C/…', '[포워더명]')인 대화 */
  const fwdKey = db.clients.some(o => o.id !== cid && typeof isFwd === 'function' && isFwd(o) && (typeof clientDomains === 'function' ? clientDomains(o) : []).some(d => key === '@' + d || key.endsWith('@' + d)))
    || db.records.some(r => r.via && (r.mails || []).some(m => String(m.from || '').toLowerCase().includes(key) && !(r.clientId === cid && !r.via)))
    || ms.some(m => /\bS\/[^/]{2,}\s+C\/|\bH\/[A-Z0-9]{6,}/.test(m.subject || ''));
  if(fwdKey) return [];
  c.keyword = [...kws, key].join(', ');
  c.learned = [...(c.learned || []), {key, at:today()}].slice(-30);
  return [key];
}
function mailRecord(m){
  const cm = CASE_RE.exec(m.caseNo || m.subject || '');
  if(cm){ const r = db.records.find(x => x.caseNo === cm[0]) || db.records.find(x => x.caseNoOld === cm[0]); if(r) return r; }
  const th = threadRecId(m.subject);
  if(th){
    const r = db.records.find(x => x.id === th);
    if(r){                                                                  // 한 대화에서 B/L별로 기록을 나눈 경우: 메일의 B/L이 그 기록과 다르면 B/L 쪽을 따름
      const bls = mailBLs(m).map(refKey);
      if(bls.length && r.bl && !recKeys(r, 'bl').some(x => bls.includes(refKey(x)))){ const rb = recordByBL(bls[0]); if(rb) return rb; }
      return r;
    }
  }
  const keys = [...new Set([cleanMailBL({...m}).bl, ...mailBLs(m), mailDecl(m)].map(refKey).filter(k => k.length >= 6 && !BOGUS_REF.test(k)))];
  if(!keys.length) return null;
  const hits = refIdx ? refIdxHits(keys) : db.records.filter(r => recKeys(r).some(x => keys.includes(refKey(x))));
  if(hits.length <= 1) return hits[0] || null;
  const open = hits.filter(r => r.status !== '완료');
  return open.length === 1 ? open[0] : null;            // 여러 건이면 추측하지 않음
}
/* 11/15 M-01: 연결 근거. 확정 = 사건번호·신고번호·B/L·직접 지정, 추정 = 같은 대화·같은 번호(PO 등)·자동 접수 */
const MAIL_HOW = {case:'사건번호', decl:'신고번호 일치', bl:'B/L 일치', manual:'직접 지정', thread:'같은 대화', tok:'같은 번호(인보이스 등)', intake:'자동 접수', follow:'후속 건으로 옮김'};
const MAIL_HOW_SURE = new Set(['case', 'decl', 'bl', 'manual']);
function mailHowOf(r, m){
  const cm = CASE_RE.exec(m.caseNo || m.subject || '');
  if(cm && cm[0] === r.caseNo) return 'case';
  const d = refKey(mailDecl(m) || '');
  if(d.length >= 7 && recKeys(r, 'decl').some(x => { const k = refKey(x); return k === d || k.endsWith(d); })) return 'decl';
  const bls = mailBLs(m).map(refKey);
  if(bls.length && recKeys(r, 'bl').some(x => bls.includes(refKey(x)))) return 'bl';
  if(threadRecId(m.subject) === r.id) return 'thread';
  return '';
}
function mailBlocked(rid, mid){ return ((db.mailBlock || {})[mid] || []).includes(rid); }
function attachMail(r, m, how){
  r.mails = r.mails || [];
  if(mailBlocked(r.id, m.id) && how !== 'manual') return false;            // 사람이 뗀 메일은 자동으로 다시 붙이지 않음
  if(how === 'manual' && db.mailBlock && db.mailBlock[m.id]){ db.mailBlock[m.id] = db.mailBlock[m.id].filter(x => x !== r.id); if(!db.mailBlock[m.id].length) delete db.mailBlock[m.id]; }
  db.mailThreads = db.mailThreads || {};
  if(r.mails.some(x => x.id === m.id)){ const k = threadKey(m.subject); if(k.length >= 4) db.mailThreads[k] = r.id; return false; }
  const hw = how || mailHowOf(r, m);
  const k = threadKey(m.subject);
  if(k.length >= 4) db.mailThreads[k] = r.id;
  r.mails.push({id:m.id, date:m.date || '', from:m.fwdFrom || (m.fromName ? `${m.fromName} <${m.from}>` : m.from), ...(m.fwdFrom ? {sender:m.fromName ? `${m.fromName} <${m.from}>` : m.from} : {}), subject:m.subject || '', files:realFiles(m).slice(0, 6), ...(hw ? {how:hw} : {})});   // 서명 이미지 빼고 6개까지 (11/14 데이터 줄이기)
  r.mails.sort((a, b) => a.date < b.date ? -1 : 1);
  if(!r.bl){ const b = mailBLs(m); if(b.length === 1) r.bl = b[0]; else if(!b.length && m.bl) r.bl = m.bl; }   // B/L이 여러 개인 메일은 기록의 B/L을 함부로 정하지 않음
  if(!r.refNo && mailDecl(m)) r.refNo = mailDecl(m);
  refIdxAdd(r);
  r.updatedAt = nowIso();
  return true;
}
function pruneThreads(){
  const ids = new Set(db.records.map(r => r.id)), t = db.mailThreads || {};
  const keys = Object.keys(t).filter(k => ids.has(t[k]));
  db.mailThreads = Object.fromEntries(keys.slice(-3000).map(k => [k, t[k]]));
}
function mailSortNew(){ try{ return localStorage.getItem('bsgc-mailsort') !== 'old'; }catch(e){ return true; } }
function mailsHTML(r){
  const ms = r.mails || [];
  if(!ms.length) return '';
  const tag = x => x.how ? `<span class="tag how ${MAIL_HOW_SURE.has(x.how) ? 'sure' : 'guess'}" title="연결 근거${MAIL_HOW_SURE.has(x.how) ? '' : ' (추정)'}">${esc(MAIL_HOW[x.how] || x.how)}</span>` : '';
  const newest = mailSortNew(), list = ms.slice().sort((a, b) => (b.id === r.pinMail) - (a.id === r.pinMail) || (newest ? (a.date < b.date ? 1 : -1) : (a.date < b.date ? -1 : 1)));   // 12/09: 대표 메일 먼저, 최신순(기본)·오래된순
  return `<details class="rec-mails" open><summary>customs@ 메일 ${ms.length}통 <span class="hint">· ${newest ? '최신순' : '오래된순'}</span></summary><p class="ms-tools"><button class="mini ghosty" data-mail-sort title="이 PC에서 모든 기록의 메일 순서를 바꿉니다">${newest ? '오래된순으로' : '최신순으로'}</button></p><ul>${list.map(x => `<li${x.id === r.pinMail ? ' class="pinned"' : ''}><span class="rec-date">${esc(String(x.date).replace('T', ' '))}</span> ${hl(x.subject)} ${tag(x)} <span class="hint">${esc(x.from)}</span> <button class="mini link-mv" data-mail-mv="${esc(r.id)}|${esc(x.id)}" title="다른 기록으로 옮기거나 연결을 끊습니다">옮기기·떼기</button> <button class="mini ghosty" data-mail-pin="${esc(r.id)}|${esc(x.id)}" title="${x.id === r.pinMail ? '대표 메일 고정을 풉니다' : '기록 카드에 늘 보이게 고정합니다'}">${x.id === r.pinMail ? '대표 해제' : '대표로'}</button>${(x.files || []).length ? `<div class="hint">첨부: ${esc(x.files.join(', '))}</div>` : ''}</li>`).join('')}</ul></details>`;
}
function mailThreadsList(){ const seen = new Set(db.mailSeen); return threadsOf((mailCache || []).filter(m => !seen.has(m.id))); }
function threadsOf(list){
  const groups = new Map();
  list.forEach(m => {
    const k = threadKey(m.subject) || m.id;
    if(!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  });
  [...groups.keys()].forEach(k => { const b = keyBase(k); if(b && b !== k && groups.has(b)){ groups.get(b).push(...groups.get(k)); groups.delete(k); } });   // 꼬리에 번호만 덧붙인 회신 → 원래 대화 (11/13 f)
  return [...groups.entries()].map(([key, ms]) => { ms.sort((a, b) => a.date < b.date ? -1 : 1); return {key, ms, last:ms[ms.length - 1]}; })
    .sort((a, b) => a.last.date < b.last.date ? 1 : -1);
}

/* ---------- 미연결 줄이기 (11/13 f) ----------
   ① 대화 묶기: 직원이 원래 제목 끝에 B/L·작업번호만 덧붙여 회신하면('… 출항예정) / EASPH2645SB5024') 원래 대화로 본다.
      같은 원래 제목에 서로 다른 꼬리가 둘 이상이면(‘수출신고필증 발급 / 26-06-1’, ‘… / 26-07’처럼 제목을 건마다 재사용) 묶지 않는다.
   ② 업체 추정(inferClient): 업체를 못 알아본 대화를, 업체가 정해진 기록·대화에서 모은 근거로 정한다.
      - 같은 번호: 제목·첨부의 B/L·신고번호·PO·인보이스·작업번호·운송장이 한 업체 기록·대화에만 있음
      - 주고받은 주소: 받은 메일은 보낸 사람, 보낸 메일은 받는 사람. 회사 도메인(무료 메일은 주소 전체)이 한 업체 대화에만 2번 이상 나옴.
        물류·포워더·공공기관 도메인(이름에 logis·cargo·freight·trans·shipping·express·line…, go.kr·or.kr, 연락처 DB의 도메인)은 쓰지 않는다.
      - 수하인 이름: 포워더 제목 'C/TOSTEM'처럼, 업체가 정해진 대화에 나온 영문 수하인 이름
      업체명이 두 곳 똑같이 걸린 대화(포워더명+화주명)는 그 두 업체 안에서만 고른다.
   ③ 같은 번호 연결(threadTokenRecord): B/L·신고번호가 없어도 PO·인보이스·작업번호·운송장이 진행 중(또는 20일 안에 끝난) 기록 하나에만 있으면 그 기록에 붙인다. */
function threadKeysOf(subject){ const a = threadKey(subject), b = threadKeyV1(subject); return a === b ? [a] : [a, b]; }
function threadRecId(subject){
  const map = db.mailThreads || {};
  for(const k of threadKeysOf(subject)) if(map[k]) return map[k];
  const b = keyBase(threadKey(subject));
  return b && map[b] ? map[b] : '';
}
let keyMemo = {src:null, n:-1, base:new Map()}, mxHold = 0;                 // mxHold: 자동 연결·접수를 도는 동안은 색인을 다시 만들지 않음(한 번 만든 것으로)
function holdIdx(fn){ if(!mxHold && mailCache) mailIdx(); mxHold++; try{ return fn(); } finally { mxHold--; } }   // 시작할 때 한 번 새로 만들고 붙잡음
let ntMemo = {t:-1, o:null, n:0};                                         // 12/20 P2 성능: 대화 연결 수는 한 번 그리는 동안 한 번만 셈(연결 표가 바뀌면 다시)
function keyBase(k){
  const tn = typeof tickNo === 'function' ? tickNo() : -2;
  if(mxHold && keyMemo.src === mailCache) return keyMemo.base.get(k) || '';   // 자동 연결·접수 중에는 예전에도 다시 만들지 않았음
  if(ntMemo.t !== tn || ntMemo.o !== db.mailThreads || tn === -2) ntMemo = {t:tn, o:db.mailThreads, n:Object.keys(db.mailThreads || {}).length};
  const nT = ntMemo.n;
  if(keyMemo.src !== mailCache || (keyMemo.n !== nT && !mxHold)){
    const all = new Set([...(mailCache || []).map(m => threadKey(m.subject)), ...Object.keys(db.mailThreads || {})].filter(Boolean)), vars = new Map();
    all.forEach(key => { const w = key.split(' '); for(let i = w.length - 1; i >= 1; i--){ const p = w.slice(0, i).join(' '); if(p.length >= 12 && all.has(p) && /\d/.test(w.slice(i).join(' '))){ if(!vars.has(p)) vars.set(p, new Set()); vars.get(p).add(key); } } });
    const base = new Map();
    vars.forEach((set, p) => { if(set.size === 1){ const k1 = [...set][0]; if(!base.has(k1) || base.get(k1).length < p.length) base.set(k1, p); } });
    keyMemo = {src:mailCache, n:nT, base};
  }
  return keyMemo.base.get(k) || '';
}
/* 제목·첨부에서 찾는 번호: B/L·신고번호·PO·인보이스·작업번호·운송장 (영문+숫자 4자리 이상, 숫자만이면 8자리 이상). 전화·사업자번호·날짜·파일 시각은 뺀다 */
/* 12/20 ①: 이름표가 붙은 인보이스·PO 번호 — 'CI. 1/123456', 'C/I NO: 1-123456', 'INVOICE# A123', 'P/O 1234567'.
   번호가 짧거나 '/'가 들어 있어 일반 번호 규칙(숫자만이면 8자리 이상)에 걸리지 않게 이름표째로 'IV#…'·'PO#…' 키를 만든다(숫자 4개 이상) */
const LABEL_REF = /(?:^|[^A-Z0-9])(C\/?I|INV(?:OICE)?|P\/?O)(?![A-Z])(?:\s*NO)?[\s.:#-]*([A-Z0-9][A-Z0-9\/-]{2,}[A-Z0-9])/g;
function labelRefs(text){
  const out = [], s = String(text || '').toUpperCase(); let m;
  LABEL_REF.lastIndex = 0;
  while((m = LABEL_REF.exec(s))){ const num = m[2].replace(/[\/-]/g, ''); if((num.match(/\d/g) || []).length < 4) continue; const kind = m[1][0] === 'P' ? 'PO' : 'IV'; out.push({kind, key:kind + '#' + num, no:m[2]}); }
  return out;
}
function refTokens(text){
  const out = new Set(labelRefs(text).map(x => x.key));
  String(text || '').toUpperCase().split(/[\s_\/|,;:()\[\]<>'"#*+=~]+/).forEach(w => (w.match(/[A-Z0-9][A-Z0-9-]{4,}[A-Z0-9]/g) || []).forEach(x => {
    if(/^\d{2,4}-\d{3,4}-\d{4}$|^\d{3}-\d{2}-\d{5}$|^(19|20)\d{2}-?\d{2}-?\d{2}$/.test(x)) return;
    const k = x.replace(/-/g, ''), d = (k.match(/\d/g) || []).length;
    if(d < 4 || k.length < 6 || BOGUS_REF.test(k) || /^(IMAGE|IMG|DSC|SCAN|SCN|KAKAOTALK)\d/.test(k)) return;
    if(d === k.length && (k.length < 8 || /^(19|20)\d{6}$/.test(k) || /^1[6-9]\d{11}$/.test(k))) return;
    if(/^\d+(EA|PCS|KG|CBM|PLT|CT|BOX|ROLL|SET)$/.test(k)) return;
    out.add(k);
  }));
  return [...out];
}
function docFiles(m){ return realFiles(m).filter(f => !IMG_FILE.test(f)); }
function threadTokens(t){ return [...new Set(t.ms.flatMap(m => refTokens([m.subject, docFiles(m).join(' '), m.bl, m.declNo].join(' '))))]; }
/* 상대방 주소: 받은 메일은 보낸 사람(대표 전달이면 원래 보낸 사람), 직원이 보낸 메일은 받는 사람 */
const LOGI_DOM = /logi|cargo|freight|trans|forward|shipping|express|marine|airsea|aerosea|ocean|line\.|lines|navi|customs|hanbiro|\.go\.kr$|\.or\.kr$|ktnet|bill|hometax|dhl|fedex|ups\.com|tnt|kmtc|maersk|msc|cosco|evergreen|hmm21|sinokor|heung-?a|dsv|kuehne|schenker|expeditors|nippon|yusen|kintetsu/;
function mailPeers(m){
  const pick = s => (String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []).filter(a => !isOwn(a));
  return (!isOwn(m.from) || m.fwdFrom) ? pick(m.fwdFrom || m.from).slice(0, 1) : pick(m.to).slice(0, 2);
}
let mxMemo = {stamp:'', v:null}, mcMemo = {sig:'', src:null, m:new Map()};
let mxKey = '';
function mailIdx(){
  if(mxMemo.v && mxMemo.src === mailCache && (mxHold || mxKey === tickKey() + '|' + (mailCache ? mailCache.length : -1))) return mxMemo.v;   // 12/09 속도: 한 번 그리는 동안·붙잡는 동안은 다시 셈하지 않음
  mxKey = tickKey() + '|' + (mailCache ? mailCache.length : -1);
  const stamp = [mailCache ? mailCache.length : -1, db.records.length, db.records.reduce((n, r) => n + (r.mails || []).length + (r.clientId ? r.clientId.length : 0), 0), db.clients.length, db.clients.map(c => (c.keyword || '') + (c.contacts || []).length).join('').length, Object.keys(db.mailClient || {}).length].join('|');
  if(mxMemo.v && mxMemo.src === mailCache && (mxMemo.stamp === stamp || mxHold)) return mxMemo.v;
  const logi = new Set((db.contacts || []).map(p => (String(p.email || '').toLowerCase().split('@')[1] || '').trim()).filter(Boolean));
  const peerKey = a => { const d = a.split('@')[1] || ''; if(!d || logi.has(d) || LOGI_DOM.test(d)) return ''; return FREE_MAIL.includes(d) ? a : '@' + d; };
  const tok = new Map(), addr = new Map(), cnee = new Map(), recTok = new Map();
  const vote = (map, k, cid, src) => { if(!k) return; if(!map.has(k)) map.set(k, new Map()); const m = map.get(k); if(!m.has(cid)) m.set(cid, new Set()); m.get(cid).add(src); };
  const byId = new Map((mailCache || []).map(m => [m.id, m]));
  const recent = addPeriod(today(), -20, 'd'), recent90 = addPeriod(today(), -90, 'd');
  db.records.forEach(r => {
    const ms = (r.mails || []).map(x => byId.get(x.id) || {subject:x.subject, from:x.from, attachments:x.files || []});
    const toks = new Set([...[r.bl, r.refNo, ...(r.refs || []).map(x => x.no)].filter(Boolean).flatMap(x => refTokens(x)), ...ms.flatMap(m => refTokens([m.subject, docFiles(m).join(' ')].join(' ')))]);
    const live = r.status !== '완료' || (r.date || '') >= recent, live90 = r.status !== '완료' || (r.date || '') >= recent90;   // 12/20 ①: 인보이스 번호는 90일 안에 끝난 기록까지
    toks.forEach(k => { if(r.clientId) vote(tok, k, r.clientId, 'r' + r.id); if(!k.startsWith('PO#') && (live || (live90 && k.startsWith('IV#')))){   /* 12/20 P0-05: PO 번호만으로는 기록에 붙이지 않음(분할 선적) */ if(!recTok.has(k)) recTok.set(k, new Set()); recTok.get(k).add(r.id); } });
    if(!r.clientId) return;
    if(isFwdClient(db.clients.find(c => c.id === r.clientId))) return;
    ms.forEach(m => { mailPeers(m).forEach(a => vote(addr, peerKey(a), r.clientId, 'r' + r.id)); consigneeNames(m.subject).forEach(n => vote(cnee, n.toUpperCase(), r.clientId, 'r' + r.id)); });
  });
  const mcl = db.mailClient || {}, csig = db.clients.map(c => c.id + (c.keyword || '') + (c.contacts || []).map(p => p.email || '').join('')).join('|');
  if(mcMemo.sig !== csig || mcMemo.src !== mailCache) mcMemo = {sig:csig, src:mailCache, m:new Map()};
  threadsOf(mailCache || []).forEach(t => {
    const id = mcl[t.key];
    let c = id && db.clients.find(x => x.id === id);
    if(!c){ const mm = mcMemo.m.get(t.key); if(mm && mm.n === t.ms.length) c = mm.c; else { c = matchClient(t.ms); mcMemo.m.set(t.key, {n:t.ms.length, c}); } }
    if(!c) return;
    threadTokens(t).forEach(k => vote(tok, k, c.id, 't' + t.key));
    const fw = isFwdClient(c);                                              // 포워더 업체 대화의 수하인·주소는 그 포워더 것이 아님
    t.ms.forEach(m => { if(!fw) mailPeers(m).forEach(a => vote(addr, peerKey(a), c.id, 't' + t.key)); if(!fw) consigneeNames(m.subject).forEach(n => vote(cnee, n.toUpperCase(), c.id, 't' + t.key)); });
  });
  mxMemo = {stamp, src:mailCache, v:{tok, addr, cnee, recTok, peerKey, info:new Map()}};
  return mxMemo.v;
}
/* 근거 하나가 한 업체만 가리키면 그 업체, 근거끼리 서로 다른 업체를 가리키면 정하지 않는다 */
function inferClient(t, ix){
  const cands = (() => { const txt = t.ms.map(mailHead).join(' '); return typeof clientCands === 'function' ? clientCands(txt) : []; })();
  const ok = cid => !cands.length || cands.some(c => c.id === cid);
  const one = (map, keys, minSrc) => {
    const hit = new Map(); let why = '';
    keys.forEach(k => { const m = map.get(k); if(!m || m.size !== 1) return; const [cid, srcs] = [...m.entries()][0]; if(srcs.size < minSrc) return; hit.set(cid, (hit.get(cid) || 0) + srcs.size); if(!why) why = k; });
    return hit.size === 1 && ok([...hit.keys()][0]) ? {cid:[...hit.keys()][0], why} : null;
  };
  const rs = [['ref', one(ix.tok, threadTokens(t), 1)], ['addr', one(ix.addr, [...new Set(t.ms.flatMap(mailPeers).map(ix.peerKey).filter(Boolean))], 2)],
    ['cnee', one(ix.cnee, [...new Set([...t.ms.flatMap(m => consigneeNames(m.subject)).map(n => n.toUpperCase()), ...cneeWords(t, ix)])], 1)]].filter(x => x[1]);
  if(!rs.length || new Set(rs.map(x => x[1].cid)).size > 1) return {c:null, how:'', why:rs.length > 1 ? '근거끼리 업체가 다름' : ''};   // 근거가 서로 다른 업체를 가리키면 정하지 않음
  return {c:db.clients.find(c => c.id === rs[0][1].cid) || null, how:rs[0][0], why:rs[0][1].why};
}
/* 포워더로 등록된 업체(업종에 '포워더·물류·운송·해운' 등): 그 업체 메일의 수하인·화주는 다른 업체일 수 있다 */
function isFwdClient(c){ return !!c && /포워더|포워딩|물류|운송|해운|항공화물|forward|logis|shipping|freight/i.test(`${c.industry || ''} ${c.name || ''}`); }
function cneeClient(t, ix){
  if(threadIO(t.ms) === 'E') return null;                                  // 11/22 ①: 수출의 수하인은 해외 구매자 — 화주 근거로 쓰지 않음
  const names = [...new Set(t.ms.flatMap(m => consigneeNames(m.subject)))];
  for(const n of names){
    const c = findClient(n);
    if(c && !isFwdClient(c)) return {c, why:`C/${n}`};
    const m = ix.cnee.get(n.toUpperCase());
    if(m && m.size === 1){ const c2 = db.clients.find(x => x.id === [...m.keys()][0]); if(c2 && !isFwdClient(c2)) return {c:c2, why:`C/${n}`}; }
  }
  return null;
}
/* 수하인 이름이 'C/' 없이 제목에 나올 때('ORDER REQUEST - TOSTEM -', 'AN - TOSTEM CO., LTD'): 배운 이름(4자 이상, 한 업체만) 중 제목에 단어로 있는 것 */
function cneeWords(t, ix){
  const subj = t.ms.map(m => m.subject || '').join(' ').toLowerCase(), out = [];
  ix.cnee.forEach((m, name) => { if(name.length >= 4 && m.size === 1 && hasWord(subj, name.toLowerCase())) out.push(name); });
  return out;
}
const HOW_LABEL = {ref:'같은 번호', addr:'주고받은 주소', cnee:'수하인 이름', manual:'직원 지정'};
/* 같은 번호로 기록 하나 찾기: 그 번호가 든 진행 중(또는 20일 안에 끝난) 기록이 하나뿐이고, 대화의 업체와 맞을 때 */
function threadTokenRecord(t){
  const ix = mailIdx(), ids = new Set(); let why = '';
  threadTokens(t).forEach(k => { const s = ix.recTok.get(k); if(!s || s.size > 1) return; s.forEach(id => ids.add(id)); if(!why) why = k; });
  if(ids.size !== 1) return null;
  const r = db.records.find(x => x.id === [...ids][0]);
  if(!r) return null;
  const c = threadClient(t);
  if(c && r.clientId && c.id !== r.clientId) return null;
  if(c && why.startsWith('IV#')){ const io = threadDir(t, c), code = caseCode(r.type); if(io && (code === 'E' || code === 'I') && io !== code) return null; }   // 12/20 P0-05: 인보이스가 같아도 수출입 반대 건은 붙이지 않음
  return {r, why};
}
/* 서명 이미지 B/L 오류 바로잡기 (11/13 f, 한 번): 기록의 B/L·식별번호가 'LW000000'·해시 꼴이면 지우고,
   그 번호로 잘못 붙은 메일(같은 번호·같은 대화가 아닌 것)을 떼어 다시 연결되게 한다. 뗀 기록은 확인 알림으로 알린다. */
/* 11/16 업무 유형 한 번 다시 보기: 자동으로 만든 기록 중 ① 신고번호 끝자리·필증·필증 송부 메일과 유형이 다르면 고침
   ② 제목·메일 제목 단서가 분명히(점수 차 3 이상) 다른 쪽이면 고침 ③ 애매하면 확인함 '업무 유형 확인'(r.typeChk)으로 */
function fixTypes(force){
  if(db.settings.typeFix === '20261209' && !force) return {n:0, chk:0};   // 12/09: 미정·상담 유형이 생겨 한 번 더
  let n = 0, chk = 0;
  db.records.forEach(r => {
    if(!typeAuto(r)){                                                     // 11/16 c: 직접 만든·가져온 기록도 신고번호 끝자리(X/M)·필증과 수입·수출이 반대면 정정 — 사람이 그 유형으로 바꾼 기록은 확인함
      const hd = declIO(r), cc = caseCode(r.type);
      if(!hd || !['I', 'E'].includes(cc) || cc === hd || (CASE_CODE[r.type] && !['수입통관', '수출신고'].includes(r.type))) return;   // 요건확인·화학물질 등 특수 유형은 그대로
      const to = hd === 'E' ? '수출신고' : '수입통관', mine = (r.history || []).some(h => h.by && /(^|, )유형 [^,]* → /.test(h.text || ''));
      if(mine){ r.typeChk = {to, why:'신고번호 끝자리·필증과 수입·수출이 다름', at:today()}; chk++; }
      else if(retypeRecord(r, to, '신고번호 끝자리·필증')) n++;
      return;
    }
    const subj = [r.title, ...(r.mails || []).slice(0, 8).map(m => m.subject)].filter(Boolean).join(' '), body = String(r.summary || '');
    const cmk = (r.mails || []).map(m => certMail({...m, files:m.files || []})).filter(Boolean).map(x => x.kind).find(k => k === 'E' || k === 'I');
    const hard = declIO(r) || cmk || '';
    const want = hard ? (hard === 'E' ? '수출신고' : '수입통관') : guessType(subj + ' ' + body, r.clientId, subj);
    if(!want || want === r.type) return;
    const io = classifyIO(subj, body, r.clientId, hard);
    const special = !['수입통관', '수출신고'].includes(want);
    /* 12/09: 예전 '업체가 많이 한 특수 업무' 대체로 붙은 유형(요건확인·화학물질 등)인데 제목에 그 업무 단서가 없으면 미정·상담으로 바로 고침(메일 접수 기록만) */
    const fbOld = ['요건확인·검역', '화학물질', '품목분류', '관세환급', '외환신고', 'AEO'].includes(r.type) && !(r.tags || []).includes('자동수집');
    const spOld = SPECIAL_TYPE.find(([ty]) => ty === r.type);
    if(!hard && fbOld && ['상담', '수입·수출 미정'].includes(want) && !(spOld && spOld[1].test(subj))){ if(retypeRecord(r, want, `제목에 ${r.type} 단서 없음`)) n++; return; }
    if(hard || (io.sure && !special)){ if(retypeRecord(r, want, hard ? (declIO(r) ? '신고번호·필증' : '필증 송부 메일') : io.why)) n++; }
    else { r.typeChk = {to:want, why:special ? '제목에 그 업무 요청' : (io.why || '제목 단서'), at:today()}; chk++; }
  });
  db.settings.typeFix = '20261209';
  return {n, chk};
}
/* 11/16 b: 공용 주소 — 이 주소(도메인)에서 온 메일 제목에 다른 업체(포워더 아님)가 2통 이상 적혀 있으면 여러 화주 일을 보내는 대행사·포워더 주소 */
function sharedKey(key, cid){
  if(!mailCache || !key) return false;
  const k = String(key).toLowerCase(), hit = a => { a = String(a || '').toLowerCase(); return k.startsWith('@') ? a.includes(k) : a.includes(k); };
  let n = 0;
  for(const m of mailCache){
    const from = isOwn(m.from) && !m.fwdFrom ? '' : (m.fwdFrom || m.from), to = isOwn(m.from) && !m.fwdFrom ? m.to : '';
    if(!hit(from) && !hit(to)) continue;
    const sc = subjClient([m]);
    if(sc && sc.id !== cid && ++n >= 2) return true;
  }
  return false;
}
function clientAutoRec(r){ return (r.createdBy === 'auto' || (r.tags || []).includes('자동접수') || (r.tags || []).includes('자동수집')) && !(r.history || []).some(h => h.by && /(^|, )업체 [^,]* → /.test(h.text || '')); }
/* 11/16 b (한 번): ① 메일로 배운 검색어·자동 담당자 중 공용 주소는 빼거나 후보로 ② 그 주소 때문에 엉뚱한 업체로 자동 접수된 기록을 제목의 업체로 옮김 */
function fixSharedAddr(force){
  if(!mailCache || (db.settings.addrFix === '20261116b' && !force)) return {kw:0, cc:0, rec:0, list:[]};
  let kw = 0, cc = 0, rec = 0; const list = [];
  db.clients.forEach(c => {
    const lk = new Set((c.learned || []).map(x => String(x.key).toLowerCase()));
    const drop = kwList(c).filter(k => lk.has(k) && sharedKey(k, c.id));
    if(drop.length){
      c.keyword = String(c.keyword || '').split(/[,;\n]/).map(x => x.trim()).filter(x => x && !drop.includes(x.toLowerCase())).join(', ');
      c.learned = (c.learned || []).filter(x => !drop.includes(String(x.key).toLowerCase())); c.kwOff = [...new Set([...(c.kwOff || []), ...drop])];
      c.bizHist = [...(c.bizHist || []), {at:nowIso(), by:'', how:'공용 주소 정리(여러 업체 일을 보내는 주소)', changes:drop.map(k => ({k:'검색어', old:k, nw:''}))}].slice(-20);
      kw += drop.length; list.push(`${c.name} 검색어 ${drop.join(', ')}`);
    }
    kwList(c).filter(k => k.startsWith('@') && !lk.has(k) && sharedKey(k, c.id)).forEach(k => list.push(`${c.name} 직접 넣은 검색어 ${k}는 다른 업체 일도 보내는 주소 — 업체 창에서 확인`));
    const own = clientOwnDomains(c);
    (c.contacts || []).forEach(p => {
      if(!contactOk(p)) return;
      const e = String(p.email || '').toLowerCase(), d = e.split('@')[1] || '';
      if(!d || own.includes(d)) return;
      if(sharedKey(FREE_MAIL.includes(d) ? e : '@' + d, c.id)){ p.st = 'cand'; cc++; list.push(`${c.name} 담당자 ${e} → 후보`); }
    });
  });
  const mc = db.mailClient || {};
  db.records.forEach(r => {
    if(!r.clientId || !clientAutoRec(r)) return;
    if((r.mails || []).some(m => [threadKey(m.subject || ''), ...threadKeysOf(m.subject || '')].some(k => mc[k] === r.clientId))) return;   // 직원이 지정한 대화
    const ms = [{subject:r.title || ''}, ...(r.mails || []).map(m => ({subject:m.subject || ''}))];
    const x = subjClient(ms), y = db.clients.find(c => c.id === r.clientId);
    if(!x || !y || x.id === y.id || namedIn(ms.map(m => m.subject).join(' '), y)) return;
    if((r.certs || []).some(cd => { const pc = typeof certParty === 'function' ? certParty(cd) : null; return pc && pc.id === y.id; })) return;   // 필증 화주가 지금 업체면 그대로
    r.clientId = x.id; if(!r.assignee) r.assignee = clientAssignee(x.id) || '';
    if(r.itemId && !db.items.some(i => i.id === r.itemId && i.clientId === x.id)) r.itemId = '';
    if(isFwd(y) && !r.via){ r.via = y.id; }
    addHist(r, `거래 업체 자동 정정: ${y.name} → ${x.name} (제목의 업체명 — ${y.name}로 잡힌 주소가 다른 업체 일도 보냄)`); r.updatedAt = nowIso();
    rec++; list.push(`${r.caseNo || ''} ${y.name} → ${x.name}`);
  });
  db.settings.addrFix = '20261116b';
  return {kw, cc, rec, list};
}
/* 11/16 e 월별납부: 우리가 업체에 '월별납부고지서'를 보낸 메일 → 그 업체를 월별납부로(직접 지정이 우선), 고지서 송부 이력(c.payAuto.notices).
   기록에 '개별납부고지서·개별화물 사후납부' 메일이 있으면 그 건만 개별 납부(r.payKind 'single'). 매번 메일을 불러올 때 다시 봄(가벼움) */
function fixPayModes(){
  if(!mailCache) return {cl:0, rec:0};
  const hit = new Map();
  mailCache.forEach(m => {
    if(!isOwn(m.from) || m.fwdFrom) return;
    const t = `${m.subject || ''} ${(m.attachments || []).join(' ')}`;
    if(!MONTHLY_NOTICE.test(t)) return;
    const c = matchClient([m]); if(!c) return;
    if(!hit.has(c.id)) hit.set(c.id, []);
    const mon = (String(m.subject || '').match(/(\d{2})\s*[-.년]\s*(\d{1,2})\s*월/) || []);
    hit.get(c.id).push({date:String(m.date || '').slice(0, 10), month:mon[1] ? `20${mon[1]}-${String(mon[2]).padStart(2, '0')}` : String(m.date || '').slice(0, 7), subject:String(m.subject || '').slice(0, 120), mid:m.id});
  });
  let cl = 0, rec = 0;
  hit.forEach((ns, cid) => {
    const c = db.clients.find(x => x.id === cid); if(!c) return;
    const old = c.payAuto || {}, notices = [...(old.notices || [])];
    ns.forEach(n => { if(!notices.some(x => x.mid === n.mid)) notices.push(n); });
    notices.sort((a, b) => a.date.localeCompare(b.date));
    const last = notices[notices.length - 1].date;
    if(old.mode !== 'monthly'){ cl++; if(typeof logProc === 'function') logProc('move', `월별납부 업체로 판단: ${c.name} (월별납부고지서 메일 ${last})`); }
    c.payAuto = {mode:'monthly', at:old.at || today(), last, notices:notices.slice(-24)};
  });
  db.records.forEach(r => {
    if(r.payKind === 'single' || !isImp(r)) return;
    if((r.mails || []).some(m => SINGLE_NOTICE.test(`${m.subject || ''} ${(m.files || []).join(' ')}`))){ r.payKind = 'single'; addHist(r, '관세 납부: 개별 납부(개별납부고지서·사후납부 안내 메일) — 납부기한 수리일부터 15일'); rec++; }
  });
  return {cl, rec};
}
/* 관세 납부기한을 납부 방식에 맞춤: 월별납부 = 수리일 + 15일이 속한 달의 말일, 그 외 = 수리일 + 15일 (처리 안 된 기한만) */
function fixDutyDues(){
  let n = 0;
  db.records.forEach(r => (r.deadlines || []).forEach(d => {
    if(d.done || d.kind !== '관세 납부기한') return;
    if(!dutyNeedsPay(r)){                                                 // 11/17 부가세 납부유예 + 관세 0 → 납부할 세액 없음
      const vd = vatDeferOf(r);                                           // 11/19: 납부유예가 아니라 총세액 0(감면 등)인 건은 그렇게 적음
      Object.assign(d, {done:true, doneAt:today(), note:vd ? '부가세 납부유예 · 관세 0 — 납부할 세액 없음' : '총세액 0(감면 등) — 납부할 세액 없음'}); n++;
      addHist(r, vd ? `관세 납부기한 정리: 부가세 납부유예(${vd.src || ''})·관세 0 — 수입 때 낼 세액 없음` : `관세 납부기한 정리: 총세액 0(감면 등${r.tax && r.tax.src ? ', ' + r.tax.src : ''}) — 수입 때 낼 세액 없음`); return;
    }
    if(!d.base) return;
    const want = dutyDue(r, d.base), note = dutyNote(r);
    if(d.due !== want){ d.due = want; n++; }
    if(note) d.note = note; else delete d.note;
  }));
  return n;
}
/* 데이터 줄이기 (11/14, 한 번): 기록에 붙은 메일의 첨부 이름에서 서명 이미지를 빼고 6개까지 */
function trimMailFiles(){
  if(db.settings.mailTrim === '20261114') return 0;
  let n = 0;
  db.records.forEach(r => (r.mails || []).forEach(x => { const f = x.files || []; const g = f.filter(v => !INLINE_IMG.test(String(v).trim())).slice(0, 6); if(g.length !== f.length){ x.files = g; n++; } }));
  db.settings.mailTrim = '20261114';
  return n;
}
function fixBogusLinks(){
  if(!mailCache || db.settings.mailFix === '20261113f') return 0;
  db.settings.mailFix = '20261113f';
  const byId = new Map(mailCache.map(m => [m.id, m]));
  let fixed = 0;
  db.records.forEach(r => {
    let bad = false;
    if(r.bl && BOGUS_REF.test(refKey(r.bl))){ addHist(r, `B/L ‘${r.bl}’ 지움 — 메일 서명 이미지 이름을 B/L로 잘못 읽은 값`); r.bl = ''; bad = true; }
    if((r.refs || []).some(x => BOGUS_REF.test(refKey(x.no)))){ r.refs = r.refs.filter(x => !BOGUS_REF.test(refKey(x.no))); bad = true; }
    if(!bad || !(r.mails || []).length) return;
    const ms = r.mails.slice().sort((a, b) => a.date < b.date ? -1 : 1);
    // 신고번호·식별번호는 잘못 붙은 필증 메일에서 왔을 수 있어 근거로 쓰지 않는다 — 처음 메일의 대화, B/L, 케이스 번호만
    const keys = new Set([r.bl].filter(Boolean).map(refKey));
    const okKeys = new Set(threadKeysOf(ms[0].subject));
    const toksOf = x => { const m = byId.get(x.id) || {subject:x.subject, attachments:x.files}; return refTokens([m.subject, docFiles(m).join(' '), mailDecl(m)].join(' ')); };
    const related = x => toksOf(x).some(k => keys.has(k)) || (r.caseNo && String(x.subject || '').includes(r.caseNo));
    for(let pass = 0; pass < 3; pass++) ms.forEach(x => { if(related(x) || threadKeysOf(x.subject).some(k => okKeys.has(k))) threadKeysOf(x.subject).forEach(k => okKeys.add(k)); });
    const drop = ms.filter(x => !threadKeysOf(x.subject).some(k => okKeys.has(k)) && !related(x));
    if(!drop.length) return;
    const dropIds = new Set(drop.map(x => x.id));
    const keptT = new Set(ms.filter(x => !dropIds.has(x.id)).flatMap(toksOf)), dropT = new Set(drop.flatMap(toksOf));
    const wrong = no => { const k = refKey(no); return dropT.has(k) && !keptT.has(k); };   // 뗀 메일에만 있던 번호
    const wr = (r.refs || []).filter(x => wrong(x.no));
    if(wr.length){ r.refs = r.refs.filter(x => !wr.includes(x)); addHist(r, `식별번호 ${wr.map(x => x.no).join(', ')} 지움 (잘못 붙은 메일에서 온 번호)`); }
    if(r.refNo && wrong(r.refNo)){ addHist(r, `신고번호 ${r.refNo} 지움 (잘못 붙은 메일에서 온 번호)`); r.refNo = ''; }
    r.mails = r.mails.filter(x => !dropIds.has(x.id));
    db.mailSeen = db.mailSeen.filter(id => !dropIds.has(id));
    Object.keys(db.mailThreads || {}).forEach(k => { if(db.mailThreads[k] === r.id && !okKeys.has(k)) delete db.mailThreads[k]; });
    addHist(r, `잘못 붙은 메일 ${drop.length}통 뗌 (서명 이미지 번호를 B/L로 읽은 오류) — 단계·신고번호가 그 메일로 바뀌었는지 확인`);
    if(typeof addAlert === 'function') addAlert({key:'mailfix-' + r.id, kind:'mailfix', title:`잘못 붙은 메일 ${drop.length}통을 뗐습니다 — ${clientName(r.clientId)} ${r.title || ''}`.slice(0, 120),
      text:`메일 서명 이미지 이름(LW000000 등)을 B/L로 읽어 다른 업무 메일이 이 기록에 붙어 있었습니다. 뗀 메일은 다시 맞는 기록에 붙습니다.\n단계(수리·통관)·신고번호가 뗀 메일의 필증으로 바뀌지 않았는지 확인하세요: ${drop.slice(0, 5).map(x => x.subject).join(' / ').slice(0, 300)}`, ttype:'rec', tid:r.id});
    r.updatedAt = nowIso(); fixed++;
  });
  return fixed;
}
function findThread(key){ return mailThreadsList().find(t => t.key === key); }
function viewMail(){
  const cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token) return `<h2>customs@ 메일</h2>
    <div class="setup"><p>한비로 customs@bsgc.co.kr로 들어온 메일을 업무 기록과 연결합니다. 사무실 PC의 메일 수집기와 Apps Script 연동이 필요합니다.</p>
    <p class="hint">설치 순서는 README의 ‘customs@ 메일 수집’을 보세요.</p>
    <button class="primary" data-open-data>데이터 메뉴 열기</button></div>`;
  const all = mailThreadsList().map(t => ({...t, f:threadFlags(t)})), olds = all.filter(t => t.f.old), refs0 = all.filter(t => !t.f.old && t.f.ref);
  const ths = all.filter(t => !t.f.old && !t.f.ref).sort((a, b) => (b.f.request - a.f.request) || (b.f.ageH >= OVERDUE_H) - (a.f.ageH >= OVERDUE_H) || (a.last.date < b.last.date ? 1 : -1));
  return `<header class="client-head"><div><h2>customs@ 메일</h2><p class="client-meta">최근 60일 customs@ 메일 중 아직 기록과 연결하지 않은 대화 ${ths.length}건입니다${refs0.length ? ` (반송·세금계산서·내역서·견적 같은 참고 메일 ${refs0.length}건은 아래에 따로)` : ''}. 케이스 번호, 이미 붙인 대화의 회신, B/L·신고번호·PO·인보이스·작업번호로 기록이 하나로 정해지면 자동으로 붙고, 업체 이름이 없어도 같은 번호·주고받은 주소·수하인 이름으로 업체를 추정해 자동 접수합니다.</p></div>
      <div class="client-act"><label class="inline">누락 경고 기준일 <input type="date" id="mailWatch" value="${esc(mailWatchFrom())}"></label><button class="ghost" data-mail-audit title="업체를 알아보지 못한 메일·자료에서 업체 후보 찾기">업체 미인식 점검</button><label class="inline" title="이 날짜 이후 메일 중 기록이 없는 업무(필증·의뢰·A/N·선적 서류·청구서·정산서)를 찾아 한 번에 접수합니다. 목록에서 정리(무시)한 메일도 다시 봅니다.">놓친 건 <input type="date" id="mailBackfillFrom" value="${esc(db.settings.mailBackfillFrom || addPeriod(today(), -45, 'd'))}"></label><button class="ghost" data-mail-backfill${mailLoading ? ' disabled' : ''}>일괄 접수</button><button class="primary" data-mail-load${mailLoading ? ' disabled' : ''}>${mailLoading ? '불러오는 중…' : '새로 불러오기'}</button></div></header>
    ${mailErr ? `<p class="msg">${esc(mailErr)}</p>` : ''}
    <div class="narrow">
    ${mailCache === null ? '<p class="empty">‘새로 불러오기’를 누르면 메일 색인에서 가져옵니다.</p>'
      : ths.length ? ths.map(t => { const m = t.last, c = t.f.client, over = t.f.ageH >= OVERDUE_H;
        const refs = [...new Set(t.ms.flatMap(x => [...mailBLs(x).map(b => `B/L ${b}`), x.declNo && `신고 ${x.declNo}`].filter(Boolean)))];
        const files = [...new Set(t.ms.flatMap(x => x.attachments || []))];
        const people = [...new Set(t.ms.map(x => x.fwdFrom ? `전달: ${x.fwdFrom}` : (x.fromName || x.from)))];
        const first = t.ms[0];
        const openRecs = c ? db.records.filter(r => r.clientId === c.id && r.status !== '완료' && r.status !== '보류').sort(byDateDesc).slice(0, 3) : [];
        return `<article class="rec${over ? ' overdue' : ''}">
        <div class="rec-date">${esc(String(m.date).slice(0, 10))}<small>${t.ms.length > 1 ? `${t.ms.length}통 · ${esc(String(first.date).slice(5, 10))}~` : esc(String(m.date).slice(11, 16))}</small></div>
        <div class="rec-body"><h4>${esc(m.subject || '(제목 없음)')}</h4>
          <div class="rec-meta">${t.f.request ? '<span class="tag new">새 의뢰 후보</span>' : ''}${t.ms.some(certMail) ? `<span class="tag new" title="직원이 필증을 보낸 대화입니다. 업체를 알아보면 다음 불러오기 때 자동 접수됩니다.">필증 송부됨${c ? '' : ' · 업체 지정 필요'}</span>` : ''}${over ? `<span class="tag warn">${Math.floor(t.f.ageH / 24) ? Math.floor(t.f.ageH / 24) + '일' : Math.floor(t.f.ageH) + '시간'} 미연결</span>` : ''}<span>${esc(people.slice(0, 4).join(', '))}${people.length > 4 ? ` 외 ${people.length - 4}명` : ''}</span>${c ? `<span class="tag"${t.f.how && t.f.how !== 'manual' ? ` title="업체 추정 근거: ${esc(HOW_LABEL[t.f.how] || t.f.how)}${t.f.howWhy ? ' — ' + esc(t.f.howWhy) : ''}. 틀리면 ‘업체 변경’"` : ''}>${esc(c.name)}${t.f.how && t.f.how !== 'manual' ? ' (추정)' : ''}</span>${cautionBadge(c)}` : `<span class="tag type"${t.f.howWhy ? ` title="${esc(t.f.howWhy)}"` : ''}>업체 미지정</span>`}${!t.f.request && c && !t.ms.some(certMail) ? '<span class="tag" title="의뢰·서류·청구서·필증·B/L 근거가 없어 자동 접수하지 않은 대화입니다. 진행 중인 기록에 붙이거나 무시하세요.">접수 근거 없음</span>' : ''}${typeof threadReviewHTML === 'function' ? threadReviewHTML(t) : ''}${refs.slice(0, 4).map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
          ${m.snippet ? `<p class="rec-sum">${esc(m.snippet)}</p>` : ''}
          ${files.length ? `<div class="hint">첨부 ${files.length}개: ${esc(files.slice(0, 6).join(', '))}${files.length > 6 ? ' …' : ''}</div>` : ''}
          ${openRecs.length ? `<div class="hint mail-to">진행 중인 ${esc(c.name)} 기록에 바로 붙이기: ${openRecs.map(r => `<button class="mini" data-mail-to="${esc(t.key)}|${esc(r.id)}" title="${esc(r.title || '')}">${esc(((r.caseNo ? r.caseNo + ' ' : '') + (r.bl ? r.bl + ' ' : '') + (r.title || '')).slice(0, 34))}</button>`).join(' ')}</div>` : ''}
          ${threadSimHTML(t)}
        </div>
        <div class="rec-act"><button class="mini strong" data-mail-make="${esc(t.key)}">${t.f.request ? '업무 시작' : '기록 만들기'}</button><button class="mini" data-mail-attach="${esc(t.key)}">기록에 붙이기</button>${typeof threadKind === 'function' && (threadKind(t) === 'review' || reviewOf(t.key)) ? `<button class="mini${reviewOf(t.key) ? '' : ' strong'}" data-rv="${esc(t.key)}" title="관세사 검토의견이 필요한 문의 — AI 1차 검토 초안 만들기">1차 검토</button>` : ''}<button class="mini${c ? '' : ' strong'}" data-mail-client="${esc(t.key)}" title="이 대화의 업체를 직접 정합니다. 의뢰·선적 서류·청구서·필증 근거가 있으면 바로 자동 접수합니다.">${c ? '업체 변경' : '업체 지정'}</button><button class="mini" data-mail-ignore="${esc(t.key)}">무시</button></div>
      </article>`; }).join('')
      : '<p class="empty">새로 연결할 메일이 없습니다.</p>'}
    ${refs0.length ? `<details class="old-mails"><summary>참고 메일 ${refs0.length}건 — 미연결 경고에서 제외됨</summary><p class="hint">업무 기록과 이을 일이 없는 메일로 자동 분류했습니다(반송·자동 회신, 세금계산서·거래명세서, 광고·교육 안내, 직원이 보낸 내역서·현황 보고, 견적). 업무 메일이 섞여 있으면 ‘기록에 붙이기’나 ‘기록 만들기’를 누르세요.</p><button class="mini" data-mail-old-clear="ref">참고 메일 ${refs0.length}건 모두 정리(무시)</button><ul>${refs0.slice(0, 60).map(t => `<li><span class="rec-date">${esc(String(t.last.date).slice(0, 10))}</span> <span class="tag">${esc(REF_LABEL[t.f.ref] || t.f.ref)}</span> ${esc(t.last.subject || '')} <span class="hint">${t.f.client ? esc(t.f.client.name) + ' · ' : ''}${t.ms.length}통</span> <button class="mini" data-mail-attach="${esc(t.key)}">기록에 붙이기</button><button class="mini" data-mail-make="${esc(t.key)}">기록 만들기</button></li>`).join('')}${refs0.length > 60 ? `<li class="hint">외 ${refs0.length - 60}건</li>` : ''}</ul></details>` : ''}
    ${olds.length ? `<details class="old-mails"><summary>기준일(${esc(mailWatchFrom())}) 이전 대화 ${olds.length}건 — 경고에서 제외됨</summary><p class="hint">처음 연결할 때 쌓인 과거 메일입니다. 필요한 것만 위 기준일을 앞당겨 처리하거나, 한 번에 정리하세요.</p><button class="mini" data-mail-old-clear>이전 대화 ${olds.length}건 모두 정리(무시)</button><ul>${olds.slice(0, 50).map(t => `<li><span class="rec-date">${esc(String(t.last.date).slice(0, 10))}</span> ${esc(t.last.subject || '')} <span class="hint">${t.ms.length}통</span></li>`).join('')}${olds.length > 50 ? `<li class="hint">외 ${olds.length - 50}건</li>` : ''}</ul></details>` : ''}
    </div>`;
}
/* 12/20 P2 성능: 메일 자동 연결 동안만 기록 번호 색인(번호 → 기록)을 만들어 메일마다 전체 기록을 훑지 않음.
   연결 중 기록에 B/L·신고번호가 새로 채워지면(attachMail) 그 기록만 색인에 더하고, 기록 수가 바뀌면 다시 만듦. 끝나면 버림(다른 작업은 예전 방식 그대로). */
let refIdx = null;
function refIdxBuild(){ refIdx = {n:db.records.length, all:new Map(), bl:new Map()}; db.records.forEach(refIdxAdd); }
function refIdxAdd(r){
  if(!refIdx) return;
  const put = (m, x) => { const k = refKey(x); if(!k) return; if(!m.has(k)) m.set(k, new Set()); m.get(k).add(r); };
  recKeys(r).forEach(x => put(refIdx.all, x)); recKeys(r, 'bl').forEach(x => put(refIdx.bl, x));
}
function refIdxHits(keys, kind){
  if(refIdx.n !== db.records.length) refIdxBuild();
  const m = kind === 'bl' ? refIdx.bl : refIdx.all, out = new Set();
  keys.forEach(k => (m.get(k) || []).forEach(r => out.add(r)));
  return db.records.filter(r => out.has(r));                               // 순서는 예전과 같게(기록 순)
}
function autoAttachMails(){ return holdIdx(() => { refIdxBuild(); try{ return autoAttachMails0(); } finally { refIdx = null; } }); }
function autoAttachMails0(){
  let n = 0;
  const seen = () => new Set(db.mailSeen);
  for(let pass = 0; pass < 2; pass++){                                           // 뒤 메일이 붙으며 대화가 기록과 이어지면 앞 메일도 한 번 더 봄
    const sn = seen();
    (mailCache || []).filter(m => !sn.has(m.id)).sort((a, b) => a.date < b.date ? -1 : 1).forEach(m => {
      const rs = mailRecords(m);                                                 // B/L 여러 건 메일('정산서 두 건')은 해당 기록 모두에 붙임
      if(!rs.length) return;
      if(rs.map(r => attachMail(r, m)).some(Boolean)) n++;
      seeMail(m.id);
    });
  }
  mailThreadsList().forEach(t => {                                               // 같은 번호(PO·인보이스·작업번호·운송장)로 기록 하나 (11/13 f)
    const hit = threadTokenRecord(t);
    if(!hit) return;
    let k = 0; t.ms.forEach(m => { if(mailBlocked(hit.r.id, m.id)) return; if(attachMail(hit.r, m, 'tok')) k++; seeMail(m.id); });
    if(k){ addHist(hit.r, `메일 ${k}통 연결 (같은 번호 ${hit.why}): “${t.last.subject || ''}”`.slice(0, 200)); n += k; }
  });
  return n;
}
let mailRun = null;
/* 11/17: 창을 열어 둔 동안에도 15분마다(보이는 창만) 메일·수집기 상태를 다시 받고, 다른 창에 있다 돌아오면 15분 지났을 때 바로 받음 */
const MAIL_AUTO_MS = 15 * 60 * 1000; let mailTryAt = 0;
const autoRunAt = {collect:Date.now(), uni:Date.now()};                  // 로그인 때 한 번 돌리므로 그 시각부터 셈
function mailAutoOk(){ return typeof db !== 'undefined' && db && (db.settings.mail || {}).endpoint && !document.hidden && !mailRun && !($('#dlg') && $('#dlg').open); }
setInterval(() => { if(mailAutoOk() && mailTryAt && Date.now() - mailTryAt >= MAIL_AUTO_MS - 5000) loadMail(false); }, 60 * 1000);
document.addEventListener('visibilitychange', () => { if(mailAutoOk() && mailTryAt && Date.now() - mailTryAt >= MAIL_AUTO_MS) loadMail(false); });
function loadMail(manual = true){                                          // 11/15 U-01: 실행 중이면 같은 작업을 기다림(중복 실행·중복 반영 방지)
  if(mailRun){ if(manual) toast('메일을 불러오는 중입니다.'); return mailRun; }
  mailTryAt = Date.now();
  mailRun = loadMail0(manual).finally(() => { mailRun = null; });
  return mailRun;
}
async function loadMail0(manual){
  mailLoading = true; mailErr = ''; if(route.name === 'mail') renderView();
  try{
    const j = await collectApi({mails:1, days:60});
    mailCache = (j.items || []).map(cleanMailBL); mailCollectorAt = j.collectorAt || ''; mailCollectorGaps = Array.isArray(j.collectorGaps) ? j.collectorGaps : []; mailLoadedAt = Date.now();
    if(typeof markRun === 'function') markRun('mail', true);
    if(typeof loadReviews === 'function') await loadReviews();            // 검토 문의·필증 의뢰 메일 전문 (11/12)
    if(typeof autoPcCheck === 'function') await autoPcCheck();
    if(manual || typeof isAutoPc !== 'function' || isAutoPc()){          // 11/20: 자동 처리 PC가 따로 있으면 이 PC는 메일 목록만 새로 받음(자동 접수·연결·단계 반영은 그 PC가, 직접 누르면 이 PC도)
    if(typeof autoBeat === 'function') autoBeat();
    if(!manual){                                                          // 11/20: 창을 계속 열어 두는 자동 처리 PC — Drive 자료·필증·정산서 6시간마다, UNI-PASS 1시간마다(12시간 지난 건만)
      if(Date.now() - autoRunAt.collect > 6 * 3600e3){ autoRunAt.collect = Date.now(); setTimeout(() => runCollect(false), 3000); }
      if(Date.now() - autoRunAt.uni > 3600e3){ autoRunAt.uni = Date.now(); setTimeout(() => refreshCustoms(false), 8000); }
    }
    const fx = fixBogusLinks(); trimMailFiles(); const dc = typeof demoteContacts === 'function' ? demoteContacts() : 0;   // 11/16 A4 한 번 정리
    const sa = fixSharedAddr();                                          // 11/16 b 공용 주소·잘못 잡힌 업체 한 번 정리
    if(sa.list.length) logProc('move', `공용 주소 정리: 검색어 ${sa.kw}개 뺌, 담당자 ${sa.cc}명 후보로, 기록 ${sa.rec}건 업체 정정 — ${sa.list.slice(0, 6).join(' · ')}${sa.list.length > 6 ? ' …' : ''}`);
    const pm = fixPayModes(), dd = fixDutyDues();                         // 11/16 e 월별납부 업체·관세 납부기한
    if(dd) logProc('move', `관세 납부기한 ${dd}건을 납부 방식(월별납부 = 그 달 말일)에 맞게 고침`);
    const ft = fixTypes();                                               // 11/16 업무 유형 한 번 다시 보기
    if(ft.n || ft.chk) logProc('move', `업무 유형: ${ft.n}건 자동 정정${ft.chk ? `, ${ft.chk}건 확인함 '업무 유형 확인'` : ''}`);
    if(dc && typeof logProc === 'function') logProc('move', `담당자 ${dc}명을 '후보'로 내림(다른 업체·포워더 주소이거나 여러 업체에 같이 있음) — 업체 화면에서 확정 가능`);
    const n = autoAttachMails(), made = autoIntake(), cs = certStages(), ev = evalStages(), cu = typeof applyCautions === 'function' ? applyCautions() : 0;
    const rt = typeof routeRecords === 'function' ? routeRecords() : 0;      // 의뢰처·청구처 (11/14 P2)
    if(fx || dc || pm.cl || pm.rec || dd || sa.kw || sa.cc || sa.rec || ft.n || ft.chk || n || made.length || (made.linked || []).length || cs || ev.n || ev.done || ev.ck || cu || rt){ pruneThreads(); commit(); }
    if(made.length){ setTimeout(() => refreshCustoms(true), 800); renderSidebar(); }
    if(typeof rvAutoRun === 'function') setTimeout(() => rvAutoRun(), 6000);   // 11/22 e: 검토 문의 자동 1차 초안(규칙 기반, 자동 처리 PC·직접 불러올 때)                     // 새로 접수한 건은 UNI-PASS로 수리일·적재기한 바로 확인
    const ln = (made.linked || []).length;
    if(fx || n || made.length || ln || cs || ev.done || cu){ const tmsg = [fx && `서명 이미지 번호로 잘못 붙은 메일을 ${fx}건의 기록에서 뗐습니다(확인 알림)`, n && `customs@ 메일 ${n}통을 기존 기록에 붙였습니다`, made.length && `메일로 ${made.length}건을 자동 접수했습니다(진행 중 업무에서 확인)`, ln && `B/L이 같은 기존 기록 ${ln}건에 메일을 붙였습니다`, cs && `필증 송부로 ${cs}건의 단계를 반영했습니다`, ev.done && `통관·정산이 확인된 ${ev.done}건을 자동 완료했습니다`, cu && `의뢰 메일의 신고 유의사항 ${cu}건을 체크리스트에 넣었습니다`].filter(Boolean).join(' · '); logProc('mail', tmsg);
      toast('메일 자동 처리: ' + [made.length && `접수 ${made.length}`, (n + ln) && `연결 ${n + ln}`, cs && `단계 ${cs}`, ev.done && `완료 ${ev.done}`, cu && `유의사항 ${cu}`, fx && `잘못 붙은 메일 정리 ${fx}`].filter(Boolean).join(' · ') + ' — 자세한 내용은 관리 › 처리 기록'); }   // 11/20: 토스트는 한 줄, 문장은 처리 기록에
    }
  }catch(e){
    mailErr = `메일을 불러오지 못했습니다 (${e.message}).`;
    if(typeof markRun === 'function') markRun('mail', false, e.message);
    if(manual) toast(mailErr);
  }
  mailLoading = false; renderSidebar(); if(route.name === 'mail') renderView();
}
function openAttachMail(t){
  const c = threadClient(t);
  const recs = db.records.slice().sort((a, b) => (a.status === '완료') - (b.status === '완료') || (c ? (b.clientId === c.id) - (a.clientId === c.id) : 0) || byDateDesc(a, b)).slice(0, 80);
  if(!recs.length){ toast('붙일 기록이 없습니다. ‘기록 만들기’를 쓰세요.'); return; }
  openDialog({
    title: '기록에 메일 붙이기',
    saveLabel: '붙이기',
    body: `<p class="hint">${esc(t.last.subject || '')} (${t.ms.length}통). 붙이면 이 대화의 이후 회신도 같은 기록에 자동으로 붙습니다.</p>
      <label>기록<select name="rid">${opts(recs.map(r => [r.id, `${r.status === '완료' ? '' : '[진행중] '}${r.caseNo ? r.caseNo + ' · ' : ''}${clientName(r.clientId)} · ${recDate(r)} · ${r.title}`]), recs[0].id)}</select></label>`,
    onSave(fd){
      const r = db.records.find(x => x.id === fd.get('rid'));
      if(!r) return false;
      t.ms.forEach(m => { attachMail(r, m, 'manual'); seeMail(m.id); });
      const lk = learnClient(r.clientId, t.ms);
      toast(`기록에 메일 ${t.ms.length}통을 붙였습니다.${lk.length ? ` 다음부터 ${lk[0]} 메일은 ${clientName(r.clientId)}로 알아봅니다.` : ''}`);
    }
  });
}
/* 업체 지정 (11/11 c): 업체를 못 알아봤거나 잘못 알아본 대화를 직원이 정한다. 검색어를 함께 넣으면 다음 메일부터 자동으로 알아본다.
   지정 후 바로 자동 접수를 돌린다(의뢰·선적 서류·청구서·필증 근거가 있는 대화만 기록이 생김). */
function openMailClient(t){
  const c = threadClient(t);
  const cands = [...new Set(t.ms.flatMap(m => [...consigneeNames(m.subject), ...auditCands([m.subject, m.snippet, m.hints].join(' '), '').filter(x => !x.startsWith('@'))]))].slice(0, 6);
  openDialog({title:'메일 업체 지정', saveLabel:'지정',
    body:`<p class="hint">${esc(t.last.subject || '')} (${t.ms.length}통)</p>
      <label>업체<select name="cid">${opts([['', '업체 선택'], ...sortedClients().map(x => [x.id, x.name])], c ? c.id : '')}</select></label>
      <label>검색어로도 기억 (선택)<input name="kw" value="${esc(c ? '' : cands[0] || '')}" placeholder="예: 업체 약칭, 영문 수하인명"></label>
      ${cands.length ? `<p class="hint">메일에서 찾은 이름 후보: ${cands.map(esc).join(', ')}</p>` : ''}
      <p class="hint">검색어를 넣으면 그 이름이 들어간 다음 메일도 이 업체로 알아봅니다. 포워더·제품 이름은 넣지 마세요(여러 업체 메일에 나옴).</p>`,
    onSave(fd){
      const x = db.clients.find(y => y.id === fd.get('cid'));
      if(!x){ toast('업체를 고르세요.'); return false; }
      db.mailClient = {...(db.mailClient || {}), [t.key]:x.id};
      const lk = learnClient(x.id, t.ms);                                     // 의뢰자 주소도 배움 (11/13 f)
      const kw = String(fd.get('kw') || '').trim();
      if(kw.length >= 2 && !kwList(x).includes(kw.toLowerCase())){ x.keyword = [...String(x.keyword || '').split(/[,;\n]/).map(v => v.trim()).filter(Boolean), kw].join(', '); x.updatedAt = nowIso(); }
      const made = autoIntake();
      toast(`${x.name}로 지정했습니다.${kw ? ` 검색어 ‘${kw}’도 기억합니다.` : ''}${lk.length ? ` 다음부터 ${lk[0]} 메일도 ${x.name}로 알아봅니다.` : ''}${made.length ? ` 메일로 ${made.length}건을 자동 접수했습니다.` : ''}`);
    }});
}
function mailToRecord(key, rid){
  const t = findThread(key), r = db.records.find(x => x.id === rid);
  if(!t || !r) return;
  t.ms.forEach(m => { attachMail(r, m, 'manual'); seeMail(m.id); });
  addHist(r, `메일 ${t.ms.length}통 연결: “${t.last.subject || ''}”`);
  if(r.clientId) learnClient(r.clientId, t.ms);
  if(typeof applyCautions === 'function') applyCautions();
  commit(); toast(`${clientName(r.clientId)} 기록에 메일 ${t.ms.length}통을 붙였습니다.`);
}
function markMailDone(){}
function seeMail(id){ if(!db.mailSeen.includes(id)) db.mailSeen.push(id); if(db.mailSeen.length > 5000) db.mailSeen = db.mailSeen.slice(-5000); }

/* ---------- 업체 미인식 점검 ----------
   customs@ 메일(색인 전체 기간)과 자동 수집 미분류 자료 중 업체를 알아보지 못한 것에서 업체 후보를 뽑아 묶는다.
   후보: 보낸 사람 회사 도메인, 본문·제목의 '(주)·주식회사·CO., LTD·CORPORATION' 앞뒤 이름, '○○ 홍길동입니다' 자기소개, 파일명 앞 단어.
   비슷한 기존 업체가 있으면 '검색어 추가', 없으면 '새 업체 추가'를 제안. 무시한 후보는 settings.auditIgnore에 남김. */
const AUDIT_STOP = /^(bsgc|비에스지씨|관세사|관세법인|관세사무소|customs|통관|수입|수출|안녕하세요|감사합니다|문의|요청|re|fw|fwd|the|and|korea|corporation|company|co|ltd|inc|주식회사|유한회사|드림|팀|차장|과장|대리|부장|이사|대표|담당|담당자|첨부|파일|서류|송부|전달|확인|진행|건|관련)$/i;
function auditNorm(s){ return String(s || '').replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '').replace(/[\s.,·"'`()\[\]<>]/g, '').toLowerCase(); }
function auditCands(text, from){
  const out = new Set(), t = String(text || '');
  const add = v => { v = String(v || '').replace(/^[\s\-:·,]+|[\s\-:·,]+$/g, '').trim(); const k = auditNorm(v); if(k.length >= 2 && k.length <= 30 && !AUDIT_STOP.test(k) && !/^\d+$/.test(k)) out.add(v); };
  let m;
  const reK1 = /(?:\(주\)|㈜|주식회사)\s*([가-힣A-Za-z0-9&]{2,15})/g, reK2 = /([가-힣A-Za-z0-9&]{2,15})\s*(?:\(주\)|㈜|주식회사)/g;
  while((m = reK1.exec(t))) add(m[1]);
  while((m = reK2.exec(t))) add(m[1]);
  const reE = /\b([A-Z][A-Za-z0-9&\-]*(?:\s+[A-Z][A-Za-z0-9&\-]*){0,3})\s+(?:CO\.?,?\s*LTD\.?|CORPORATION|CORP\.?|INC\.?|LIMITED|GMBH|S\.?P\.?A\.?)(?![A-Za-z])/g;
  while((m = reE.exec(t))) add(m[1]);
  const reI = /([가-힣A-Za-z]{2,10})\s+[가-힣]{2,4}\s*(?:입니다|드림|올림)/g;
  while((m = reI.exec(t))) add(m[1]);
  consigneeNames(t).forEach(add);                                         // 포워더 A/N의 수하인 'C/ABC TRADING' (11/11 c)
  const em = String(from || '').toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})/);
  if(em && !FREE_MAIL.includes(em[1]) && !isOwn(from)) out.add('@' + em[1]);
  return [...out];
}
function auditData(){
  const linked = new Set(db.records.flatMap(r => (r.mails || []).map(m => m.id)));
  const ignore = new Set(db.settings.auditIgnore || []), groups = new Map();
  const put = (cand, src) => {
    const k = cand.startsWith('@') ? cand : auditNorm(cand);
    if(ignore.has(k)) return;
    const g = groups.get(k) || {key:k, name:cand, mails:[], files:[], froms:new Set()};
    if(!cand.startsWith('@') && cand.length > g.name.length && !g.name.startsWith('@')) g.name = cand;
    if(src.mail){ if(!g.mails.some(x => x.id === src.mail.id)) g.mails.push(src.mail); const f = src.mail.fwdFrom || src.mail.from; if(f && !isOwn(f)) g.froms.add(String(f).toLowerCase()); }
    if(src.file && !g.files.some(x => x.id === src.file.id)) g.files.push(src.file);
    groups.set(k, g);
  };
  (mailCache || []).forEach(m => {
    if(matchClient(m)) return;                                          // 이미 업체를 알아본 메일은 제외
    if(isOwn(m.fwdFrom || m.from) && !m.fwdFrom) return;                // 우리 회사가 보낸 메일
    const cs = auditCands([m.subject, m.snippet, m.hints, m.fromName].join(' '), m.fwdFrom || m.from), dom = cs.find(c => c.startsWith('@')), names = cs.filter(c => !c.startsWith('@'));
    if(dom){ put(dom, {mail:m}); const g = groups.get(dom); if(g){ g.names = [...new Set([...(g.names || []), ...names])]; } }   // 회사 도메인이 있으면 그 도메인으로 묶고 이름은 함께 보관
    else names.forEach(c => put(c, {mail:m}));
  });
  (db.collectPending || []).forEach(x => {
    const lead = String(x.name || '').replace(/\.[^.]+$/, '').split(/[\s_]+/).filter(w => /[가-힣]/.test(w) || /^[A-Za-z]{3,}$/.test(w)).slice(0, 2).join(' ');
    [...auditCands(x.name), lead].filter(Boolean).forEach(c => put(c, {file:x}));
  });
  const keyOf = c => [auditNorm(c.name), ...kwList(c).map(auditNorm)].filter(k => k.length >= 2);
  return [...groups.values()].filter(g => g.mails.length + g.files.length > 0).map(g => {
    if(g.key.startsWith('@') && (g.names || []).length) g.name = g.names.slice().sort((x, y) => auditNorm(y).length - auditNorm(x).length)[0], g.domain = g.key;   // 대표 이름은 가장 긴 후보
    const k = auditNorm(g.name.startsWith('@') ? g.key.slice(1).split('.')[0] : g.name);
    const similar = db.clients.filter(c => keyOf(c).some(ck => k.length >= 2 && ck.length >= 2 && (ck.includes(k) || k.includes(ck) || (k.length >= 3 && ck.length >= 3 && (ck.includes(k.slice(0, 3)) || k.includes(ck.slice(0, 3))))))).slice(0, 3);
    const open = g.mails.filter(m => !linked.has(m.id));
    const last = g.mails.map(m => String(m.date).slice(0, 10)).concat(g.files.map(f => f.created || '')).sort().slice(-1)[0] || '';
    return {...g, froms:[...g.froms], similar, open:open.length, last};
  }).sort((a, b) => (b.open + b.files.length) - (a.open + a.files.length) || b.mails.length - a.mails.length || b.last.localeCompare(a.last));
}
function openAudit(){
  if(mailCache === null){ toast('메일을 먼저 불러오는 중입니다. 잠시 뒤 다시 누르세요.'); loadMail(true); return; }
  const list = auditData().slice(0, 80);
  const row = (g, i) => `<tr><td><strong>${esc(g.name)}</strong>${g.froms.length ? `<div class="hint">${esc(g.froms.slice(0, 2).join(', '))}</div>` : ''}</td>
    <td class="num">${g.open}<span class="hint"> / ${g.mails.length}</span>${g.files.length ? `<div class="hint">자료 ${g.files.length}</div>` : ''}</td><td class="hint">${esc(g.last)}</td>
    <td class="hint">${esc(g.mails.slice(0, 2).map(m => m.subject).concat(g.files.slice(0, 1).map(f => f.name)).join(' / ').slice(0, 120))}</td>
    <td>${g.domain ? `<div class="hint">${esc(g.domain)}</div>` : ''}${g.similar.map(c => `<button type="button" class="mini" data-x-aud-kw="${i}|${esc(c.id)}" title="검색어에 '${esc(g.name)}'${g.froms.length ? ' 와 보낸 사람 주소' : ''} 추가">${esc(c.name)}에 추가</button>`).join(' ')}
      <select class="mini" data-x-aud-pick="${i}" title="비슷한 이름이 없을 때(영문 수하인명 등) 기존 업체를 골라 검색어로 추가"><option value="">다른 업체에 추가…</option>${opts(sortedClients().map(c => [c.id, c.name]), '')}</select>
      <button type="button" class="mini strong" data-x-aud-new="${i}">새 업체</button> <button type="button" class="mini" data-x-aud-ign="${i}">무시</button></td></tr>`;
  openDialog({title:'업체 미인식 점검', saveLabel:'닫기', body:`<p class="hint">customs@ 메일 ${(mailCache || []).length}통(최근 수집분)과 자동 수집 미분류 자료 ${(db.collectPending || []).length}건 중 <strong>업체를 알아보지 못한 것</strong>에서 업체 후보를 뽑았습니다. ‘미연결’은 어느 기록에도 붙지 않은 메일 수입니다. 업체명이 아닌 후보(포워더·제품명 등)는 ‘무시’하세요.</p>
    ${list.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>업체 후보</th><th class="num">미연결 / 메일</th><th>최근</th><th>예시</th><th>처리</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : '<p class="empty">업체를 알아보지 못한 메일·자료가 없습니다.</p>'}
    <p class="hint">‘○○에 추가’는 그 업체의 검색어에 후보 이름과 보낸 사람 메일 주소(공용 메일이면 주소 전체, 회사 도메인이면 @도메인)를 넣습니다. ‘새 업체’는 업체를 만들고 정보 창을 엽니다. 처리 후 미분류 자료는 자동으로 다시 맞춰 봅니다.</p>`,
    onSave(){ return true; },
    onOpen(f){
      f.addEventListener('change', e => {
        const s = e.target.closest('[data-x-aud-pick]'); if(!s || !s.value) return;
        const g = list[Number(s.dataset.xAudPick)], c = db.clients.find(x => x.id === s.value); if(!g || !c) return;
        const words = g.name.startsWith('@') ? [] : [g.name];
        const cur = kwList(c); c.keyword = [...String(c.keyword || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean), ...words.filter(w => !cur.includes(w.toLowerCase()))].join(', '); c.updatedAt = nowIso();
        s.closest('tr').style.opacity = .4; s.closest('td').innerHTML = `<span class="hint">${esc(c.name)} 검색어에 ‘${esc(words[0] || '')}’ 추가</span>`; commit();
      });
      f.addEventListener('click', e => {
        const b = e.target.closest('[data-x-aud-kw],[data-x-aud-new],[data-x-aud-ign]'); if(!b) return;
        const d = b.dataset, g = list[Number((d.xAudKw || d.xAudNew || d.xAudIgn).split('|')[0])]; if(!g) return;
        const addrs = g.froms.map(a => { const dm = a.split('@')[1] || ''; return FREE_MAIL.includes(dm) ? a.replace(/^.*<|>.*$/g, '') : '@' + dm; }).filter(x => x.length > 3);
        const words = [...new Set([g.name.startsWith('@') ? '' : g.name, ...addrs])].filter(Boolean);
        const finish = msg => { const r = rematchPending(); b.closest('tr').style.opacity = .4; b.closest('td').innerHTML = `<span class="hint">${esc(msg)}${r ? ` · 미분류 자료 ${r.made + r.upd}건 반영` : ''}</span>`; commit(); };
        if(d.xAudIgn){ db.settings.auditIgnore = [...new Set([...(db.settings.auditIgnore || []), g.key])].slice(-500); finish('무시함'); return; }
        if(d.xAudKw){
          const c = db.clients.find(x => x.id === d.xAudKw.split('|')[1]); if(!c) return;
          const cur = kwList(c); c.keyword = [...String(c.keyword || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean), ...words.filter(w => !cur.includes(w.toLowerCase()))].join(', '); c.updatedAt = nowIso();
          finish(`${c.name} 검색어에 추가`); return;
        }
        const c = {id:uid(), name:g.name.startsWith('@') ? g.name.slice(1).split('.')[0] : g.name, bizNo:'', industry:'', contact:'', keyword:words.join(', '), notes:'업체 미인식 점검에서 추가', createdAt:nowIso()};
        const sim = typeof similarClients === 'function' ? similarClients(c.name, '') : [];        // 중복 등록 방지 (11/14)
        if(sim.length && !confirm(`비슷한 업체가 이미 있습니다: ${sim.slice(0, 3).map(x => `‘${x.c.name}’(${x.why})`).join(', ')}\n그래도 새 업체로 만들까요? (같은 회사면 ‘취소’ 후 ‘○○에 추가’나 ‘다른 업체에 추가…’를 쓰세요)`)) return;
        db.clients.push(c); finish('새 업체 추가'); $('#dlg').close(); openClient(c);
      });
    }});
}

/* ---------- 11/15 M-01: 잘못 붙은 메일·자료 옮기기·떼기 ----------
   원본 메일·파일은 지우지 않는다. 뗀 메일은 db.mailBlock[메일 id]에 기록 id를 남겨 자동으로 다시 붙지 않게 하고, 받을 기록이 없으면 미연결(확인함)로 돌린다. */
function moveTargets(r){
  const same = db.records.filter(x => x.id !== r.id && x.clientId === r.clientId).sort((a, b) => (a.status === '완료') - (b.status === '완료') || byDateDesc(a, b)).slice(0, 40);
  const open = db.records.filter(x => x.id !== r.id && x.clientId !== r.clientId && x.status !== '완료').sort(byDateDesc).slice(0, 60);
  const lab = x => `${x.status === '완료' ? '' : '[진행] '}${x.caseNo ? x.caseNo + ' · ' : ''}${clientName(x.clientId)} · ${x.title || ''}`.slice(0, 70);
  return `<option value="">— 고르세요 —</option><option value="__none">연결만 끊기 (확인함 '연결 안 된 메일'로)</option><optgroup label="같은 업체">${same.map(x => `<option value="${esc(x.id)}">${esc(lab(x))}</option>`).join('')}</optgroup><optgroup label="다른 업체 진행 중">${open.map(x => `<option value="${esc(x.id)}">${esc(lab(x))}</option>`).join('')}</optgroup>`;
}
function openMailMove(rid, mid){
  const r = db.records.find(x => x.id === rid), e = r && (r.mails || []).find(x => x.id === mid);
  if(!e) return;
  const k = threadKey(e.subject), sib = (r.mails || []).filter(x => x.id !== mid && k.length >= 4 && threadKey(x.subject) === k);
  openDialog({
    title:'메일 옮기기·떼기', saveLabel:'적용',
    body:`<p><b>${esc(e.subject || '')}</b><br><span class="hint">${esc(String(e.date).replace('T', ' '))} · ${esc(e.from || '')} · 지금 근거: ${esc(MAIL_HOW[e.how] || '기록 전')}</span></p>
      <label>옮길 기록<select name="to">${moveTargets(r)}</select></label>
      ${sib.length ? `<label class="check"><input type="checkbox" name="all" checked> 같은 대화 메일 ${sib.length}통도 함께</label>` : ''}
      <label>사유 (선택)<input name="why" placeholder="예: 다른 B/L 건, 같은 업체 다른 건"></label>
      <p class="hint">메일 원본은 지우지 않습니다. 뗀 메일은 이 기록에 자동으로 다시 붙지 않고, 이력에 남습니다.</p>`,
    onSave(fd){
      if(!fd.get('to')){ toast('옮길 기록이나 ‘연결만 끊기’를 고르세요.'); return false; }
      const to = db.records.find(x => x.id === fd.get('to')) || null, ids = [mid, ...(fd.get('all') ? sib.map(x => x.id) : [])];
      const n = moveMails(r, ids, to, String(fd.get('why') || '').trim());
      toast(to ? `메일 ${n}통을 ${to.caseNo || '선택한 기록'}으로 옮겼습니다.` : `메일 ${n}통의 연결을 끊었습니다. 확인함에서 다시 처리할 수 있습니다.`);
    }
  });
}
function moveMails(r, ids, to, why){
  const set = new Set(ids), moved = (r.mails || []).filter(x => set.has(x.id));
  if(!moved.length) return 0;
  r.mails = r.mails.filter(x => !set.has(x.id));
  db.mailBlock = db.mailBlock || {};
  moved.forEach(x => { db.mailBlock[x.id] = [...new Set([...(db.mailBlock[x.id] || []), r.id])]; });
  const keys = new Set(moved.map(x => threadKey(x.subject)).filter(k => k.length >= 4));
  keys.forEach(k => { if((db.mailThreads || {})[k] === r.id && !(r.mails || []).some(x => threadKey(x.subject) === k)) delete db.mailThreads[k]; });
  const who = me ? me.name : '', sfx = `${why ? ` — 사유: ${why}` : ''}${who ? ` (${who})` : ''}`;
  if(to){
    moved.forEach(x => attachMail(to, (mailCache || []).find(m => m.id === x.id) || x, 'manual'));
    addHist(to, `메일 ${moved.length}통 받음 ← ${r.caseNo || r.title}: “${moved[0].subject || ''}”${sfx}`.slice(0, 280));
    to.updatedAt = nowIso();
  } else {
    db.mailSeen = (db.mailSeen || []).filter(id => !set.has(id));          // 미연결 목록(확인함)으로 돌려 사람이 다시 판단
  }
  stageSrcLost(r, 'mail', moved.map(x => ({...x, files:x.files || []})), to ? `${to.caseNo || '다른 기록'}으로 옮김` : '연결 끊음');   // S-01: 근거 메일 id로 판단 (11/15 b)
  if(typeof billSrcLost === 'function') billSrcLost(r, moved.map(x => x.id));   // 11/21 F5: 청구처 근거 메일이면 재확인
  if(typeof viaRecheck === 'function'){ [r, to].filter(Boolean).forEach(x => { if(x.via) viaRecheck(x); if(typeof resolveBillTo === 'function') resolveBillTo(x); }); }   // 11/22 ②: 근거 메일이 옮겨지면 바로 의뢰처 다시 판단
  addHist(r, `메일 ${moved.length}통 ${to ? `옮김 → ${to.caseNo || to.title}` : '연결 끊음'}: “${moved[0].subject || ''}”${sfx}`.slice(0, 280));
  r.updatedAt = nowIso();
  if(typeof autoLog === 'function') autoLog('mailMove', moved.length, {from:r.id, to:to ? to.id : ''});
  logProc('move', `메일 ${moved.length}통 ${r.caseNo || r.title} → ${to ? to.caseNo || to.title : '연결 끊음'}${why ? ` (${why})` : ''}`);
  commit();
  return moved.length;
}
function openFileMove(rid, fid){
  const r = db.records.find(x => x.id === rid), f = r && (r.files || []).find(x => x.id === fid);
  if(!f) return;
  openDialog({
    title:'자료 옮기기·떼기', saveLabel:'적용',
    body:`<p><b>${esc(f.name || '')}</b> <span class="hint">${esc(f.date || '')}</span></p>
      <label>옮길 기록<select name="to">${moveTargets(r).replace("연결만 끊기 (확인함 '연결 안 된 메일'로)", "연결만 끊기 (확인함 '미분류 자료'로)")}</select></label>
      <label>사유 (선택)<input name="why"></label>
      <p class="hint">Drive 파일은 그대로 두고 연결만 바꿉니다.</p>`,
    onSave(fd){
      if(!fd.get('to')){ toast('옮길 기록이나 ‘연결만 끊기’를 고르세요.'); return false; }
      const to = db.records.find(x => x.id === fd.get('to')) || null, why = String(fd.get('why') || '').trim();
      r.files = r.files.filter(x => x.id !== fid);
      if(typeof certDetach === 'function') (r.certs || []).filter(c => c.file === f.name).forEach(c => certDetach(r, c, '필증 옮김·뗌'));   // 12/21 ⑦ 그 필증으로 채운 번호·세액·자동 완료 다시 판단
      if(r.certRead && r.certRead[fid]) delete r.certRead[fid];
      db.fileBlock = db.fileBlock || {}; db.fileBlock[fid] = [...new Set([...(db.fileBlock[fid] || []), r.id])];   // 11/15 b: 이 기록에 자동으로 다시 붙지 않게
      if(f.link && !(r.files || []).some(x => x.link === f.link)) r.links = (r.links || []).filter(u => u !== f.link);
      if(to && db.fileBlock[fid]) { db.fileBlock[fid] = db.fileBlock[fid].filter(x => x !== to.id); }
      stageSrcLost(r, 'file', [f], to ? `${to.caseNo || '다른 기록'}으로 옮김` : '연결 끊음');
      const sfx = `${why ? ` — 사유: ${why}` : ''}${me ? ` (${me.name})` : ''}`;
      if(to){ addFiles(to, [{id:f.id, name:f.name, link:f.link || '', created:f.date || '', ...(f.ver ? {ver:f.ver} : {})}]); addHist(to, `자료 받음 ← ${r.caseNo || r.title}: ${f.name}${sfx}`); to.updatedAt = nowIso(); }
      else { db.collectPending = db.collectPending || []; db.collectPending.push({id:f.id, name:f.name, link:f.link || '', created:f.date || '', kind:caseCode(r.type) === 'E' ? '수출' : '수입', path:`(${r.caseNo || ''} 기록에서 뗀 자료)`, sug:r.clientId, blockRec:r.id}); }
      addHist(r, `자료 ${to ? `옮김 → ${to.caseNo || to.title}` : '연결 끊음(미분류로)'}: ${f.name}${sfx}`.slice(0, 280));
      r.updatedAt = nowIso();
      if(typeof autoLog === 'function') autoLog('fileMove', 1, {from:r.id, to:to ? to.id : ''});
      logProc('move', `자료 ${f.name} ${r.caseNo || r.title} → ${to ? to.caseNo || to.title : '미분류'}${why ? ` (${why})` : ''}`);
      commit();
      toast(to ? '자료를 옮겼습니다.' : '자료 연결을 끊었습니다. 확인함 미분류 자료에서 다시 넣을 수 있습니다.');
    }
  });
}
