'use strict';
/* ---------- render ---------- */
function render(){renderSidebar(); renderView(); updateSaveState(); $('#who').textContent = me ? `${me.name} (${me.id})` : ''; const al = $('.side-link[data-go=accounts]'); if(al) al.hidden = !isAdmin();}
/* 11/20: 왼쪽 메뉴 — 선택 표시는 바로, 숫자·업체 목록은 조작이 멈춘 뒤 한 번만(여러 번 고쳐도 한 번 계산) */
let sideT = 0;
function renderSidebar(){ sideActive(); clearTimeout(sideT); sideT = setTimeout(() => { const run = () => { if(db) renderSidebarNow(); }; if(window.requestIdleCallback) requestIdleCallback(run, {timeout:800}); else run(); }, 250); }
function sideActive(){
  document.querySelectorAll('.side-link').forEach(b => b.classList.toggle('on', b.dataset.go === route.name));
  if(['report', 'inbox', 'accounts'].includes(route.name) && $('#navAdmin')) $('#navAdmin').open = true;
  const cur = route.name === 'client' ? route.id : null;
  document.querySelectorAll('#clientList button[data-go="client"]').forEach(b => b.classList.toggle('on', b.dataset.id === cur));
}
function renderSidebarNow(){
  if($('#cntToday')){ const t = todayItems(), red = t.filter(x => x.lvl === 'act').length; $('#cntToday').textContent = red || ''; $('#cntToday').classList.toggle('warn', red > 0); $('#cntToday').title = red ? `조치 필요 ${red}건` : ''; }
  const active = db.records.filter(r => r.status !== '완료').length;
  $('#cntActive').textContent = ''; const sl = $('.side-link[data-go="active"]'); if(sl) sl.title = `진행 중 ${active}건`;   // 11/20: 숫자는 확인 건수 하나만
  const ma = mailAlerts();  // customs@ 메일 중 아직 기록과 연결하지 않은 대화
  $('#cntMail').textContent = ma.total || ''; $('#cntMail').classList.toggle('warn', ma.overdue > 0); $('#cntMail').title = ma.overdue ? `${OVERDUE_H}시간 넘게 연결 안 된 대화 ${ma.overdue}건` : '';
  const ppN = (db.procProposals || []).filter(x => x.status === 'pending').length; if($('#cntManual')) $('#cntManual').textContent = ppN || '';
  if($('#cntInq')) $('#cntInq').textContent = (db.inquiries || []).length || '';
  if($('#cntAlert')){ const n = openAlerts().length; $('#cntAlert').textContent = n || ''; $('#cntAlert').classList.toggle('warn', n > 0); }
  $('#cntInbox').textContent = (db.collectPending || []).length || '';
  if(document.activeElement && document.activeElement.id === 'sideQ') return;   // 업체 검색 입력 중에는 목록을 다시 만들지 않음
  const counts = {}; db.records.forEach(r => counts[r.clientId] = (counts[r.clientId] || 0) + 1);
  const list = sortedClients();
  if(!list.length){$('#clientList').innerHTML = '<p class="hint side-empty">업체를 추가하세요</p>'; return;}
  /* 11/14 P3: 업체 전체 목록 대신 검색 + 최근 본 업체 6 + 주의 업체 — 전체는 '③ 업체' 화면 */
  const cur = route.name === 'client' ? route.id : null;
  const li = c => `<li><button data-go="client" data-id="${esc(c.id)}" class="${cur === c.id ? 'on' : ''}"><span>${esc(c.name)}${cautionBadge(c)}</span><span class="cnt">${counts[c.id]||0}</span></button></li>`;
  let rec = recentClients().map(id => db.clients.find(c => c.id === id)).filter(Boolean).slice(0, 6), recLab = '최근 본 업체';
  if(!rec.length){ const cut = addPeriod(today(), -90, 'd'), n = {}; db.records.forEach(r => { if(recDate(r) >= cut) n[r.clientId] = (n[r.clientId] || 0) + 1; }); rec = list.filter(c => n[c.id]).sort((a, b) => n[b.id] - n[a.id]).slice(0, 6); recLab = '최근 3개월 많은 업체'; }
  const caut = list.filter(c => !rec.includes(c) && clientCaution(c).level === '주의').slice(0, 5);
  const sec = (t, arr) => arr.length ? `<p class="side-sub">${t}</p><ul>${arr.map(li).join('')}</ul>` : '';
  $('#clientList').innerHTML = `<input type="search" id="sideQ" class="side-q" placeholder="업체 검색 (${list.length}곳)" value="${esc(sideQ)}" autocomplete="off"><ul id="sideHits">${sideHitsHTML(sideQ)}</ul>`
    + (sideQ ? '' : sec(recLab, rec) + sec('주의 업체', caut)) + `<button class="side-all" data-go="clientlist">전체 업체 ${list.length}곳 →</button>`;
}
let sideQ = '';
const RECENT_LS = 'bsgc-recent-clients';
function recentClients(){ try{ return JSON.parse(localStorage.getItem(RECENT_LS) || '[]'); }catch(e){ return []; } }
function pushRecent(id){ try{ const a = [id, ...recentClients().filter(x => x !== id)].slice(0, 10); localStorage.setItem(RECENT_LS, JSON.stringify(a)); }catch(e){} }
function sideHitsHTML(q){
  q = String(q || '').trim().toLowerCase(); if(!q) return '';
  const hits = db.clients.filter(c => [c.name, c.keyword, c.bizNo].join(' ').toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'ko')).slice(0, 12);
  return hits.map(c => `<li><button data-go="client" data-id="${esc(c.id)}"><span>${esc(c.name)}${cautionBadge(c)}</span></button></li>`).join('') || '<li class="hint side-empty">없음</li>';
}
/* 11/15 U-01: 다시 그려도 작업 위치 유지 — 입력 중인 칸(값·커서), 펼친/접은 상자, 화면별 스크롤 */
function elKey(el){
  if(!el || !el.getAttribute) return '';
  if(el.id) return '#' + el.id;
  const a = [...el.attributes].find(x => x.name.startsWith('data-'));
  return a ? `${el.tagName.toLowerCase()}[${a.name}="${String(a.value).replace(/"/g, '\\"')}"]` : el.name ? `${el.tagName.toLowerCase()}[name="${el.name}"]` : '';
}
function viewState(v){
  const a = document.activeElement, st = {focus:null, det:new Map()};
  if(a && v.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)){ const k = elKey(a); if(k) st.focus = {k, val:a.value, s:a.selectionStart, e:a.selectionEnd}; }
  v.querySelectorAll('details').forEach(d => { const sm = d.querySelector('summary'), k = (sm ? sm.textContent : '').replace(/\d+/g, '#').trim().slice(0, 60); if(!k) return; const x = st.det.get(k) || []; x.push(d.open); st.det.set(k, x); });
  st.sel = new Map(); v.querySelectorAll('select').forEach(s => { const k = elKey(s); if(k && s.dataset.touched) st.sel.set(k, s.value); });   // 11/15 b: 사람이 고른 선택값(고유 키 기준)
  return st;
}
function restoreView(v, st){
  const seen = new Map();
  v.querySelectorAll('details').forEach(d => { const sm = d.querySelector('summary'), k = (sm ? sm.textContent : '').replace(/\d+/g, '#').trim().slice(0, 60); if(!k || !st.det.has(k)) return; seen.set(k, (seen.get(k) || []).concat(d)); });
  seen.forEach((ds, k) => { const was = st.det.get(k); if(was.length === ds.length) ds.forEach((d, i) => { if(d.open !== was[i]) d.open = was[i]; }); });
  (st.sel || new Map()).forEach((val, k) => { let s = null; try{ s = v.querySelector(k); }catch(e){} if(s && s.value !== val && [...s.options].some(o => o.value === val)){ s.value = val; s.dataset.touched = '1'; } });
  if(st.focus){ let el = null; try{ el = v.querySelector(st.focus.k); }catch(e){}
    if(el){ if(el.value !== st.focus.val && el.tagName !== 'SELECT') el.value = st.focus.val; el.focus({preventScroll:true}); try{ if(st.focus.s != null) el.setSelectionRange(st.focus.s, st.focus.e); }catch(e){} } }
}
function renderView(){
  hlRe = null;
  const v = $('#view');
  const vs = viewState(v), y = window.scrollY;
  renderView0(v);
  restoreView(v, vs);
  if(Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
}
function renderView0(v){
  const views = {search:viewSearch, active:viewActive, mail:viewMail, report:viewReport, common:() => { manualScope = 'common'; route.name = 'manual'; return viewManual(); }, manual:viewManual, inquiries:viewInquiries, itemdb:viewItemDb, alerts:viewAlerts, contacts:viewContacts, clientlist:viewClientList, inbox:viewInbox, fee:viewFee, quote:viewQuote, bl:viewBl, accounts:viewAccounts};
  if(route.name === 'client' && db.clients.some(c => c.id === route.id)) v.innerHTML = viewClient();
  else if(views[route.name]) v.innerHTML = views[route.name]();
  else {route = {name:'home', id:null}; v.innerHTML = viewHome();}
}
const scrollMem = new Map(), routeKey = r => `${r.name}:${r.id || ''}`;
function go(name, id, back){
  scrollMem.set(routeKey(route), {y:window.scrollY, at:Date.now()});
  route = {name, id:id || null}; typeFilter = '전체'; if(name === 'client' && id && !back){ pushRecent(id); sideQ = ''; }
  if(!back){ try{ history.pushState({route}, '', location.href); }catch(e){} }
  render();
  const m = scrollMem.get(routeKey(route));                                 // 뒤로 오거나 10분 안에 다시 온 화면은 보던 위치로
  window.scrollTo(0, m && (back || Date.now() - m.at < 600000) ? m.y : 0);
}
window.addEventListener('popstate', e => { const r = (e.state && e.state.route) || {name:'home', id:null}; if(db && !$('#dlg').open) go(r.name, r.id, true); });

function ckItem(rid, kind, i, x, meta){                                   // 11/16 d: 완료 · 해당 없음(사유) · 미처리
  const na = x.na ? ` <small class="na-why">해당 없음${x.na.note ? ': ' + esc(x.na.note) : x.na.why && typeof NA_WHY !== 'undefined' ? ': ' + esc(NA_WHY[x.na.why] || '') : ''}</small>` : '';
  const nb = x.done ? '' : `<button type="button" class="ck-na" data-ck-na="${esc(rid)}|${kind}|${i}" title="${x.na ? '해당 없음 취소' : '이번 건에는 필요 없는 단계 — 사유를 남김'}">${x.na ? '되돌리기' : '해당 없음'}</button>`;
  return `<li class="${x.done ? 'done' : x.na ? 'na' : ''}"${meta ? ` title="${esc(stepMetaTitle(meta))}"` : ''}><label><input type="checkbox" data-ck="${esc(rid)}|${kind}|${i}"${x.done ? ' checked' : ''}><span>${esc(x.text)}${meta && meta.done && !x.done ? ` <small class="hint">완료: ${esc(meta.done)}</small>` : ''}${x.done && x.doneAt ? `<small${x.auto ? ` title="자동 체크: ${esc(x.auto)}"` : ''}>${esc(x.doneAt)}${x.auto ? ' · 자동' : ''}</small>` : ''}</span>${na}</label>${nb}</li>`;
}
/* 기록 단계 색 띠: 조치 필요(빨강) · 진행(파랑) · 선적 대기(청록, 수출 수리 후) · 정산 대기(초록) · 보류(회색) */
function recBand(r){
  if(r.status === '완료') return {k:'done', t:'완료'};
  if(r.status === '보류') return {k:'hold', t:'보류'};
  const rs = typeof replyState === 'function' ? replyState(r) : null;     // 12/09 문의 회신 상태
  const overdue = (r.deadlines || []).some(d => !d.done && daysLeft(d.due) < 0);
  if(rs && !overdue) return rs.k === 'replied' ? {k:'reply', t:`회신 완료 ${mmdd(rs.at)} · 추가 질의 대기`} : {k:'act', t:rs.follow ? '추가 질의 — 회신 필요' : '문의 — 회신 필요'};
  const stale = bizDaysSince(lastActivity(r)) >= STALE_DAYS && !(typeof waitHold === 'function' && waitHold(r));   // 대기 지정·재확인일 전이면 무변동 아님
  if(overdue || stale) return {k:'act', t:overdue ? '지난 기한 있음' : `${STALE_DAYS}영업일 넘게 변화 없음`};
  if(isExp(r) && typeof exportState === 'function'){ const es = exportState(r); if(es && es.k === 'shipchk') return {k:'act', t:exportLine(r)}; if(es && ['ship', 'after', 'closeable'].includes(es.k)) return {k:es.k === 'ship' ? 'ship' : 'settle', t:exportLine(r)}; }   // 11/16 수출 단계 표시
  if(isImp(r) && typeof importState === 'function'){ const is = importState(r); if(is && ['after', 'closeable'].includes(is.k)) return {k:'settle', t:ioLine(r)}; if(is && is.k === 'clr') return {k:'prog', t:ioLine(r)}; }   // 11/16 c 수입 단계 표시
  if(stageOf(r).customs) return {k:'settle', t:`${stageName(r, 'customs')} · 청구 대기`};
  if(isExp(r) && stageOf(r).accept) return {k:'ship', t:'수리완료 · 선적 대기'};
  return {k:'prog', t:'진행 중'};
}
let moreOpen = new Set();
function recordHTML(r, o = {}){
  const active = r.status !== '완료';
  const ck = r.checklist || [], dc = r.docs || [];
  const ckDone = ck.filter(x => x.done || x.na).length, dcDone = dc.filter(x => x.done || x.na).length, naN = ck.filter(x => x.na).length + dc.filter(x => x.na).length;   // 해당 없음도 처리된 것으로
  const total = ck.length + dc.length, pct = total ? Math.round((ckDone + dcDone) / total * 100) : 0;
  const dls = (r.deadlines || []).filter(d => !d.done).sort((a,b) => a.due.localeCompare(b.due));
  const links = (r.links || []).filter(safeUrl);
  const item = r.itemId ? db.items.find(i => i.id === r.itemId) : null;
  const tags = (r.tags || []).length ? `<div class="tags">${r.tags.map(t => `<span class="tag">${hl(t)}</span>`).join('')}</div>` : '';
  const linkHtml = links.length ? `<div class="links">${links.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(linkLabel(u))}</a>`).join('')}</div>` : '';
  const ckHtml = total && !o.compact ? `${typeof flowSteps === 'function' && flowSteps(r) ? '' : `<div class="progress" aria-hidden="true"><i style="width:${pct}%"></i></div>`}
    <details class="ck" data-ck-rec="${esc(r.id)}"${openCk.has(r.id) ? ' open' : ''}><summary>${ck.length ? `단계 ${ckDone}/${ck.length}` : ''}${ck.length && dc.length ? ', ' : ''}${dc.length ? `서류 ${dcDone}/${dc.length}` : ''}${naN ? ` · 해당 없음 ${naN}` : ''}</summary>
      ${ck.length ? `<ul>${ck.map((x,i) => ckItem(r.id,'c',i,x, stepMetaOf(r, x.text))).join('')}</ul>` : ''}
      ${dc.length ? `<p class="ck-sub">필요 서류</p><ul>${dc.map((x,i) => ckItem(r.id,'d',i,x)).join('')}</ul>` : ''}
    </details>` : '';
  const dateCol = active
    ? `${esc(r.startDate || '')}<small>${r.status === '보류' ? '보류' : '접수'}</small>`
    : `${esc(r.date)}${r.startDate && r.startDate !== r.date ? `<small>접수 ${esc(r.startDate.slice(5))}</small>` : ''}`;
  const inqN = (db.inquiries || []).filter(q => q.recId === r.id).length;
  const byLine = accounts.length > 1 && r.createdBy ? `<small>${r.createdBy === 'auto' ? '자동' : esc(accountName(r.createdBy))}</small>` : '';
  const band = recBand(r), dsHtml = o.compact ? '' : docsHTML(r), missDocs = /class="doc miss"/.test(dsHtml), guide = active && !o.compact ? guideHTML(r) : '';
  const guideTop = guide && !(r.checklist || []).length;               // 막 시작한 건(체크리스트 없음)은 유사 업무 가이드를 바로 보여 줌
  const flow = o.compact ? '' : flowHTML(r);                          // 12/09 PI·PO → B/L → CI·PL → 신고·수리 → 정산서 → 완료
  const moreInner = o.compact ? '' : mailsHTML(r) + (missDocs && !flow ? '' : dsHtml) + (typeof carrierHTML === 'function' ? carrierHTML(r) : '') + (guideTop ? '' : guide) + tags + linkHtml + stageWhyHTML(r) + filesHTML(r);   // 12/09: customs@ 메일을 맨 위로
  const nM = (r.mails || []).length, nF = (r.files || []).filter(f => f.name).length;
  const more = moreInner.trim() ? `<details class="more" data-more-rec="${esc(r.id)}"${moreOpen.has(r.id) ? ' open' : ''}><summary>더보기${nM ? ` · 메일 ${nM}` : ''}${nF ? ` · 자료 ${nF}` : ''}${guide && !guideTop ? ' · 유사 업무' : ''}</summary>${moreInner}</details>` : '';
  return `<article class="rec b-${band.k}${r.special ? ' sp' : ''}" title="${esc(band.t)}">
    <div class="rec-date">${dateCol}${byLine}</div>
    <div class="rec-body">
      <div class="rec-head">${caseTagHTML(r)}${active ? (band.k === 'reply' ? `<span class="status reply" title="우리 답장이 마지막 메일 — 추가 질의가 오면 다시 '회신 필요'">회신 완료</span>` : `<span class="status ${esc(r.status)}">${esc(r.status)}</span>`) : ''}${r.special ? '<span class="stamp">특이</span>' : ''}<h4>${hl(r.title)}</h4></div>
      <div class="rec-meta">${o.showClient ? `<button class="linkish" data-go="client" data-id="${esc(r.clientId)}">${esc(clientName(r.clientId))}</button>` : ''}<span class="tag type">${esc(r.type)}</span>${typeof recPayKind === 'function' && recPayKind(r) === 'monthly' ? '<span class="tag how" title="월별납부 업체 — 관세는 그 달 말일 일괄 납부, 고지서는 업체에 메일로 송부">월별납부</span>' : typeof recPayKind === 'function' && recPayKind(r) === 'single' ? '<span class="tag how" title="개별납부고지서·사후납부 안내 건 — 수리일부터 15일">개별 납부</span>' : ''}${typeof vatDeferOf === 'function' && vatDeferOf(r) ? `<span class="tag how" title="수입 때 부가세를 내지 않음(부가세 신고 때 정산) — ${esc(vatDeferOf(r).src)} 기준">부가세 납부유예${vatDeferOf(r).duty === 0 ? ' · 관세 0' : ''}</span>` : ''}${typeof settleTagHTML === 'function' ? settleTagHTML(r) : ''}${typeof routeTagHTML === 'function' ? routeTagHTML(r) : ''}${item ? `<span>${hl(item.name)}</span>` : ''}${r.bl ? `<span class="ref">B/L ${hl(r.bl)}</span>` : ''}${r.refNo ? `<span class="ref">${hl(r.refNo)}</span>` : ''}${typeof recLedgerHTML === 'function' ? recLedgerHTML(r) : ''}${typeof recReviewHTML === 'function' ? recReviewHTML(r) : ''}${!o.compact ? procVerHTML(r) + (typeof procPickHTML === 'function' && r.status !== '완료' ? procPickHTML(r) : '') : ''}${r.assignee ? `<span class="who-tag">담당 ${esc(assigneeName(r.assignee))}</span>` : ''}${stageHTML(r)}${causesOf(r).map(c => `<span class="tag cause">${esc(c)}</span>`).join('')}${dls.map(d => `<span class="dl-chip">${ddayHTML(d.due)}${esc(d.kind)}</span>`).join('')}${inqN ? `<button class="tag" data-inq-rec="${esc(r.id)}" title="이 기록과 연결된 세관 질의">세관 질의 ${inqN}</button>` : ''}</div>
      ${active && !o.compact && typeof caseSumHTML === 'function' ? caseSumHTML(r) : ''}
      ${flow}${o.compact ? '' : pinMailHTML(r)}
      ${!o.compact && r.summary ? `<p class="rec-sum" title="눌러서 펼치기">${hl(r.summary)}</p>` : ''}
      ${r.special && r.specialNote ? `<div class="special-note"><strong>특이 처리 내용</strong><p class="rec-sum" title="눌러서 펼치기">${hl(r.specialNote)}</p>${(r.reflected||[]).length ? `<span class="reflected">절차에 반영됨</span>` : ''}</div>` : ''}
      ${active && !o.compact ? suggestHTML(r) + (guideTop ? guide : '') : ''}
      ${missDocs && !flow ? dsHtml : ''}
      ${ckHtml}
      ${more}
    </div>
    <div class="rec-act">
      <button class="mini" data-edit-rec="${esc(r.id)}">수정</button>
      ${active ? `<button class="mini strong" data-complete="${esc(r.id)}">완료 처리</button>` : ''}
      ${stageActsHTML(r)}
      ${o.compact ? '' : `<button class="mini" data-inq-new="${esc(r.id)}" title="세관에 문의하거나 세관이 요구한 내용을 기록">질의 기록</button>`}
      ${r.special ? `<button class="mini" data-reflect="${esc(r.id)}">절차에 반영</button>` : ''}
      ${!o.compact && typeof caseNextBtn === 'function' ? caseNextBtn(r) : ''}
    </div>
  </article>`;
}
function procHTML(p, o = {}){
  return `<section class="proc${o.common ? ' is-common' : ''}${isOverlay(p) ? ' is-ov' : ''}">
    <header><span class="tag type">${esc(p.type)}</span><h4>${hl(p.title)}</h4>${o.common ? '<span class="note">공통 절차</span>' : ''}${isOverlay(p) ? '<span class="note">업체 특이사항</span>' : ''}${o.showClient ? `<span class="note">${esc(clientName(p.clientId))}</span>` : ''}<span class="tag">${esc(procVerStr(p))}</span>
      <span class="p-act"><button class="mini" data-start-proc="${esc(p.id)}">이 절차로 시작</button><button class="mini" data-edit-proc="${esc(p.id)}">수정</button></span></header>
    ${overlayHeadHTML(p)}
    ${(p.steps || []).length ? procStepsHTML(p, hl) : ''}
    ${p.docs ? `<div class="proc-docs"><strong>필요 서류</strong><p>${hl(p.docs)}</p></div>` : ''}
    ${isOverlay(p) ? (p.ownCautions ? `<div class="proc-caution"><strong>업체 주의</strong><p>${hl(p.ownCautions)}</p></div>` : '') + ((procBase(p) || {}).cautions ? `<div class="proc-caution common"><strong>공통 주의</strong><p>${hl(procBase(p).cautions)}</p></div>` : '')
      : p.cautions ? `<div class="proc-caution"><strong>주의</strong><p>${hl(p.cautions)}</p></div>` : ''}
    <div class="upd">최종 수정 ${esc((p.updatedAt || '').slice(0,10))}</div>
  </section>`;
}
function deadlineRow({r, d}){
  return `<div class="dl-row">
    <input type="checkbox" data-dl="${esc(r.id)}|${esc(d.id)}" title="처리 완료로 표시" aria-label="${esc(d.kind)} 처리 완료">
    ${ddayHTML(d.due)}
    <div><strong>${esc(d.kind)}</strong> ${typeof dlSrcTag === 'function' ? dlSrcTag(d) : ''} <span class="hint">${esc(d.due)}${d.base ? `, 기준일 ${esc(d.base)}` : ''}</span>${d.kind === '수출물품 적재기한' && !d.done ? ` <button class="linkish" data-dl-ext="${esc(r.id)}|${esc(d.id)}" title="적재기한 연장 승인을 받았으면 승인된 날짜를 넣습니다">연장 승인 입력</button>` : ''}
      <div class="hint"><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.title)}</button> (${esc(clientName(r.clientId))})</div></div>
  </div>`;
}

/* ---------- views ---------- */
/* ---------- 오늘 할 일: 흩어진 경고를 급한 순서로 한 목록에 ----------
   빨강(조치): 지난 기한 · 새 의뢰 후보 · 24시간 넘은 미연결 메일 / 주황(확인): 3일 안 기한 · 확인 알림 / 파랑(진행): 제안 / 회색(참고): 3영업일 무변동 */
let todayMine = null;
function mineRec(r){ return !me || r.assignee === me.id || (!r.assignee && r.createdBy === me.id); }
function todayItems(){
  if(todayMine === null) todayMine = accounts.length > 1 && !isAdmin();
  const mine = r => !todayMine || mineRec(r), out = [];
  const recLine = r => `${r.caseNo ? r.caseNo + ' · ' : ''}${clientName(r.clientId)} · ${r.title}`;
  openDeadlines().filter(x => mine(x.r)).forEach(({r, d}) => {
    const n = daysLeft(d.due); if(n > 3) return;
    out.push({rid:r.id, lvl:n < 0 ? 'act' : 'chk', pri:n < 0 ? 0 : 3, kind:n < 0 ? '지난 기한' : '기한 임박', title:`${d.kind} ${d.due} ${n < 0 ? '(D+' + (-n) + ')' : n === 0 ? '(오늘)' : '(D-' + n + ')'}`, sub:recLine(r),
      acts:`<button class="mini strong" data-dl-done="${esc(r.id)}|${esc(d.id)}">처리 완료</button><button class="mini" data-edit-rec="${esc(r.id)}">기록</button>`});
  });
  const later = db.checkLater || {}, td = today();
  if(mailCache && typeof rvCheckRows === 'function') rvCheckRows().filter(x => !((later[x.row.key] || {}).until > td)).forEach(x => {   // 12/09: 검토 문의는 '새 의뢰·업무 시작'이 아니라 문의 회신으로 — 확인함 '문의 답변 초안'과 같은 줄
    out.push({mk:x.t.key, cl:x.row.t2.split(' · ')[0], lvl:x.row.lvl === 'act' ? 'act' : 'chk', pri:x.row.lvl === 'act' ? 1.3 : 2.5, kind:'문의 회신', title:x.row.t1, sub:x.row.t2,
      acts:`<button class="mini strong" data-rv="${esc(x.t.key)}">${x.rv ? '초안 보기' : '초안 만들기'}</button><button class="mini" data-mail-attach="${esc(x.t.key)}">기록에 붙이기</button><button class="mini" data-chk-later="${esc(x.row.key)}">나중에</button>`});
  });
  if(mailCache) mailThreadsList().map(t => ({t, f:threadFlags(t)})).filter(x => !x.f.old && !x.f.ref && threadKind(x.t) !== 'review' && (x.f.request || x.f.ageH >= OVERDUE_H) && !((later['mail:' + x.t.key] || {}).until > td)).forEach(({t, f}) => {
    out.push({mk:t.key, cl:f.client ? f.client.name : '업체 미지정', lvl:'act', pri:f.request ? 1 : 2, kind:f.request ? '새 의뢰' : '미연결 메일', title:t.last.subject || '(제목 없음)', sub:`${f.client ? f.client.name : '업체 미지정'} · ${t.ms.length}통 · ${Math.floor(f.ageH / 24) ? Math.floor(f.ageH / 24) + '일' : Math.floor(f.ageH) + '시간'} 경과`,
      acts:`<button class="mini strong" data-mail-make="${esc(t.key)}">업무 시작</button><button class="mini" data-mail-attach="${esc(t.key)}">기록에 붙이기</button><button class="mini" data-chk-later="${esc('mail:' + t.key)}">나중에</button><button class="mini ghosty" data-mail-ignore="${esc(t.key)}">업무 아님</button>`});
  });
  openAlerts().forEach(a => out.push({rid:db.records.some(r => r.id === a.tid) ? a.tid : '', lvl:'chk', pri:4, kind:'확인 알림', title:a.title, sub:String(a.text || '').split('\n')[0].slice(0, 120), acts:`${alertTargetHTML(a)}<button class="mini strong" data-alert-done="${esc(a.id)}">확정</button>`}));
  db.records.filter(r => r.status !== '완료' && r.status !== '보류' && mine(r)).forEach(r => suggestions(r).forEach(sg => out.push({rid:r.id, lvl:'prog', pri:5, kind:'제안', title:sg.text, sub:recLine(r),
    acts:`<button class="mini strong" data-sug="${esc(r.id)}|${esc(sg.key)}">${esc(sg.label)}</button><button class="mini" data-sug-off="${esc(r.id)}|${esc(sg.key)}">무시</button>`})));
  if(typeof caseTodayItems === 'function') out.push(...caseTodayItems(mine, recLine));
  db.records.filter(r => r.status !== '완료' && r.status !== '보류' && mine(r) && isExp(r)).forEach(r => { const es = exportState(r);   // 11/16: 선적 예정일이 지났는데 선적 근거 없음
    if(es && es.k === 'shipchk') out.push({rid:r.id, lvl:'chk', pri:3.5, kind:'선적 확인', title:es.t, sub:recLine(r), acts:`<button class="mini strong" data-ship-set="${esc(r.id)}">선적 일정</button><button class="mini" data-cs-wait="${esc(r.id)}">포워더 회신 대기</button>`}); });
  if(typeof payModeOf === 'function' && td.slice(8) >= '20'){             // 11/16 e: 20일부터 — 이번 달 수입이 있는 월별납부 업체에 고지서 메일을 보냈는지
    const ym = td.slice(0, 7);
    db.clients.filter(c => !c.archived && payModeOf(c.id) === 'monthly' && !((later['paynt:' + c.id + ym] || {}).until > td)).forEach(c => {
      const n = db.records.filter(r => r.clientId === c.id && recPayKind(r) === 'monthly' && String((r.stage || {}).accept || (r.stage || {}).customs || r.startDate || '').slice(0, 7) === ym).length;
      if(!n || ((c.payAuto || {}).notices || []).some(x => x.date.slice(0, 7) === ym)) return;
      out.push({cl:c.name, lvl:'chk', pri:3.6, kind:'월별납부 고지서', title:`${c.name} ${ym} 월별납부고지서 송부 확인 (이번 달 수입 ${n}건)`, sub:'월별납부 업체 — 고지서를 업체에 메일로 보냈는지 확인(제목·첨부에 ‘월별납부고지서’가 있으면 자동 확인)', acts:`<button class="mini" data-go="client" data-id="${esc(c.id)}">업체</button><button class="mini" data-chk-later="${esc('paynt:' + c.id + ym)}">나중에</button>`});
    });
  }
  staleRecords().filter(x => mine(x.r)).forEach(x => out.push({rid:x.r.id, lvl:'ref', pri:6, kind:'무변동', title:`${x.n}영업일 넘게 메일·자료·기록 변화 없음`, sub:recLine(x.r), acts:`<button class="mini" data-edit-rec="${esc(x.r.id)}">기록</button>`}));
  return out.sort((a, b) => a.pri - b.pri);
}
/* ---------- 11/15 홈: '오늘 처리할 목록' 하나 ----------
   한 줄 요약(긴급·확인 필요·회신 대기·진행 중) + 필터 4개 + 사건 단위 목록(우선 · 업체·사건 · 필요한 조치 · 기한 · 담당 · 처리).
   한 사건의 여러 항목(기한·제안·알림…)은 한 행에 묶고, 펼치면 항목별 버튼이 따로 있다(서로 다른 원인을 한 버튼으로 지우지 않음). */
const HOME_PAGE = 20, LV_LABEL = {act:'긴급', chk:'확인', prog:'진행', ref:'참고'}, LV_ORD = {act:0, chk:1, prog:2, ref:3};
let homeTab = 'now', homePage = 0;
function nearDue(r){ const d = (r.deadlines || []).filter(x => !x.done).sort((a, b) => a.due.localeCompare(b.due))[0]; return d || null; }
function dueCell(d){ if(!d) return '<span class="hint">-</span>'; const n = daysLeft(d.due); return `<span class="due${n < 0 ? ' bad' : n <= 3 ? ' warn' : ''}" title="${esc(d.kind)}">${esc(d.due.slice(5))} ${n < 0 ? 'D+' + (-n) : n === 0 ? '오늘' : 'D-' + n}</span>`; }
const firstBtn = acts => (String(acts || '').match(/<button[^>]*>[\s\S]*?<\/button>/) || [''])[0];
function homeRowsNow(){
  const by = new Map();
  todayItems().forEach(x => { const k = x.rid ? 'r:' + x.rid : x.mk ? 'm:' + x.mk : 'x:' + x.kind + x.title; if(!by.has(k)) by.set(k, []); by.get(k).push(x); });
  runFails().forEach(f => by.set('run:' + f.k, [{kind:'수집 실패', title:f.label, sub:f.s.err, cl:'자동 수집', lvl:'act', pri:-1, acts:`<button class="mini strong" data-go="status">수집 상태</button>`}]));   // 수집기 멈춤·저장 실패는 맨 위
  return [...by.values()].map(xs => { xs.sort((a, b) => a.pri - b.pri); const r = xs[0].rid ? db.records.find(y => y.id === xs[0].rid) : null; return {r, xs, lvl:xs.reduce((m, x) => LV_ORD[x.lvl] < LV_ORD[m] ? x.lvl : m, 'ref'), pri:xs[0].pri}; })
    .sort((a, b) => LV_ORD[a.lvl] - LV_ORD[b.lvl] || a.pri - b.pri || (nearDue(a.r || {}) || {due:'9'}).due.localeCompare((nearDue(b.r || {}) || {due:'9'}).due));
}
function homeWaitRows(){
  const out = [], seen = new Set();
  (typeof waitList === 'function' ? waitList() : []).forEach(w => { if(w.rec) seen.add(w.rec.id);
    out.push({r:w.rec || null, lvl:w.days >= 7 ? 'act' : w.days >= 3 ? 'chk' : 'ref', xs:[{kind:'회신 대기', title:`${w.days}일째 — ${w.last.subject || ''}`, sub:w.client ? w.client.name : '', cl:w.client ? w.client.name : '', acts:`<button class="mini" data-wait-list>회신 대기 목록</button>`}]}); });
  db.records.filter(r => r.status !== '완료' && r.wait && r.wait.who && !seen.has(r.id)).forEach(r => { const w = r.wait, d = waitDays(w) || 0;
    out.push({r, lvl:w.recheck && w.recheck <= today() ? 'act' : 'ref', xs:[{kind:'대기', title:`${WAIT_PARTY[w.who] || w.who} ${w.note || ''} — ${d}일째${w.recheck ? ` · 재확인 ${w.recheck.slice(5)}` : ''}`, sub:'', acts:`<button class="mini strong" data-cs-clear="${esc(r.id)}">대기 해제</button><button class="mini" data-cs-wait="${esc(r.id)}">대기 수정</button>`}]}); });
  return out.sort((a, b) => LV_ORD[a.lvl] - LV_ORD[b.lvl]);
}
function homeRowsAll(now){
  const m = new Map(now.filter(x => x.r).map(x => [x.r.id, x]));
  const mine = r => !todayMine || mineRec(r);
  const rows = db.records.filter(r => r.status !== '완료' && mine(r)).map(r => m.get(r.id) || {r, xs:[], lvl:r.status === '보류' ? 'ref' : recBand(r).k === 'act' ? 'chk' : 'prog', pri:9});
  return [...now.filter(x => !x.r), ...rows].sort((a, b) => LV_ORD[a.lvl] - LV_ORD[b.lvl] || a.pri - b.pri || (nearDue(a.r || {}) || {due:'9'}).due.localeCompare((nearDue(b.r || {}) || {due:'9'}).due) || ((a.r || {}).startDate || '').localeCompare((b.r || {}).startDate || ''));
}
function homeRowHTML(x){
  const r = x.r, top = x.xs[0], cnt = {};
  x.xs.forEach(i => { cnt[i.kind] = (cnt[i.kind] || 0) + 1; });
  const ttl = top ? String(top.title).replace(/\s\d{4}-\d{2}-\d{2}\s\((D[+-]\d+|오늘)\)$/, '') : '';
  const action = top ? `${esc(top.kind)}: ${esc(ttl)}` : r ? esc(nextAction(r).t || r.status) + (recIO(r) && typeof ioLine === 'function' && ioLine(r) ? `<span class="hint"> · ${esc(ioLine(r))}</span>` : '') : '';
  const more = Object.keys(cnt).length > 1 || x.xs.length > 1 ? `<span class="hint"> · ${Object.entries(cnt).map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</span>` : '';
  const who = r ? `<b>${esc(clientName(r.clientId))}</b><span class="hint">${esc(`${r.caseNo ? r.caseNo + ' · ' : ''}${r.title || ''}`)}</span>` : `<b>${esc(top.cl || '')}</b><span class="hint">${esc(top.title || '')}</span>`;
  const btn = top ? firstBtn(top.acts) : r ? `<button class="mini" data-edit-rec="${esc(r.id)}">기록</button>` : '';
  const body = `${x.xs.map(i => `<div class="todo lv-${i.lvl || x.lvl}"><span class="t-kind">${esc(i.kind)}</span><div class="t-main"><strong>${esc(i.title)}</strong>${i.sub ? `<span class="hint">${esc(i.sub)}</span>` : ''}</div><div class="t-act">${i.acts || ''}</div></div>`).join('')}
    ${r ? `<div class="wrow-rec"><span class="hint">다음 조치: ${esc(nextAction(r).t || '-')}</span> ${stageHTML(r)} <button class="mini" data-edit-rec="${esc(r.id)}">기록 열기</button>${r.clientId ? ` <button class="mini" data-go="client" data-id="${esc(r.clientId)}">업체</button>` : ''}</div>${stageWhyHTML(r)}` : ''}`;
  return `<details class="wrow lv-${x.lvl}"><summary><span class="pri lv-${x.lvl}">${LV_LABEL[x.lvl]}</span><span class="w-who">${who}</span><span class="w-act">${action}${more}</span><span class="w-due">${r ? dueCell(nearDue(r)) : ''}</span><span class="w-as">${r ? esc(assigneeName(r.assignee) || '-') : ''}</span><span class="w-btn">${btn}</span></summary><div class="wrow-body">${body}</div></details>`;
}
function checkRowsFlat(){
  const g = checkGroups();
  return g.flatMap(x => x.rows.map(rw => ({r:null, lvl:rw.lvl === 'act' ? 'act' : 'chk', pri:0, xs:[{kind:x.s, title:rw.t1, sub:rw.t2, cl:x.s, acts:rw.acts, lvl:rw.lvl}]}))).sort((a, b) => LV_ORD[a.lvl] - LV_ORD[b.lvl]);
}
function viewHome(){
  const now = homeRowsNow(), nowRows = now.filter(x => x.lvl === 'act' || x.lvl === 'chk');
  const active = db.records.filter(r => r.status !== '완료');
  const waits = homeWaitRows(), nCheck = checkCount(), urgent = nowRows.filter(x => x.lvl === 'act').length;
  if(homeTab === 'check') homeTab = 'now';                                 // 11/20: 확인은 확인함 한 곳으로
  const tabs = [['now', '지금 처리', nowRows.length], ['wait', '회신 대기', mailCache ? waits.length : '–'], ['all', '전체', active.length]];
  const rows = homeTab === 'wait' ? waits : homeTab === 'all' ? homeRowsAll(now) : nowRows;
  const pages = Math.max(1, Math.ceil(rows.length / HOME_PAGE)); if(homePage >= pages) homePage = pages - 1;
  const pager = pages > 1 ? `<div class="pager"><button class="mini" data-home-page="${homePage - 1}"${homePage ? '' : ' disabled'}>‹ 이전</button><span>${homePage + 1} / ${pages} 쪽 · ${rows.length}건</span><button class="mini" data-home-page="${homePage + 1}"${homePage < pages - 1 ? '' : ' disabled'}>다음 ›</button></div>` : '';
  const auto7 = db.records.filter(r => r.autoDone && r.status === '완료' && daysLeft((r.autoDone.at || '').slice(0, 10)) >= -7).length;
  const up = openDeadlines().filter(x => daysLeft(x.d.due) > 3).length;
  const empty = {now:'지금 처리할 항목이 없습니다. ‘전체’에서 진행 중 업무를 보세요.', check:'확인할 것이 없습니다.', wait:mailCache ? '회신을 기다리는 건이 없습니다.' : '메일을 불러오는 중입니다.', all:'진행 중인 업무가 없습니다. 새 건은 ‘업무 시작’으로 등록하세요.'}[homeTab];
  const tabHTML = ([k, l, n]) => `<button class="tab${homeTab === k ? ' on' : ''}" data-home-tab="${k}">${l} <span class="cnt">${n}</span>${k === 'now' && urgent ? ` <span class="urg">긴급 ${urgent}</span>` : ''}</button>`;
  return `<div class="tabs home-tabs" role="tablist">${tabs.map(tabHTML).join('')}
    <details class="help-mini"><summary title="안내">?</summary><div><p class="legend"><span class="lg act">긴급: 지난 기한·새 의뢰·24시간 넘은 메일·재확인일</span><span class="lg chk">확인: 3일 안 기한·확인 알림·근거 확인</span><span class="lg prog">진행</span><span class="lg ref">참고: 무변동·보류</span></p><p class="hint">숫자는 사건(메일 대화) 기준. 행을 누르면 항목별 처리 버튼·다음 조치·단계 근거가 펼쳐집니다. 업체·B/L·신고번호는 위 검색(/)으로 찾으세요.</p></div></details>
    <span class="sp"></span>${nCheck ? `<button class="mini" data-go="check" title="자동으로 정하지 못한 것·알림 — 확인함에서 종류별로">확인함 <span class="cnt warn">${nCheck}</span></button>` : ''}${accounts.length > 1 ? `<button class="mini" data-today-mine>${todayMine ? '내 담당만 ✓' : '내 담당만'}</button>` : ''}
    <button class="primary" data-new-rec data-status="진행중">업무 시작</button><details class="more-act"><summary class="ghost">더 ▾</summary><div><button class="ghost" data-new-rec data-status="완료">완료 기록 남기기</button><button class="ghost" data-new-proc>처리 절차 추가</button><button class="ghost" data-new-client>업체 추가</button></div></details>
  </div>
  ${typeof etaBoxHTML === 'function' ? etaBoxHTML() : ''}
  <div class="wlist">
    <div class="wrow-head"><span>우선</span><span>업체·사건</span><span>필요한 조치</span><span>기한</span><span>담당</span><span>처리</span></div>
    ${rows.length ? rows.slice(homePage * HOME_PAGE, (homePage + 1) * HOME_PAGE).map(homeRowHTML).join('') : `<p class="empty">${empty}</p>`}
    ${pager}
  </div>
  <p class="home-foot hint">${auto7 ? `<button class="linkish" data-go="active" data-auto-open>자동 처리 확인 ${auto7}건(7일)</button> · ` : ''}${up ? `4일 이후 기한 ${up}건은 ‘전체’ 기한 열 · ` : ''}<button class="linkish" data-go="active">진행 중 전체·검색 →</button>${todayMine ? ' · 기한·제안·무변동은 내 담당 건만, 메일·알림은 모두' : ''}</p>`;
}

let activeMode = 'list', activeSort = {k:'band', dir:1}, activePage = 0, activeQ = '', activeAutoOpen = false;
function activeTableHTML(rows){
  if(activePage * 20 >= rows.length) activePage = Math.max(0, Math.ceil(rows.length / 20) - 1);
  const order = {act:0, prog:1, ship:2, settle:3, reply:3.5, hold:4};
  const nextDl = r => (r.deadlines || []).filter(d => !d.done).sort((a, b) => a.due.localeCompare(b.due))[0];
  const val = {band:r => order[recBand(r).k], client:r => clientName(r.clientId), title:r => r.title || '', type:r => r.type || '', who:r => assigneeName(r.assignee) || '', dday:r => { const d = nextDl(r); return d ? d.due : '9999'; },
    quiet:r => -bizDaysSince(lastActivity(r)), start:r => r.startDate || '', caseNo:r => r.caseNo || ''};
  const k = val[activeSort.k] ? activeSort.k : 'band', f = val[k];
  const sorted = rows.slice().sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * activeSort.dir || (a.startDate || '').localeCompare(b.startDate || ''); });
  const th = (key, label, cls = '') => `<th class="${cls}"><button class="th-sort${activeSort.k === key ? ' on' : ''}" data-asort="${key}">${label}${activeSort.k === key ? (activeSort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<div class="table-wrap"><table class="grid act-table"><thead><tr>${th('band', '단계')}${th('caseNo', '케이스')}${th('client', '업체')}${th('title', '제목')}${th('type', '유형')}${th('who', '담당')}${th('dday', '다음 기한')}${th('quiet', '최근 변화')}${th('start', '접수일')}</tr></thead><tbody>
    ${sorted.slice(activePage * 20, (activePage + 1) * 20).map(r => { const b = recBand(r), d = nextDl(r), q = bizDaysSince(lastActivity(r)), c = db.clients.find(x => x.id === r.clientId);
      return `<tr class="b-${b.k}"><td><span class="band-dot ${b.k}"></span>${esc(b.t)}</td><td class="hs">${esc(r.caseNo || '')}</td><td>${c ? `<button class="linkish" data-go="client" data-id="${esc(c.id)}">${esc(c.name)}</button>${cautionBadge(c)}` : ''}</td>
        <td><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.title)}</button>${r.special ? ' <span class="stamp sm">특이</span>' : ''}${typeof caseNextLine === 'function' ? caseNextLine(r) : ''}</td><td>${esc(r.type)}</td><td>${esc(assigneeName(r.assignee) || '-')}</td>
        <td>${d ? `${ddayHTML(d.due)} <span class="hint">${esc(d.kind)}</span>` : '<span class="hint">-</span>'}</td><td class="${q >= STALE_DAYS ? 'bad' : ''}">${q === 0 ? '오늘' : q + '영업일 전'}</td><td>${esc(r.startDate || '')}</td></tr>`; }).join('')}
  </tbody></table></div>${pagerHTML('act-page', activePage, sorted.length)}`;
}
/* 11/15 b: 쪽 넘김 공통 — 20건 단위 */
function pagerHTML(attr, page, total, size = 20){
  const pages = Math.max(1, Math.ceil(total / size));
  return pages > 1 ? `<div class="pager"><button class="mini" data-${attr}="${page - 1}"${page ? '' : ' disabled'}>‹ 이전</button><span>${page + 1} / ${pages} 쪽 · ${total}건</span><button class="mini" data-${attr}="${page + 1}"${page < pages - 1 ? '' : ' disabled'}>다음 ›</button></div>` : '';
}
/* 11/15: 홈에서 옮겨 온 것 — 자동 완료(7일, 되돌리기)·최근 완료·특이 처리 사례. 접어 두고 필요할 때만 그림 */
function activeDoneHTML(){                                               // 11/15 b: 접힌 영역은 펼칠 때 그림(lazyHTML)
  const auto = db.records.filter(r => r.autoDone && r.status === '완료' && daysLeft((r.autoDone.at || '').slice(0, 10)) >= -7).length;
  const done = db.records.filter(r => r.status === '완료'), sp = done.filter(r => r.special).length;
  const box = (k, label, open) => `<details class="home-more" data-lazy="${k}"${k === 'auto' ? ' id="autoDoneBox"' : ''}${open ? ' open' : ''}><summary>${label}</summary><div class="lazy-body">${open ? lazyHTML(k) : ''}</div></details>`;
  return `<div class="done-more">${auto ? box('auto', `자동 처리 확인 — 7일 자동 완료 ${auto}건`, activeAutoOpen) : ''}${box('done', `최근 완료 기록 ${Math.min(done.length, 10)}건`)}${box('sp', `특이 처리 사례 ${Math.min(sp, 10)}건`)}</div>`;
}
function lazyHTML(k){
  const li = r => `<li><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.caseNo || '')} ${esc(r.title)}</button> <span class="hint">${esc(clientName(r.clientId))} · ${esc(recDate(r))}</span></li>`;
  if(k === 'auto') return `<ul class="plain">${db.records.filter(r => r.autoDone && r.status === '완료' && daysLeft((r.autoDone.at || '').slice(0, 10)) >= -7).sort((a, b) => (b.autoDone.at || '').localeCompare(a.autoDone.at || '')).map(r => `<li><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.caseNo || '')} ${esc(r.title)}</button> <span class="hint">${esc(clientName(r.clientId))} · ${esc(r.autoDone.reason)}</span> <button class="mini" data-undo-auto="${esc(r.id)}">되돌리기</button></li>`).join('')}</ul>`;
  if(k === 'done' || k === 'sp'){ const xs = db.records.filter(r => r.status === '완료' && (k === 'done' || r.special)).sort(byDateDesc).slice(0, 10); return `<ul class="plain">${xs.map(li).join('') || `<li class="hint">${k === 'sp' ? '일반 절차와 다르게 처리한 건을 기록하면 여기에 모입니다.' : '아직 없습니다.'}</li>`}</ul>${k === 'sp' ? '<p class="hint">더 찾을 때는 위 검색(/)이나 매뉴얼 화면.</p>' : ''}`; }
  if(k === 'hold'){ const mine = r => !mineOnly || !me || r.assignee === me.id || (!r.assignee && r.createdBy === me.id); const xs = db.records.filter(r => r.status === '보류' && mine(r)).sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '')); return `<div class="rec-grid wide">${xs.slice(0, 20).map(r => recordHTML(r, {showClient:true})).join('')}</div>${xs.length > 20 ? `<p class="hint">외 ${xs.length - 20}건 — 위 검색칸이나 표 보기</p>` : ''}`; }
  return '';
}
/* ---------- 11/16 수입·수출 빠른 필터 (11/16 c 수입 추가): expF = 'E:pre' 처럼 '구분:단계' ---------- */
let expF = '';
function exportBucket(r){ const s = typeof ioState === 'function' ? ioState(r) : null; if(!s) return ''; return s.k === 'pre' ? 'pre' : ['ship', 'shipchk', 'clr'].includes(s.k) ? 'ship' : ['after', 'closeable'].includes(s.k) ? 'after' : ''; }
function exportDue(r){ return !!recIO(r) && (r.deadlines || []).some(d => !d.done && daysLeft(d.due) <= 7); }
function ioMatch(r, f){ const [io, k] = String(f || '').split(':'); return recIO(r) === io && (k === 'dl' ? exportDue(r) : exportBucket(r) === k); }
function exportBarHTML(act){
  const row = (io, lab, mid) => {
    const xs = act.filter(r => recIO(r) === io); if(!xs.length) return '';
    const cnt = {pre:0, ship:0, after:0, dl:0}; xs.forEach(r => { const k = exportBucket(r); if(k) cnt[k]++; if(exportDue(r)) cnt.dl++; });   // 한 번만 계산
    const n = k => cnt[k];
    const b = (k, l) => `<button class="tab${expF === io + ':' + k ? ' on' : ''}${k === 'dl' && n(k) ? ' act' : ''}" data-exp-f="${io}:${k}">${l} <span class="cnt">${n(k)}</span></button>`;
    return `<div class="tabs exp-tabs"><span class="hint">${lab} ${xs.length}건:</span>${b('pre', '신고 전')}${b('ship', mid)}${b('after', '후속 처리')}${b('dl', '기한 임박·초과')}</div>`;
  };
  const h = row('I', '수입', '수리 후 통관 확인') + row('E', '수출', '수리 후 미선적');
  return h + (expF ? '<div class="tabs exp-tabs"><button class="mini" data-exp-f="">필터 끄기</button></div>' : '');
}
function exportTableHTML(rows){
  const nd = r => (r.deadlines || []).filter(d => !d.done).sort((a, b) => a.due.localeCompare(b.due))[0];
  rows = rows.slice().sort((a, b) => ((ioState(a) || {}).k === 'shipchk' ? 0 : 1) - ((ioState(b) || {}).k === 'shipchk' ? 0 : 1) || ((nd(a) || {}).due || '9').localeCompare((nd(b) || {}).due || '9'));
  if(activePage * 20 >= rows.length) activePage = Math.max(0, Math.ceil(rows.length / 20) - 1);
  const row = r => { const es = ioState(r) || {}, w = typeof waitOf === 'function' ? waitOf(r) : null, d = nd(r), bs = billState(r);
    return `<tr class="${es.k === 'shipchk' ? 'b-act' : ''}"><td><button class="linkish" data-go="client" data-id="${esc(r.clientId)}"><b>${esc(clientName(r.clientId))}</b></button><div class="hint"><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(`${r.caseNo ? r.caseNo + ' · ' : ''}${r.title || ''}`.slice(0, 50))}</button></div></td>
      <td>${esc(es.t || '')}${(es.blk || []).length ? `<div class="hint">${esc(es.blk.join(' · '))}</div>` : ''}${recScope(r) !== 'customs' ? `<div class="hint">${esc(SCOPE[recScope(r)])}</div>` : ''}</td>
      <td>${esc(nextAction(r).t || '')}</td><td>${w && w.who ? `${esc(WAIT_PARTY[w.who] || w.who)}${w.recheck ? ` <span class="hint">재확인 ${esc(mmdd(w.recheck))}</span>` : ''}` : '<span class="hint">-</span>'}</td>
      <td>${d ? `${ddayHTML(d.due)} <span class="hint">${esc(d.kind)}</span> ${dlSrcTag(d)}` : '<span class="hint">-</span>'}</td><td>${esc(bs.t)}${['billed', 'monthly'].includes(bs.k) ? `<div class="hint">${esc(PAY_ST[payState(r).st])}</div>` : ''}</td>
      <td>${isExp(r) ? `<button class="mini" data-ship-set="${esc(r.id)}">선적 일정</button>` : ''}</td></tr>`; };
  return `<div class="table-wrap"><table class="grid act-table exp-table"><thead><tr><th>업체·사건</th><th>현재 단계</th><th>다음 조치</th><th>기다리는 상대</th><th>가장 가까운 기한</th><th>청구</th><th></th></tr></thead><tbody>${rows.slice(activePage * 20, (activePage + 1) * 20).map(row).join('') || '<tr><td colspan="7" class="empty">해당하는 건이 없습니다.</td></tr>'}</tbody></table></div>${pagerHTML('act-page', activePage, rows.length)}`;
}
function viewActive(){
  const mine = r => !mineOnly || !me || r.assignee === me.id || (!r.assignee && r.createdBy === me.id);
  const stale = staleRecords().filter(x => mine(x.r));
  const act = db.records.filter(r => r.status !== '완료' && r.status !== '보류' && mine(r)).sort((a,b) => (a.startDate||'').localeCompare(b.startDate||''));
  /* 11/14 P1·P3: 목록 보기는 급한 순(조치 필요 → 가까운 기한 → 오래된 접수)으로 30건씩, 나머지는 '더 보기'·검색 — 수백 건을 한 번에 그리지 않음 */
  const urg = r => { const b = recBand(r).k, d = (r.deadlines || []).filter(x => !x.done).map(x => x.due).sort()[0] || '9999'; return [b === 'act' ? 0 : b === 'reply' ? 2 : 1, d, r.startDate || '']; };   // 12/09: 회신 완료는 뒤로
  const actQl = activeQ.trim().toLowerCase();
  const actHit = actQl ? act.filter(r => [r.title, clientName(r.clientId), r.bl, r.refNo, r.caseNo, ...(r.refs || []).map(x => x.no), r.type, r.summary].join(' ').toLowerCase().includes(actQl)) : act;
  const actSorted = actHit.map(r => [urg(r), r]).sort((x, y) => x[0][0] - y[0][0] || x[0][1].localeCompare(y[0][1]) || x[0][2].localeCompare(y[0][2])).map(x => x[1]);
  const ACT_PAGE = 20, aPages = Math.max(1, Math.ceil(actSorted.length / ACT_PAGE)); if(activePage >= aPages) activePage = aPages - 1;   // 11/15: 20건 쪽 넘김
  const actShow = actSorted.slice(activePage * ACT_PAGE, (activePage + 1) * ACT_PAGE);
  const hold = db.records.filter(r => r.status === '보류' && mine(r)).sort((a,b) => (a.startDate||'').localeCompare(b.startDate||''));
  const dls = openDeadlines();
  const head = `<header class="client-head"><div><h2>진행 중 업무</h2><p class="client-meta">진행중 ${act.length}건${(n => n ? ` (그중 회신 완료·추가 질의 대기 ${n}건)` : '')(act.filter(r => recBand(r).k === 'reply').length)}, 보류 ${hold.length}건, 남은 기한 ${dls.length}건</p></div>
    <div class="client-act"><div class="seg" role="group" aria-label="보기"><button class="${activeMode === 'list' ? 'on' : ''}" data-amode="list">목록</button><button class="${activeMode === 'table' ? 'on' : ''}" data-amode="table">표</button></div><button class="ghost" data-mine>${mineOnly ? '전체 보기' : '내 담당만'}</button><button class="primary" data-new-rec data-status="진행중">업무 시작</button></div></header>`;
  const H = head + exportBarHTML(act);                                     // 11/16 수입·수출 빠른 필터
  if(expF) return H + exportTableHTML(act.filter(r => ioMatch(r, expF)));
  if(activeMode === 'board') activeMode = 'list';                        // 11/20: 보드 보기 없앰(목록·표와 겹치고 전체를 한 번에 그림)
  if(activeMode === 'table') return H + `<p class="legend"><span class="lg act">조치 필요</span><span class="lg prog">진행</span><span class="lg ship">선적 대기</span><span class="lg settle">청구 대기</span><span class="lg ref">보류</span> <span class="hint">· 제목 줄을 누르면 정렬됩니다</span></p>`
    + ([...act, ...hold].length ? activeTableHTML([...act, ...hold]) : '<p class="empty">진행 중인 업무가 없습니다.</p>')
    + `<section style="margin-top:1.5rem"><div class="sec-head"><h3>전체 기한</h3></div>${dls.length ? dls.slice(0, 30).map(deadlineRow).join('') + (dls.length > 30 ? `<p class="hint">외 ${dls.length - 30}건 — 가까운 순 30건만</p>` : '') : '<p class="empty">남은 기한이 없습니다.</p>'}</section>`;
  return H + `
  ${stale.length ? `<details class="stale"><summary><b>${STALE_DAYS}영업일 넘게 변화 없음 ${stale.length}건</b> <span class="hint">대기 사유·재확인일을 정한 건은 빠집니다</span></summary><ul>${stale.slice(0, 15).map(x => `<li><button class="linkish" data-edit-rec="${esc(x.r.id)}">${x.r.caseNo ? esc(x.r.caseNo) + ' ' : ''}${esc(x.r.title)}</button> <span class="hint">${esc(clientName(x.r.clientId))} · ${x.n}영업일${x.r.assignee ? ' · 담당 ' + esc(assigneeName(x.r.assignee)) : ''}</span></li>`).join('')}</ul>${stale.length > 15 ? `<p class="hint">외 ${stale.length - 15}건 — 홈 ‘전체’ 탭(참고 등급)</p>` : ''}</details>` : ''}
  <div class="act-layout">
    <section>
      <div class="sec-head"><h3>진행중 <span class="cnt">${act.length}건${actQl ? ` · 찾음 ${actHit.length}` : ''} · 급한 순</span></h3><input type="search" id="actQ" class="item-q" placeholder="업체·제목·B/L·신고번호 검색" value="${esc(activeQ)}"></div>
      <div class="rec-grid wide">${actShow.length ? actShow.map(r => recordHTML(r, {showClient:true})).join('') : `<p class="empty">${actQl ? '찾는 업무가 없습니다.' : '진행중인 업무가 없습니다.'}</p>`}</div>
      ${aPages > 1 ? `<div class="pager"><button class="mini" data-act-page="${activePage - 1}"${activePage ? '' : ' disabled'}>‹ 이전</button><span>${activePage + 1} / ${aPages} 쪽 · ${actSorted.length}건</span><button class="mini" data-act-page="${activePage + 1}"${activePage < aPages - 1 ? '' : ' disabled'}>다음 ›</button></div>` : ''}
      ${hold.length ? `<details class="home-more" style="margin-top:2rem" data-lazy="hold"><summary>보류 ${hold.length}건</summary><div class="lazy-body"></div></details>` : ''}
      ${activeDoneHTML()}
    </section>
    <aside class="side-col"><section><div class="sec-head"><h3>가까운 기한 <span class="cnt">${dls.length}건 중 ${Math.min(dls.length, 15)}</span></h3>${dls.length > 15 ? '<button class="mini" data-amode="table">표 보기에서 전체</button>' : ''}</div>
      ${dls.length ? dls.slice(0, 15).map(deadlineRow).join('') : '<p class="empty">남은 기한이 없습니다.</p>'}
    </section></aside>
  </div>`;
}

let clientRecQ = {cid:'', q:''}, clientRecLimit = {};
function viewClient(){
  const c = db.clients.find(x => x.id === route.id);
  const recs = db.records.filter(r => r.clientId === c.id).sort(byDateDesc);
  const procs = db.procedures.filter(p => p.clientId === c.id);
  const items = db.items.filter(i => i.clientId === c.id).sort((a,b) => a.name.localeCompare(b.name,'ko'));
  const types = [...new Set([...procs, ...recs].map(x => x.type))].sort((a,b) => typeOrder(a) - typeOrder(b));
  if(typeFilter !== '전체' && !types.includes(typeFilter)) typeFilter = '전체';
  const f = x => typeFilter === '전체' || x.type === typeFilter;
  const fp = procs.filter(f).sort((a,b) => typeOrder(a.type) - typeOrder(b.type));
  const common = typeFilter === '전체' ? [] : db.procedures.filter(p => !p.clientId && p.type === typeFilter);
  const fr = recs.filter(f);
  const spCount = fr.filter(r => r.special).length, actCount = fr.filter(r => r.status !== '완료').length;
  const kw = primaryKw(c);
  const drive = 'https://drive.google.com/drive/search?q=' + encodeURIComponent(kw);
  const meta = [c.bizNo, c.ecm && '통관고유부호 ' + c.ecm, c.industry, c.contact].filter(Boolean).map(esc).join(' / ');
  const ex = c.ext || {}, nts = ex.nts;
  const extLine = [nts ? `<span class="kc-chip ${nts.cd === '01' ? 'ok' : 'bad'}" title="국세청 ${esc(nts.at)} 확인">${esc(nts.stt || nts.tax || '국세청 확인')}${nts.cd === '01' && nts.tax ? ' · ' + esc(nts.tax) : ''}</span>` : '', ex.ecmUse ? `<span class="kc-chip ${ex.ecmUse === 'Y' ? 'ok' : 'bad'}">통관고유부호 ${ex.ecmUse === 'Y' ? '사용' : '사용 안 함'}</span>` : '', ex.at ? `<span class="hint">${esc(ex.at.slice(0, 10))} 확인</span>` : ''].filter(Boolean).join(' ');
  const rel = relationOf(c);
  const meta2 = [meta, c.address && esc(c.address), c.openDate && '개업 ' + esc(c.openDate)].filter(Boolean).join(' / ');
  const ip = cpanelInfo(c, items);
  return `<header class="client-head">
      <div><h2>${esc(c.name)}</h2>${meta2 ? `<p class="client-meta">${meta2}</p>` : ''}${extLine ? `<div class="ext-row">${extLine} <button class="mini" data-client-ext="${esc(c.id)}">다시 확인</button></div>` : `<div class="ext-row"><button class="mini" data-client-ext="${esc(c.id)}">통관고유부호·국세청 상태 확인</button></div>`}
        <div class="rel" title="${esc(rel.basis)}">${rel.longTerm ? '<span class="badge-long">1년 이상 거래</span>' : '<span class="badge-other">1년 미만·확인 필요</span>'}<span>${esc(relationText(rel))}</span>${cautionBadge(c)}</div>${(() => { const x = clientCaution(c); return x.level === '보통' ? '' : `<p class="caution-why">주의 등급 ${esc(x.level)}: ${esc(x.reasons.join(' · '))}</p>`; })()}</div>
      <div class="client-act">
        <a class="btn" href="${esc(drive)}" target="_blank" rel="noopener noreferrer">Drive에서 찾기</a>
        ${cpanelBtn(c, ip.find(x => x.k === 'items'), true)}
        ${safeUrl(c.bizDoc) ? `<a class="btn ghost" href="${esc(c.bizDoc)}" target="_blank" rel="noopener noreferrer">사업자등록증</a>` : ''}
        <details class="client-more"><summary class="ghost">업체 작업 ▾</summary><div class="client-more-in">
          <button class="ghost" data-biz-pick="${esc(c.id)}" title="사업자등록증 폴더에서 이 업체 이름이 든 파일을 찾아 고른 파일 하나만 읽고 빈 칸·바뀐 칸을 채웁니다">${c.bizDoc ? '등록증 다시 읽기' : '사업자등록증에서 채우기'}</button>
          <button class="ghost" data-client-report="${esc(c.id)}" title="기간을 골라 이 업체의 업무 처리 내역서를 PDF로 만들거나 메일 본문 표로 복사">업무 내역서</button>
          <button class="ghost" data-letter data-client="${esc(c.id)}">사유서 작성</button>
          <button class="ghost" data-edit-client="${esc(c.id)}">업체 정보 수정</button>
        </div></details>
      </div>
    </header>
    ${typeof clientMergedHTML === 'function' ? clientMergedHTML(c) : ''}
    ${typeof clientRouteHTML === 'function' ? clientRouteHTML(c) : ''}
    ${c.notes ? `<p class="client-notes">${esc(c.notes)}</p>` : ''}
    ${String((c.terms || {}).caution || '').trim() ? `<p class="caution-why terms-caution"><b>주의</b> ${esc(String(c.terms.caution).trim().split('\n')[0].slice(0, 160))}${String(c.terms.caution).trim().includes('\n') || String(c.terms.caution).length > 160 ? ' …' : ''} <button class="linkish" data-cpanel="${esc(c.id)}|terms">자세히</button></p>` : ''}
    ${typeof clientInsightHTML === 'function' ? clientInsightHTML(c) : ''}
    <div class="cpanel-bar" role="group" aria-label="업체 자료 펼치기">${ip.filter(x => x.k !== 'items').map(x => cpanelBtn(c, x)).join('')}</div>
    ${cpanelsHTML(c, items, ip, 'top')}
    <div class="chips" role="group" aria-label="업무 유형">${['전체', ...types].map(t => `<button class="chip${t === typeFilter ? ' on' : ''}" data-chip="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <div class="client-grid hist-first">
      <section>
        <div class="sec-head"><h3>업무 히스토리 <span class="cnt">${fr.length}건${actCount ? `, 진행 ${actCount}건` : ''}${spCount ? `, 특이 ${spCount}건` : ''}</span></h3><button class="mini" data-new-rec data-client="${esc(c.id)}">기록 추가</button></div>
        ${(() => {                                                          // 11/22 d: 히스토리를 왼쪽(먼저)으로. 11/22 c: 진행 중은 항상 전부(누락 방지), 완료는 최근 5건 + 더 보기 + 검색, 완료 요약 한 줄
          if(!fr.length) return '<p class="empty">이 조건의 기록이 없습니다.</p>';
          const q = (clientRecQ.cid === c.id ? clientRecQ.q : '').trim().toLowerCase(), lim = clientRecLimit[c.id] || REC_DONE_TOP;
          const hit = q ? fr.filter(r => [r.title, r.bl, r.refNo, r.caseNo, ...(r.refs || []).map(x => x.no), r.summary, r.specialNote, (r.tags || []).join(' ')].join(' ').toLowerCase().includes(q)) : fr;
          const act = hit.filter(r => r.status !== '완료'), done = hit.filter(r => r.status === '완료');
          const allDone = fr.filter(r => r.status === '완료'), lastDone = allDone.map(recDate).filter(Boolean).sort().slice(-1)[0], since = addPeriod(today(), -12, 'm');
          const sum = allDone.length ? `<p class="rec-sum-line">완료 ${allDone.length}건 · 최근 12개월 ${allDone.filter(r => recDate(r) >= since).length}건${lastDone ? ` · 마지막 완료 ${esc(lastDone)}` : ''}${allDone.filter(r => r.special).length ? ` · <b class="sp-n">특이 ${allDone.filter(r => r.special).length}건</b>` : ''}</p>` : '';
          return `${sum}${fr.length > REC_DONE_TOP ? `<div class="rec-q"><input type="search" id="cRecQ" data-cid="${esc(c.id)}" class="item-q" placeholder="이 업체 기록 검색 (제목·B/L·신고번호·태그)" value="${esc(clientRecQ.cid === c.id ? clientRecQ.q : '')}">${q ? ` <span class="hint">${hit.length}건 찾음</span>` : ''}</div>` : ''}
            ${act.length ? `<h4 class="sub">진행 중 ${act.length}건</h4>${act.map(r => recordHTML(r)).join('')}` : ''}
            ${done.length ? `${act.length ? `<h4 class="sub">완료</h4>` : ''}${done.slice(0, lim).map(r => recordHTML(r)).join('')}` : ''}
            ${!act.length && !done.length ? '<p class="empty">찾는 기록이 없습니다.</p>' : ''}
            ${done.length > lim ? `<p class="more-row"><button class="ghost" data-crec-more="${esc(c.id)}">${Math.min(20, done.length - lim)}건 더 보기</button> <span class="hint">남은 완료 ${done.length - lim}건</span></p>` : ''}`;
        })()}
      </section>
      <section>
        <div class="sec-head"><h3>처리 절차</h3><span class="btn-row"><button class="mini" data-new-ov data-client="${esc(c.id)}" title="공통 절차 위에 이 업체만 다른 점을 덧붙임">업체 특이사항 추가</button><button class="mini" data-new-proc data-client="${esc(c.id)}">절차 추가</button></span></div>
        ${fp.length || common.length
          ? fp.map(p => procHTML(p)).join('') + common.map(p => procHTML(p, {common:true})).join('')
          : '<p class="empty">이 업체만의 처리 순서를 정리해 두면 다음 건을 진행할 때 체크리스트로 바로 불러올 수 있습니다.</p>'}
        ${typeFilter === '전체' && db.procedures.some(p => !p.clientId) ? '<p class="hint">업무 유형을 고르면 해당 공통 절차도 함께 보입니다.</p>' : ''}
      </section>
    </div>
    ${cpanelsHTML(c, items, ip, 'items')}`;   // 12/09 d: 품목·요건 패널은 업무 히스토리·처리 절차 아래
}

/* ---------- 11/22 c 업체 화면 패널: 품목·요건·담당자·관세 납부·정정·KC·질의·자료 갱신은 버튼을 눌러 같은 화면 위쪽에 펼침 ----------
   버튼에 건수와 주의 표시(⚠)만 — 통관을 막는 요건(검역·세관장확인·화학물질·전기·약사)은 접혀 있어도 보이게.
   N: 이 직원이 마지막으로 품목 패널을 펼친 뒤 새로 생기거나 바뀐 품목(본인이 바꾼 것은 제외). 펼치면 저절로 지워짐. */
const REC_DONE_TOP = 5;
const REQ_CATS = [['검역·식품', /검역|식물방역|가축전염병|수입식품|식품위생|축산물|사료|수산물|동물|식물|농산물/], ['화학물질', /화평법|화관법|화학물질|유해화학|살생물|CAS|성분\s*등록/i], ['전기·KC', /전기용품|전기\s*안전|전파법|(?<![A-Z])KC(?![A-Z])|어린이제품|생활용품/i], ['약사·화장품', /약사법|의약|의료기기|화장품|위생용품|마약/]];
let cpanelOpen = (() => { try{ return JSON.parse(localStorage.getItem('bsgc-cpanel') || '{}') || {}; }catch(e){ return {}; } })();
function cpanelIs(cid, k){ return (cpanelOpen[cid] || []).includes(k); }
function cpanelToggle(cid, k){
  const s = new Set(cpanelOpen[cid] || []); s.has(k) ? s.delete(k) : s.add(k);
  if(s.size) cpanelOpen[cid] = [...s]; else delete cpanelOpen[cid];
  try{ localStorage.setItem('bsgc-cpanel', JSON.stringify(cpanelOpen)); }catch(e){}
  return s.has(k);
}
function itemReqInfo(it){
  const txt = lines(it.reqs).filter(l => typeof NO_REQ === 'undefined' || !NO_REQ.test(l)).join(' ');
  let rel = [], cond = []; try{ const e = it.ext && it.ext.ccct; if(e && !e.err && (e.list || []).length && typeof ccctSplit === 'function'){ const sp = ccctSplit(e.list, it); rel = sp.rel; cond = sp.cond.filter(x => (x.cond || {}).likely !== 'na'); } }catch(e){}
  const laws = [...new Set(rel.map(x => x.law).filter(Boolean))], claws = [...new Set(cond.map(x => x.law).filter(Boolean))];   // 조건부(용도상 해당 없음 확인 전)도 분류에는 넣음
  const hay = [txt, laws.join(' '), claws.join(' '), txt || rel.length || cond.length ? it.agency || '' : ''].join(' ');
  const cats = REQ_CATS.filter(([, re]) => re.test(hay)).map(([k]) => k);
  if(rel.length) cats.push('세관장확인');
  if(!cats.length && (txt || cond.length)) cats.push(txt ? '기타 요건' : '조건부 요건');
  return {cats, laws, alerts:openAlerts().filter(a => a.ttype === 'item' && a.tid === it.id).length};
}
function seenBase(){ if(!db.settings.itemNewFrom) db.settings.itemNewFrom = nowIso(); return db.settings.itemNewFrom; }
function seenAt(cid){ const s = ((db.seen || {})[me ? me.id : ''] || {})[cid], b = seenBase(); return s && s > b ? s : b; }
function markSeen(cid){ if(!me) return; db.seen = db.seen || {}; const u = db.seen[me.id] = db.seen[me.id] || {}; u[cid] = nowIso(); }
function itemNewWhy(it, since){
  const mine = x => !!(me && x && x === me.id);
  const c = it.chg;
  if(c && c.at > since && !mine(c.by)) return (c.what || []).join('·') || '변경';
  if(it.createdAt && it.createdAt > since && !mine(it.createdBy)) return '새 품목';
  return '';
}
/* 품목 변경 표시: 실제로 바뀐 때만(공공데이터 재조회 시각·updatedAt과 따로). 30일 안의 이전 변경 이유는 이어 붙임 */
function itemChg(it, what){
  const p = it.chg && it.chg.at > addPeriod(today(), -30, 'd') ? it.chg.what || [] : [];
  it.chg = {at:nowIso(), by:me ? me.id : 'auto', what:[...new Set([...p, what])].slice(-4)};
}
function cpanelInfo(c, items){
  const out = [], since = seenAt(c.id);
  const ri = items.map(it => ({it, r:itemReqInfo(it), nw:itemNewWhy(it, since)}));
  const cat = {}; ri.forEach(x => x.r.cats.forEach(k => { cat[k] = (cat[k] || 0) + 1; }));
  const al = ri.reduce((a, x) => a + (x.r.alerts ? 1 : 0), 0), nN = ri.filter(x => x.nw).length;
  const subs = Object.entries(cat).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`);
  out.push({k:'items', t:'품목요건 보기', n:items.length, sub:[...subs.slice(0, 3), subs.length > 3 ? `외 ${subs.length - 3}` : '', al ? `확인 필요 ${al}` : ''].filter(Boolean), warn:!!(subs.length || al), nN, ri,
    title:subs.length ? `요건 있는 품목 — ${subs.join(', ')}` : '등록된 요건 없음'});
  const cc = typeof confirmedContacts === 'function' ? confirmedContacts(c).length : 0;
  out.push({k:'contacts', t:'담당자', n:cc});
  const tm = c.terms || {}, tmN = TERM_FIELDS.filter(([k]) => String(tm[k] || '').trim()).length;   // 12/09 거래 조건·주의사항
  out.push({k:'terms', t:'거래 조건·주의', n:tmN || '', sub:tm.caution ? ['주의 있음'] : [], warn:!!String(tm.caution || '').trim()});
  const poa = c.poa || [], poaBad = poa.filter(x => x.to && x.to < addPeriod(today(), 30, 'd')).length;   // 위임장: 30일 안에 끝나거나 지난 것
  out.push({k:'poa', t:'위임장', n:poa.length || '', sub:poaBad ? [`만료·임박 ${poaBad}`] : [], warn:poaBad > 0});
  out.push({k:'rates', t:'수수료 요율', n:(c.rates || []).length || ''});
  const payH = typeof clientPayHTML === 'function' ? clientPayHTML(c) : '';
  if(payH){ const od = db.records.filter(r => r.clientId === c.id && isImp(r)).flatMap(r => (r.deadlines || []).filter(d => !d.done && d.kind === '관세 납부기한'));
    out.push({k:'pay', t:'관세 납부', n:od.length || '', sub:od.length ? [`미처리 ${od.length}`] : [], warn:od.some(d => d.due < today()), html:payH}); }
  const cs = typeof clientCauses === 'function' ? clientCauses(c.id) : {list:[]};
  if(cs.list.length) out.push({k:'amend', t:'정정·보완 주의', n:cs.records, warn:true});
  const kc = (db.kc || []).filter(k => k.c === c.id);
  if(kc.length){ const bad = kc.filter(k => k.rm || (k.chk && k.chk.st !== 'ok')).length; out.push({k:'kc', t:'KC 인증', n:kc.length, sub:bad ? [`확인 필요 ${bad}`] : [], warn:bad > 0}); }
  const rids = new Set(db.records.filter(r => r.clientId === c.id).map(r => r.id));
  const qn = (db.inquiries || []).filter(q => q.clientId === c.id || (q.recId && rids.has(q.recId))).length;
  if(qn) out.push({k:'inq', t:'세관 질의', n:qn});
  if((c.updates || []).length) out.push({k:'upd', t:'자료 갱신 이력', n:c.updates.length});
  return out;
}
function cpanelBtn(c, x, big){
  if(!x) return '';
  const on = cpanelIs(c.id, x.k);
  return `<button class="cp-btn${big ? ' btn' : ''}${on ? ' on' : ''}${x.warn ? ' warn' : ''}" data-cpanel="${esc(c.id)}|${x.k}" aria-expanded="${on}"${x.title ? ` title="${esc(x.title)}"` : ''}>${esc(x.t)}${x.n !== '' && x.n !== undefined ? ` <span class="cp-n">${esc(String(x.n))}</span>` : ''}${(x.sub || []).length ? ` <span class="cp-sub">${x.warn ? '⚠ ' : ''}${esc(x.sub.join(' · '))}</span>` : ''}${x.nN ? ` <span class="cp-new" title="새로 생기거나 바뀐 품목">N ${x.nN}</span>` : ''} <span class="cp-arr" aria-hidden="true">${on ? '▴' : '▾'}</span></button>`;
}
function cpanelsHTML(c, items, ip, where){
  const open = ip.filter(x => cpanelIs(c.id, x.k) && (where === 'items' ? x.k === 'items' : x.k !== 'items'));
  if(!open.length) return '';
  const body = x => x.k === 'items' ? clientItemsSection(c, items, x) : x.k === 'terms' ? clientTermsSection(c) : x.k === 'poa' ? clientPoaSection(c) : x.k === 'rates' ? clientRatesSection(c) : x.k === 'contacts' ? clientContactsSection(c) : x.k === 'pay' ? x.html : x.k === 'amend' ? amendSection(c)
    : x.k === 'kc' ? kcSection(c) : x.k === 'inq' ? (typeof clientInqSection === 'function' ? clientInqSection(c) : '') : x.k === 'upd' ? (typeof clientUpdatesSection === 'function' ? clientUpdatesSection(c).replace('<details class="old-mails client-updates">', '<details class="old-mails client-updates" open>') : '') : '';
  const h = `<div class="cpanels">${open.map(x => `<div class="cpanel" data-cp="${x.k}"><button class="cp-close mini" data-cpanel="${esc(c.id)}|${x.k}" title="접기">접기 ✕</button>${body(x)}</div>`).join('')}</div>`;
  const it = open.find(x => x.k === 'items');
  if(it && it.nN){ markSeen(c.id); clearTimeout(cpSeenT); cpSeenT = setTimeout(() => { schedulePersist(); scheduleSync(); }, 1500); }   // 이번 화면은 N을 보여 주고, 다음부터 지움
  return h;
}
let cpSeenT = 0;

/* ---------- 업체 품목·요건 (11/13 g): 대표 품목 7개만 먼저 보이고, 나머지는 펼치기·검색 — 품목이 많은 업체의 긴 스크롤 방지 ----------
   대표 순서: 이 품목으로 처리한 기록 수(최근 24개월 가중) → 위험도(정정·검사·요건) → 최근 처리일 → 이름. 검색은 품목·HS·세율·요건·기관·메모 글자. */
const ITEM_TOP = 5;   // 12/09 d: 대표 품목 5개, 나머지는 펼치기
let itemMoreOpen = new Set(), clientItemQ = {cid:'', q:''};
function clientItemsSection(c, items, info){
  const nw = new Map(((info || {}).ri || []).filter(x => x.nw).map(x => [x.it.id, x.nw]));
  const since = addPeriod(today(), -24, 'm'), use = new Map();
  db.records.forEach(r => { if(!r.itemId) return; const u = use.get(r.itemId) || {n:0, last:''}; u.n += recDate(r) >= since ? 2 : 1; if(recDate(r) > u.last) u.last = recDate(r); use.set(r.itemId, u); });
  const risk = i => typeof itemRisk === 'function' ? itemRisk(i).score : 0;
  const ranked = items.map(i => ({i, u:use.get(i.id) || {n:0, last:''}, k:risk(i)})).sort((a, b) => (nw.has(b.i.id) ? 1 : 0) - (nw.has(a.i.id) ? 1 : 0) || b.u.n - a.u.n || b.k - a.k || (b.u.last > a.u.last ? 1 : b.u.last < a.u.last ? -1 : 0) || a.i.name.localeCompare(b.i.name, 'ko'));
  const topN = ITEM_TOP, split = items.length > topN, top = split ? ranked.slice(0, topN) : ranked, rest = split ? ranked.slice(topN).sort((a, b) => a.i.name.localeCompare(b.i.name, 'ko')) : [];
  const q = clientItemQ.cid === c.id ? clientItemQ.q.trim().toLowerCase() : '';
  const hay = i => [i.name, i.hs, i.tariff, i.reqs, i.agency, i.notes].join(' ').toLowerCase();
  const row = ({i, u}) => `<tr data-q="${esc(hay(i))}"${q && !hay(i).includes(q) ? ' hidden' : ''}${nw.has(i.id) ? ' class="is-new"' : ''}><td>${nw.has(i.id) ? `<span class="cp-new" title="${esc(nw.get(i.id))}">N</span> ` : ''}<strong>${esc(i.name)}</strong>${nw.has(i.id) && nw.get(i.id) !== '새 품목' ? ` <span class="hint">(${esc(nw.get(i.id))})</span>` : ''}${typeof itemRiskHTML === 'function' ? itemRiskHTML(i) : ''}${u.n ? `<span class="hint"> · 처리 ${esc(String(db.records.filter(r => r.itemId === i.id).length))}건</span>` : ''}${i.notes ? `<div class="hint">${esc(i.notes)}</div>` : ''}${extItemHTML(i)}</td><td class="hs">${esc(i.hs)}</td><td>${esc(i.tariff)}</td><td class="pre">${esc(i.reqs)}</td><td>${esc(i.agency)}</td><td><button class="mini" data-edit-item="${esc(i.id)}">수정</button></td></tr>`;
  const head = '<thead><tr><th>품목</th><th>HS 코드</th><th>세율·FTA</th><th>수입요건</th><th>요건 기관</th><th></th></tr></thead>';
  const hits = q ? ranked.filter(x => hay(x.i).includes(q)).length : 0;
  const cats = {}, laws = new Set(); ((info || {}).ri || []).forEach(x => { x.r.cats.forEach(k => { cats[k] = (cats[k] || 0) + 1; }); x.r.laws.forEach(l => laws.add(l)); });
  const reqLine = Object.keys(cats).length ? `<p class="hint req-line">요건 있는 품목: ${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${esc(k)} ${n}</b>`).join(' · ')}${laws.size ? ` <span>(세관장확인 법령: ${esc([...laws].slice(0, 6).join(', '))}${laws.size > 6 ? ' 외' : ''})</span>` : ''}</p>` : '';
  return `<section class="items">
      <div class="sec-head"><h3>품목·요건 <span class="cnt">${items.length}개${split ? ` · 대표 ${topN}개 먼저` : ''}${nw.size ? ` · 새로 바뀜 ${nw.size}${nw.size > topN ? '(나머지는 펼쳐서)' : ''}` : ''}</span></h3><span class="btn-row">${split ? `<input type="search" id="cItemQ" data-cid="${esc(c.id)}" class="item-q" placeholder="품목·HS·요건 검색" value="${esc(clientItemQ.cid === c.id ? clientItemQ.q : '')}"><span class="hint" data-item-n>${q ? `${hits}개 찾음` : ''}</span>` : ''}<button class="mini" data-new-item data-client="${esc(c.id)}">품목 추가</button></span></div>
      ${reqLine}
      ${items.length ? `<div class="table-wrap"><table class="grid">${head}<tbody>${top.map(row).join('')}</tbody></table></div>
        ${rest.length ? `<details class="items-more" data-items-more="${esc(c.id)}"${itemMoreOpen.has(c.id) || q ? ' open' : ''}><summary>나머지 품목 ${rest.length}개 펼치기 (가나다순)</summary><div class="table-wrap"><table class="grid">${head}<tbody>${rest.map(row).join('')}</tbody></table></div></details>` : ''}`
      : '<p class="empty">자주 들어오는 품목의 HS 코드와 수입요건을 정리해 두면 기록을 쓸 때 함께 보입니다.</p>'}
    </section>`;
}

/* ---------- 업체 주의 등급 (최근 12개월) ----------
   주의: 불합격·요건 미비·원산지 불인정이 있거나, 정정·보완 비율 30% 이상(3건 이상 중) 등 점수 2 이상.
   관심: 정정·보완 2건 이상(15%↑)·특이 30%↑·공공데이터 확인 알림·KC 확인 필요 중 하나. 업체 정보에서 직접 지정하면 그 값을 씀. */
let cautCache = {stamp:'', byClient:new Map(), res:new Map()};
function clientCaution(c){
  const stamp = (db.meta.updatedAt || '') + '|' + db.records.length + '|' + ((db.alerts || []).filter(a => a.status === 'open').length);
  if(cautCache.stamp !== stamp){                                       // 화면을 그릴 때마다 업체 수 × 기록 수를 다시 세지 않도록 한 번에 묶어 둠
    const since = addPeriod(today(), -12, 'm'), by = new Map();
    db.records.forEach(r => { if(recDate(r) >= since){ if(!by.has(r.clientId)) by.set(r.clientId, []); by.get(r.clientId).push(r); } });
    cautCache = {stamp, byClient:by, res:new Map()};
  }
  if(cautCache.res.has(c.id) && !c.cautionLevel) return cautCache.res.get(c.id);
  const out = clientCautionCalc(c, cautCache.byClient.get(c.id) || []);
  cautCache.res.set(c.id, out);
  return out;
}
function clientCautionCalc(c, recs){
  const reasons = [];
  const withCause = recs.filter(r => causesOf(r).length), hard = recs.filter(r => causesOf(r).some(k => CAUSE_HARD.includes(k))), sp = recs.filter(r => r.special);
  const rate = recs.length ? withCause.length / recs.length : 0;
  let score = 0;
  if(hard.length){ score += 2; reasons.push(`불합격·요건 미비·원산지 불인정 ${hard.length}건`); }
  if(recs.length >= 3 && rate >= 0.3){ score += 2; reasons.push(`정정·보완 ${Math.round(rate * 100)}% (${withCause.length}/${recs.length}건)`); }
  else if(withCause.length >= 2 && rate >= 0.15){ score += 1; reasons.push(`정정·보완 ${withCause.length}건`); }
  if(recs.length >= 3 && sp.length / recs.length >= 0.3){ score += 1; reasons.push(`특이 처리 ${sp.length}/${recs.length}건`); }
  const itemIds = new Set(db.items.filter(i => i.clientId === c.id).map(i => i.id));
  const al = typeof openAlerts === 'function' ? openAlerts().filter(a => a.ttype === 'item' && itemIds.has(a.tid)) : [];
  if(al.length){ score += 1; reasons.push(`확인 알림 ${al.length}건`); }
  const kcBad = (db.kc || []).filter(k => k.c === c.id && k.chk && (k.chk.st === 'none' || k.chk.st === 'model')).length;
  if(kcBad){ score += 1; reasons.push(`KC 확인 필요 ${kcBad}건`); }
  let level = score >= 2 ? '주의' : score === 1 ? '관심' : '보통';
  if(c.cautionLevel){ level = c.cautionLevel; reasons.unshift('직접 지정' + (c.cautionNote ? ': ' + c.cautionNote : '')); }
  return {level, reasons};
}
function cautionBadge(c){
  const x = clientCaution(c);
  return x.level === '보통' ? '' : `<span class="caution ${x.level === '주의' ? 'hi' : 'mid'}" title="${esc(x.reasons.join('\n'))}">${x.level}</span>`;
}
function amendSection(c){
  const cc = clientCauses(c.id);
  if(!cc.list.length) return '';
  return `<section class="amend">
    <div class="sec-head"><h3>정정·보완 주의 <span class="cnt">정정·보완·불합격 기록 ${cc.records}건 기준</span></h3></div>
    <div class="chips">${cc.list.map(([k,n]) => `<span class="chip">${esc(k)}<b>${n}</b></span>`).join('')}</div>
    <h4 class="sub">신고 전 점검표</h4>
    <ol class="pre-check">${cc.list.map(([k]) => `<li>${esc(CAUSE_HINTS[k])}</li>`).join('')}</ol>
    <p class="hint">새 건을 시작할 때 기록 창의 ‘정정 점검표 추가’로 체크리스트에 넣을 수 있습니다.</p>
  </section>`;
}

/* 11/18 미처리 관세 납부기한 점검(업체 화면): 건마다 필증 세액 판정 상태 + [필증 다시 읽기] [납부할 세액 없음] */
function dutyOpenHTML(c){
  const rows = db.records.filter(r => r.clientId === c.id && isImp(r) && (r.deadlines || []).some(d => !d.done && d.kind === '관세 납부기한'));
  if(!rows.length) return '';
  const st = r => { const t = r.tax, v = vatDeferOf(r), pdf = (r.files || []).some(f => /\.pdf$/i.test(f.name || '') && f.id);
    if(t && (t.vatDefer || t.clct === '14')) return t.duty === 0 ? '필증: 납부유예·관세 0' : t.duty ? `필증: 납부유예·관세 ${t.duty.toLocaleString()}원` : '필증: 납부유예, 관세 미판독';
    if(t) return `필증: 납부유예 아님(징수형태 ${esc(t.clct || '-')}${t.total != null ? ` · 총세액 ${t.total.toLocaleString()}원` : ''})`;
    if(r.certAgain) return '필증 읽는 중';
    return pdf ? '필증 세액 아직 안 읽음' : '연결된 필증 PDF 없음' + (v ? ' (업체 기준 납부유예)' : ''); };
  return `<details class="more fold"${rows.length <= 8 ? ' open' : ''}><summary>미처리 관세 납부기한 ${rows.length}건</summary><div class="table-wrap"><table class="grid"><thead><tr><th>건</th><th>기한</th><th>세액 판정</th><th>정산서</th><th></th></tr></thead><tbody>${rows.map(r => { const d = r.deadlines.find(x => !x.done && x.kind === '관세 납부기한');
    return `<tr><td><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.bl || r.refNo || r.title)}</button><div class="hint">${esc(r.refNo || '')}</div></td><td>${ddayHTML(d.due)} <span class="hint">${esc(d.due)}</span></td><td>${esc(st(r))}</td><td>${typeof settleDutyCell === 'function' ? settleDutyCell(r) : ''}</td>
      <td class="cc-acts">${(r.files || []).some(f => /\.pdf$/i.test(f.name || '') && f.id) ? `<button class="mini" data-cert-again="${esc(r.id)}">필증 다시 읽기</button>` : ''}<button class="mini" data-duty-none="${esc(r.id)}" title="부가세 납부유예·관세 0 등 수입 때 낼 세액이 없는 건 — 기한을 처리하고 이 건을 납부유예·관세 0으로 기록">납부할 세액 없음</button></td></tr>`; }).join('')}</tbody></table></div></details>`;
}
document.addEventListener('click', e => {
  if(!db || e.target.closest('dialog')) return;
  const a = e.target.closest('[data-cert-again]'), b = e.target.closest('[data-duty-none]');
  if(a){ const r = db.records.find(x => x.id === a.dataset.certAgain); if(!r) return;
    (r.files || []).filter(f => /\.pdf$/i.test(f.name || '')).forEach(f => { if(r.certRead) delete r.certRead[f.id]; if(r.certErr) delete r.certErr[f.id]; }); r.certAgain = true; commit();
    toast('이 건의 필증을 다시 읽습니다(큰 PDF는 몇 분 걸림). 결과는 처리 기록에 남습니다.'); if(typeof certRead === 'function') certRead(true); return; }
  if(b){ const r = db.records.find(x => x.id === b.dataset.dutyNone); if(!r) return;
    if(!confirm(`${r.bl || r.refNo || r.title}\n수입 때 낼 세액이 없는 건(부가세 납부유예·관세 0 등)으로 보고 관세 납부기한을 처리할까요?`)) return;
    r.tax = {...(r.tax || {}), vatDefer:true, duty:0, src:'직접 확인', at:today()};
    (r.deadlines || []).filter(d => !d.done && d.kind === '관세 납부기한').forEach(d => Object.assign(d, {done:true, doneAt:today(), note:'납부할 세액 없음(직접 확인)'}));
    addHist(r, '관세 납부기한 처리: 납부할 세액 없음(부가세 납부유예·관세 0 — 직접 확인)'); r.updatedAt = nowIso(); commit(); toast('처리했습니다.'); }
});
/* 11/16 e 관세 납부 방식(업체 화면) */
function clientPayHTML(c){
  const m = payModeOf(c.id), a = c.payAuto || {}, ns = (a.notices || []).slice().reverse();
  const imp = db.records.filter(r => r.clientId === c.id && isImp(r)), vd = c.vatDefer === 'on' || (c.vatDefer !== 'off' && !!c.vatDeferAuto) || imp.some(r => r.tax && (r.tax.vatDefer || r.tax.clct === '14'));
  if(m !== 'monthly' && !vd && !imp.some(r => r.payKind === 'single') && !imp.some(r => (r.deadlines || []).some(d => !d.done && d.kind === '관세 납부기한'))) return '';
  const recent = ns.slice(0, 6).map(x => `${esc(x.month)} (${esc(x.date.slice(5))} 송부)`).join(' · ');
  const single = imp.filter(r => r.payKind === 'single').length;
  return `<section class="pay-sec"><p><b>관세 납부: ${esc(PAY_MODE[m])}</b> <span class="hint">${c.payMode ? '업체 창에서 지정' : a.mode === 'monthly' ? `자동 판단 — 월별납부고지서 메일 ${esc(a.last || '')}` : ''}</span></p>
    ${m === 'monthly' ? `<p class="hint">수입 건의 관세 납부기한 = 수리일부터 15일이 되는 날이 속한 달의 말일(관세법 제9조 제3항). 고지서는 업체에 메일로 보냅니다.${recent ? ` 최근 고지서: ${recent}` : ''}</p>` : ''}
    ${single ? `<p class="hint">개별 납부(개별납부고지서·사후납부 안내) ${single}건은 수리일부터 15일.</p>` : ''}
    ${dutyOpenHTML(c)}
    ${vd ? `<p><b>부가세 납부유예</b> <span class="hint">${c.vatDefer === 'on' ? '업체 창에서 지정' : c.vatDeferAuto ? `자동 — 필증 ${esc(c.vatDeferAuto.declNo || '')}` : '필증에 납부유예 표시'}</span></p><p class="hint">수입 때 부가세를 내지 않고 부가세 신고 때 정산합니다. 관세가 0(FTA 등)인 건은 관세 납부기한을 잡지 않고, 관세가 있으면 그 금액만 납부기한을 둡니다.</p>` : ''}</section>`;
}
function clientContactsSection(c){
  const cc = confirmedContacts(c), cand = (c.contacts || []).filter(p => !contactOk(p)), rw = c.recentWork || [];
  const learned = (c.learned || []).filter(x => kwList(c).includes(String(x.key).toLowerCase()));
  /* 11/16 A4·A5: 메일에서 찾은 담당자 후보(소속 미확인)와 자동으로 배운 검색어는 따로 — 확정하거나 뺄 수 있음 */
  const extra = (cand.length ? `<details class="more fold"><summary>담당자 후보 ${cand.length}명 — 소속 확인 전(업체 알아보기에 쓰지 않음)</summary><ul class="plain">${cand.map(p => `<li>${esc(p.name || '')} <a href="mailto:${esc(p.email)}">${esc(p.email)}</a> <span class="hint">${p.count ? p.count + '통' : ''}</span> <button class="mini strong" data-cc-ok="${esc(c.id)}|${esc(p.email)}">이 업체 담당자</button><button class="mini" data-cc-del="${esc(c.id)}|${esc(p.email)}">빼기</button></li>`).join('')}</ul></details>` : '')
    + ((c.bizHist || []).length ? `<details class="more fold"><summary>업체 정보 변경 이력 ${c.bizHist.length}건</summary><ul class="plain">${c.bizHist.slice(-8).reverse().map(h => `<li><span class="rec-date">${esc(String(h.at).slice(0, 10))}</span> ${esc(h.how || '사업자등록증')}${h.file ? ` <span class="hint">${esc(h.file)}</span>` : ''} ${(h.changes || []).map(x => `${esc(x.k)}: <s>${esc(x.old || '(빈 칸)')}</s> → ${esc(x.nw)}`).join(' · ')}</li>`).join('')}</ul></details>` : '')
    + (learned.length ? `<p class="hint">메일 연결로 배운 검색어: ${learned.map(x => `<span class="tag">${esc(x.key)} <button class="linkish" data-kw-del="${esc(c.id)}|${esc(x.key)}" title="이 검색어 빼기">×</button></span>`).join(' ')}</p>` : '');
  if(!cc.length && !rw.length) return `<p class="route-line">업체 담당자 없음 <button class="mini" data-cc-edit="${esc(c.id)}|">담당자 추가</button> <button class="mini" data-scan="${esc(c.id)}">메일에서 담당자 스캔</button></p>${extra}`;   // 빈 칸은 한 줄로 (11/14 P3)
  return `<section class="items">
    <div class="sec-head"><h3>업체 담당자 <span class="cnt">${cc.length}명</span></h3><span class="btn-row"><button class="mini" data-cc-edit="${esc(c.id)}|">담당자 추가</button><button class="mini" data-scan="${esc(c.id)}">메일에서 담당자 스캔</button></span></div>
    ${cc.length ? (() => {                                            // 대표 담당자 3명(메일 많은 순)만 먼저, 나머지는 펼치기 (11/9)
      const head = '<thead><tr><th>이름</th><th>직책·부서</th><th>전화</th><th>메일</th><th class="num">메일 수</th><th>최근</th><th></th></tr></thead>';   // 12/09 전화·직책
      const ck = p => p.email || p.id || '';
      const row = p => `<tr><td>${esc(p.name || '')}${p.note ? `<div class="hint">${esc(p.note)}</div>` : ''}</td><td>${esc(p.title || '')}</td><td class="pre">${[p.phone, p.mobile].filter(Boolean).map(x => `<a href="tel:${esc(String(x).replace(/[^\d+]/g, ''))}">${esc(x)}</a>`).join('<br>')}</td><td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''}</td><td class="num">${p.count || ''}</td><td>${esc(p.last || '')}</td><td class="btn-row"><button class="mini" data-cc-edit="${esc(c.id)}|${esc(ck(p))}">수정</button><button class="mini ghosty" data-cc-del="${esc(c.id)}|${esc(ck(p))}">빼기</button></td></tr>`;
      const top = cc.slice(0, 3), rest = cc.slice(3);
      return `<div class="table-wrap"><table class="grid cc-list">${head}<tbody>${top.map(row).join('')}</tbody></table></div>
        ${rest.length ? `<details class="more fold"><summary>담당자 ${rest.length}명 더 보기</summary><div class="table-wrap"><table class="grid cc-list">${head}<tbody>${rest.map(row).join('')}</tbody></table></div></details>` : ''}`;
    })() : '<p class="empty">‘메일에서 담당자 스캔’을 누르면 최근 1년 메일에서 이 업체 담당자를 찾아 보여 줍니다. 업체 정보의 검색어에 메일 도메인(@abc.co.kr)을 넣어 두면 정확해집니다.</p>'}
    ${rw.length ? (() => {
      const li = w => `<li><span class="hint">${esc(w.date)}</span> ${safeUrl(w.link) ? `<a href="${esc(w.link)}" target="_blank" rel="noopener noreferrer">${esc(w.subject)}</a>` : esc(w.subject)}</li>`;
      const list = rw.slice(0, 10);
      return `<details class="more fold"><summary>최근 메일로 오간 업무 ${list.length}건</summary><ul class="pre-check">${list.map(li).join('')}</ul><p class="hint">마지막 스캔 ${esc(c.scannedAt || '')} 기준입니다.</p></details>`;
    })() : ''}
    ${extra}
  </section>`;
}
async function scanContacts(cid){
  const c = db.clients.find(x => x.id === cid), cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token){toast('먼저 데이터 메뉴에서 Apps Script 웹 앱 주소와 토큰을 넣어 주세요.'); return;}
  const kw = primaryKw(c);
  toast('메일을 살펴보는 중입니다…');
  let j;
  try{
    j = await gasGet(cfg, {scan:kw, days:'365'}, {long:true});   // 12/20 보안: POST 본문
    if(!j.ok) throw new Error(j.error || '응답 오류');
  }catch(e){toast('스캔하지 못했습니다: ' + e.message + ' (Apps Script를 새 버전으로 배포했는지 확인하세요)'); return;}
  const known = new Set((c.contacts || []).map(p => p.email));
  openDialog({
    title: `${c.name} 담당자 스캔 결과`,
    saveLabel: '선택한 담당자 저장',
    body: `<p class="hint">검색어 ‘${esc(kw)}’로 최근 1년 메일을 살펴봤습니다. 저장할 담당자를 고르세요.</p>
      <div class="scan-list">${(j.contacts || []).length ? j.contacts.map(p => `<label><input type="checkbox" name="pick" value="${esc(p.email)}"${known.has(p.email) || p.count >= 2 ? ' checked' : ''}> <span><strong>${esc(p.name || p.email)}</strong> <span class="hint">${esc(p.email)}, 메일 ${p.count}통, 최근 ${esc(p.last)}</span></span></label>`).join('') : '<p class="empty">찾은 담당자가 없습니다.</p>'}</div>
      ${(j.subjects || []).length ? `<h4 class="sub">최근 업무 메일 ${j.subjects.length}건</h4><ul class="pre-check">${j.subjects.slice(0,10).map(w => `<li><span class="hint">${esc(w.date)}</span> ${esc(w.subject)}</li>`).join('')}</ul><label class="check"><input type="checkbox" name="saveWork" checked> 업체 화면에 최근 업무로 표시</label>` : ''}`,
    onSave(fd){
      const picked = new Set(fd.getAll('pick'));
      const map = new Map((c.contacts || []).map(p => [p.email, p]));
      (j.contacts || []).filter(p => picked.has(p.email)).forEach(p => map.set(p.email, {...(map.get(p.email) || {}), ...p, st:'ok', by:me ? me.id : ''}));   // 직접 고른 담당자 = 확정 (11/16)
      c.contacts = [...map.values()].sort((a,b) => (b.count || 0) - (a.count || 0));
      if(fd.get('saveWork') === 'on') c.recentWork = (j.subjects || []).slice(0,15);
      c.scannedAt = today();
      toast(`담당자 ${picked.size}명을 반영했습니다.`);
    }
  });
}

/* ---------- 거래업체 리스트 ---------- */
function normName(s){return String(s || '').replace(/\(예시\)|주식회사|유한회사|\(주\)|\(유\)|㈜|\s/g, '').toLowerCase();}
/* ---------- 업체 자동 인식 ----------
   1순위 담당자 메일 주소·메일 도메인 검색어, 2순위 검색어(약칭), 3순위 업체명.
   한글 두 글자 이하나 영문 이름은 앞뒤가 다른 글자와 붙어 있으면 인정하지 않는다(예: 두 글자 약칭이 더 긴 단어 안에 들어 있는 경우는 무시).
   같은 순위에서 길이가 같은 다른 업체가 함께 걸리면 추측하지 않고 미분류로 둔다. */
const FREE_MAIL = ['gmail.com','naver.com','daum.net','hanmail.net','nate.com','kakao.com','outlook.com','hotmail.com','yahoo.com','yahoo.co.kr','icloud.com','live.com','kita.net','korea.com','hanmir.com','empal.com'];   // kita.net: 무역협회 공용 메일 (여러 업체가 씀)
const kwMemo = new Map();                                                    // 같은 검색어 문자열은 한 번만 나눔 (메일 업체 알아보기가 자주 부름, 11/13 f)
function kwList(c){ const k = String(c.keyword || ''); let v = kwMemo.get(k); if(!v){ v = k.split(/[,;\n]/).map(x => x.trim().toLowerCase()).filter(Boolean); if(kwMemo.size > 2000) kwMemo.clear(); kwMemo.set(k, v); } return v.slice(); }
function primaryKw(c){const k = kwList(c); return (k.find(x => x.startsWith('@')) || k[0] || c.name || '').trim();}
const nameKeyMemo = new Map();
function nameKey(s){ s = String(s || ''); let v = nameKeyMemo.get(s); if(v === undefined){ v = nameKey0(s); if(nameKeyMemo.size > 5000) nameKeyMemo.clear(); nameKeyMemo.set(s, v); } return v; }   // 12/09 속도
function nameKey0(s){return String(s || '').replace(/\(예시\)|주식회사|유한회사|\(주\)|\(유\)|㈜/g, '').replace(/\b(co\.?,?\s*ltd\.?|corp(oration)?\.?|inc\.?|ltd\.?|limited)\b/gi, '').replace(/\(.*?\)/g, '').replace(/[.,]+$/, '').trim().toLowerCase();}
const hasWordRe = new Map();
function hasWord(text, w){
  let re = hasWordRe.get(w);
  if(!re){ const e = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s_-]*'); re = new RegExp(`(^|[^가-힣a-z0-9])${e}($|[^가-힣a-z0-9])`); if(hasWordRe.size > 5000) hasWordRe.clear(); hasWordRe.set(w, re); }   // 12/09 속도: 정규식 한 번만
  return re.test(text);
}
function nameHit(text, compact, w){
  if(!w || w.length < 2) return false;
  if(/^[\x00-\x7f]+$/.test(w) || w.replace(/\s/g, '').length <= 2) return hasWord(text, w);   // 영문이거나 두 글자 이하는 단어 경계 필요
  return compact.includes(w.replace(/\s+/g, ''));
}
/* 줄임 이름 (11/11 c): 메일에서는 '○○일렉트로닉'을 '○○'처럼 업종 꼬리말 없이 쓰는 일이 많다.
   꼬리말을 뗀 앞부분이 3글자 이상이고, 다른 업체 이름·줄임 이름과 겹치지 않을 때만 쓴다('○○산업기계'·'○○정공'처럼 앞부분이 겹치면 안 씀). */
const NAME_TAIL = /(일렉트로닉스|일렉트로닉|전자|산업기계|산업|기계|정공|물산|통상|상사|무역|인터내셔널|글로벌|코리아|테크|엠앤디|에스티|이앤비|에프앤비|네트웍스|기업|유기농|화학|케미칼|메디칼|로지스틱스|물류|엔지니어링|시스템|솔루션)+$/;
let aliasCache = {sig:'', map:new Map()};
function clientAlias(c){ return aliasMap().get(c.id) || ''; }
function aliasMap(){
  if(aliasCache.arr === db.clients && aliasCache.n === db.clients.length && aliasCache.at > Date.now() - 2000) return aliasCache.map;   // 한 번 알아보는 동안(2초)은 다시 만들지 않음
  const sig = db.clients.map(x => x.id + ':' + x.name).join('|');
  if(aliasCache.sig !== sig){
    const keys = db.clients.map(x => [x.id, nameKey(x.name).replace(/\s+/g, '')]);
    const raw = keys.map(([id, k]) => { const a = k.replace(NAME_TAIL, ''); return [id, a !== k && a.length >= 3 && /[가-힣]/.test(a) ? a : '']; });
    const map = new Map();
    raw.forEach(([id, a]) => {
      if(!a) return;
      const clash = raw.some(([j, b]) => j !== id && b && (b.includes(a) || a.includes(b))) || keys.some(([j, k]) => j !== id && k.includes(a));
      if(!clash) map.set(id, a);
    });
    aliasCache = {sig, map};
  }
  Object.assign(aliasCache, {arr:db.clients, n:db.clients.length, at:Date.now()});
  return aliasCache.map;
}
function findClient(text){ const b = clientCands(text); return b.length === 1 ? b[0] : null; }
/* 가장 높은 순위에서 똑같이 걸린 업체들 (하나면 그 업체, 둘 이상이면 findClient는 정하지 않음 — 메일 업체 추정이 이 안에서 고름, 11/13 f) */
let ccMemo = {k:'', v:[]};
function ccPre(){
  const k = tickKey(); if(ccMemo.k === k) return ccMemo.v;
  const v = db.clients.filter(c => c.role !== 'buyer').map(c => {           // 12/20 P2-2: 해외 바이어는 사건 업체(화주·의뢰처)로 판별하지 않음 — buyerOf로 따로
    const kws = kwList(c), nk = nameKey(c.name);
    return {c, doms:kws.filter(x => x.startsWith('@') && !FREE_MAIL.includes(x.slice(1))),
      mails:confirmedContacts(c).map(p => String(p.email || '').toLowerCase().trim()).filter(e => e.includes('@')),   // 11/16 A4: 확정 담당자만 — 공용 메일이어도 주소 전체가 같으면 인정
      names:[...kws.filter(x => !x.startsWith('@')), ...(c.aliases || []).map(a => String(a).toLowerCase().trim()).filter(a => a.length >= 2)],
      nk, alt:nk.replace(/\s*(코리아|korea)$/i, '').trim(), al:clientAlias(c)};   // '가나다코리아' → '가나다'(3글자 이상)
  });
  /* 12/20 P2 성능: 업체 검색어·주소·이름이 앞 계산과 똑같고 업체 객체도 같으면 글별 결과(ccRes)를 그대로 둠 — 다르면 비움 */
  const sig = JSON.stringify(v.map(x => [x.c.id, x.c.name, x.doms, x.mails, x.names, x.nk, x.alt, x.al, typeof isFwd === "function" && isFwd(x.c)]));
  if(sig !== ccRes.sig || v.length !== ccRes.objs.length || v.some((x, i) => x.c !== ccRes.objs[i])) ccRes = {sig, objs:v.map(x => x.c), m:new Map()};
  ccMemo = {k, v}; return v;
}
let ccRes = {sig:'', objs:[], m:new Map()};
function clientCands(text){
  const pre = ccPre(), key = String(text || '');
  const hit = ccRes.m.get(key); if(hit) return hit.slice();
  const out = clientCands0(text, pre);
  if(ccRes.m.size > 30000) ccRes.m.clear();
  ccRes.m.set(key, out.slice()); return out;
}
function clientCands0(text, pre){
  const t = String(text || '').toLowerCase(), compact = t.replace(/[\s_-]+/g, '');
  const addrs = t.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
  const tiers = [[], [], []];
  pre.forEach(({c, doms, mails, names, nk, alt, al}) => {   // 12/09 속도: 업체별 검색어·주소·이름은 한 번 그리는 동안 한 번만 계산
    const m1 = Math.max(0, ...mails.filter(e => addrs.includes(e)).map(e => e.length), ...doms.filter(d => addrs.some(a => a.endsWith(d)) || t.includes(d)).map(d => d.length));
    if(m1) return tiers[0].push([c, m1]);
    const m2 = Math.max(0, ...names.filter(k => nameHit(t, compact, k)).map(k => k.length));   // 11/17 별칭(영문 상호·약칭)도 이름 검색어처럼
    if(m2) return tiers[1].push([c, m2]);
    if(nameHit(t, compact, nk)) tiers[2].push([c, nk.length]);
    else if(alt !== nk && alt.replace(/\s/g, '').length >= 3 && nameHit(t, compact, alt)) tiers[2].push([c, alt.length]);
    else if(al && nameHit(t, compact, al)) tiers[2].push([c, al.length]);
  });
  for(const tier of tiers){
    if(!tier.length) continue;
    const top = Math.max(...tier.map(x => x[1])), best = tier.filter(x => x[1] === top).map(x => x[0]);
    /* 11/16 B1: 긴 이름이 이기는 건 짧은 쪽이 긴 쪽에 포함될 때만('가나' ⊂ '가나상사'). 서로 다른 업체가 함께 나오면 정하지 않고 후보로 */
    const keyOf = c => nameKey(c.name).replace(/\s/g, ''), bk = best.map(keyOf);
    const others = tier.filter(x => x[1] !== top && !bk.some(k => k.includes(keyOf(x[0])))).map(x => x[0]);
    const all = others.length ? [...best, ...others] : best;
    if(all.length > 1 && typeof isFwd === 'function'){ const nf = all.filter(c => !isFwd(c)); if(nf.length === 1) return nf; }   // 포워더 + 화주가 함께면 화주(포워더는 의뢰처로 따로 잡힘)
    return all;
  }
  return [];
}
function viewClientList(){
  if(typeof clientClean !== 'undefined' && clientClean) return clientCleanHTML();     // 11/16 e 업체 정리 화면
  const all = sortedClients(), list = all.filter(c => !c.archived), arch = all.length - list.length;
  const temp = typeof clientState === 'function' ? list.filter(c => clientState(c) === 'temp').length : 0;
  const types = c => [...new Set(db.records.filter(r => r.clientId === c.id).map(r => r.type))];
  return `<header class="client-head"><div><h2>거래업체 리스트</h2><p class="client-meta">업체 ${list.length}곳${temp ? ` (임시 ${temp} — 사업자번호 없음)` : ''}${arch ? ` · 보관 ${arch}곳은 ‘업체 정리 › 보관’` : ''}. 사업자등록증과 메일 기준으로 채웁니다.</p></div>
      <div class="client-act"><button class="ghost" data-client-ext="all" title="통관고유부호(UNI-PASS)와 국세청 사업자 상태를 모든 업체에 대해 확인하고 빈칸을 채웁니다">업체 정보 일괄 확인</button><button class="primary" data-biz-import title="새로 올라오거나 바뀐 파일만 읽습니다">새 사업자등록증 반영</button>${(() => { const n = typeof dupCount === 'function' ? dupCount() : 0; return `<button class="ghost${n ? ' warn-btn' : ''}" data-client-dup title="같은 회사가 두 번 등록된 업체를 찾아 합칩니다">중복 점검${n ? ` <span class="cnt">${n}</span>` : ''}</button>`; })()}<button class="ghost" data-new-client>업체 추가</button><button class="ghost" data-clist-clean title="상태(확정·임시·보관)·문제별로 업체를 정리합니다 — 번호 입력·합치기(별칭)·보관·기준 목록 CSV">업체 정리</button><button class="ghost" data-clist-fwd title="포워더 아래에 그 포워더가 보낸 화주를 묶어 봅니다">${typeof clientListByFwd !== 'undefined' && clientListByFwd ? '전체 목록' : '포워더별로 묶어 보기'}</button></div></header>
    ${typeof clientListByFwd !== 'undefined' && clientListByFwd ? clientListFwdHTML() : `
    ${list.length ? `<div class="table-wrap" style="margin-top:1.25rem"><table class="grid"><thead><tr><th>회사명</th><th>대표자</th><th>사업장 소재지</th><th>업무담당자</th><th>관련업무</th></tr></thead><tbody>
      ${list.map(c => { const cc = (c.contacts || []).slice(0,2), ty = types(c), rw = (c.recentWork || []).slice(0,2); return `<tr>
        <td><button class="linkish" data-go="client" data-id="${esc(c.id)}"><strong>${esc(c.name)}</strong></button>${cautionBadge(c)}${c.bizNo ? `<div class="hint">${esc(c.bizNo)}</div>` : ''}</td>
        <td>${esc(c.rep || '')}</td>
        <td class="pre">${esc(c.address || '')}</td>
        <td>${cc.length ? cc.map(p => `<div>${esc(p.name || '')} <span class="hint">${esc(p.email)}</span></div>`).join('') : esc(c.contact || '')}</td>
        <td>${ty.map(t => `<span class="tag type">${esc(t)}</span> `).join('')}${rw.map(w => `<div class="hint">${esc(w.date)} ${esc(w.subject)}</div>`).join('')}</td>
      </tr>`; }).join('')}
    </tbody></table></div>` : '<p class="empty">업체가 없습니다. 업체 정리의 ‘새 사업자등록증 반영’으로 채울 수 있습니다.</p>'}`}`;
}
/* ---------- 사업자등록증 (11/20 개편) ----------
   · 폴더 반영(bizImport): 새로 올라왔거나 바뀐 파일만 글자 인식, 아직 확인하지 않은 것만 팝업 — 팝업에서 반영(또는 건너뜀)하면 '새 파일' 표시를 지움(bizack).
     새 파일이 없으면 '읽어 둔 전체 보기'(글자 인식 없음)만 고를 수 있음.
   · 업체별(bizPick): 파일 이름만 검색(글자 인식 없음) → 고른 파일 하나만 읽고(읽어 둔 것은 그대로) 그 업체에만 변경분 반영.
   업체 판별은 bizMatch(사업자번호 우선, 상호만 같고 번호 다르면 합치지 않음), 기존 값은 덮어쓰지 않고 고른 변경분만(11/16 A1·A2). */
const BIZ_FLD = [['name', 'name', '상호'], ['biz', 'bizNo', '사업자번호'], ['rep', 'rep', '대표자'], ['addr', 'address', '주소'], ['open', 'openDate', '개업일']];
function bizSame(k, a, b){ return k === 'biz' ? bizKey(a) === bizKey(b) : k === 'name' ? normName(a) === normName(b) : String(a || '').replace(/\s+/g, '') === String(b || '').replace(/\s+/g, ''); }
function bizDiffs(it, c){
  return BIZ_FLD.map(([ik, ck, lab]) => ({ik, ck, lab, old:c[ck] || '', nw:it[ik] || ''})).filter(x => x.nw && !bizSame(x.ik, x.old, x.nw))
    .map(x => ({...x, fill:!x.old, keep:!!(c.manualAt || {})[x.ck] && !x.fill, older:!x.fill && !!(it.fileAt && c.bizDocAt && it.fileAt < c.bizDocAt)}));
}
function bizNewClient(it){
  return {id:uid(), name:it.name || it.fileName, bizNo:bizFmt(it.biz || ''), rep:it.rep || '', address:it.addr || '', openDate:it.open || '', industry:[it.type, it.item].filter(Boolean).join(' / '), contact:'', keyword:'', notes:'', createdAt:nowIso(), bizDoc:safeUrl(it.link) ? it.link : '', bizDocAt:it.fileAt || today(), bizHist:[{at:nowIso(), by:me ? me.id : '', file:it.fileName || '', how:'사업자등록증으로 새로 등록'}]};
}
/* pick(x): 빈 칸이 아닌 칸(x.fill false)을 바꿀지. 반환 = 바꾼 칸 목록 */
function bizApplyTo(c, it, pick, note){
  const done = [];
  bizDiffs(it, c).forEach(x => { if(!x.fill && !pick(x)) return;
    if(x.ck === 'name' && x.old){ c.keyword = [...new Set([...String(c.keyword || '').split(/[,;\n]/).map(y => y.trim()).filter(Boolean), x.old])].join(', '); }   // 예전 상호는 검색어로 남김
    c[x.ck] = x.ck === 'bizNo' ? bizFmt(x.nw) : x.nw; done.push({k:x.lab, old:x.old, nw:x.nw}); });
  if(!c.industry && (it.type || it.item)) c.industry = [it.type, it.item].filter(Boolean).join(' / ');
  if(safeUrl(it.link)) c.bizDoc = it.link;
  if(!c.bizDocAt || (it.fileAt && it.fileAt > c.bizDocAt)) c.bizDocAt = it.fileAt || c.bizDocAt || today();
  if(done.length || note){ c.bizHist = [...(c.bizHist || []), {at:nowIso(), by:me ? me.id : '', file:it.fileName || '', ...(done.length ? {changes:done} : {how:note})}].slice(-20); c.updatedAt = nowIso(); }
  return done;
}
async function bizCall(params){
  const cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token) throw new Error('먼저 데이터 메뉴에서 Apps Script 웹 앱 주소와 토큰을 넣어 주세요');
  const j = await gasGet(cfg, params, {long:true});   // 12/20 보안: POST 본문
  if(!j.ok) throw new Error(/알 수 없는 요청/.test(j.error || '') ? 'Apps Script를 새 버전으로 배포해야 합니다(배포.bat)' : (j.error || '응답 오류'));
  return j;
}
function bizAck(ids){ ids = [...new Set(ids.filter(Boolean))]; if(!ids.length) return; (async () => { for(let i = 0; i < ids.length; i += 25){ try{ await bizCall({bizack:ids.slice(i, i + 25).join(',')}); }catch(e){} } })(); }
async function bizMailScan(touched, msg){                                   // 메일에서 담당자 후보·관련업무 (업체당 몇 초)
  let k = 0;
  for(const c of touched){
    k++; toast(`메일 확인 중… ${k}/${touched.length} ${c.name}`);
    try{
      const r = await bizCall({scan: primaryKw(c), days: 365});
      const map = new Map((c.contacts || []).map(p => [p.email, p]));
      (r.contacts || []).filter(p => p.count >= 2).slice(0,5).forEach(p => { const o = map.get(p.email); map.set(p.email, {...(o || {}), ...p, st:o && o.st ? o.st : contactStatus(c, p.email, false)}); });   // 11/16 A4: 빈도로 확정하지 않음 — 업체 도메인 주소만 확정, 나머지는 후보
      c.contacts = [...map.values()].sort((a,b) => (b.count || 0) - (a.count || 0));
      if((r.subjects || []).length) c.recentWork = r.subjects.slice(0,15);
      c.scannedAt = today();
    }catch(e){}
  }
  commit(); toast(`${msg}. 메일 담당자 후보를 넣었습니다(업체 화면에서 확정).`);
}
let bizBusy = false;
async function bizImport(mode = 'new'){
  if(bizBusy){ toast('사업자등록증을 읽는 중입니다.'); return; }
  bizBusy = true;
  let j;
  try{
    let n = 0;
    do { j = await bizCall({bizscan:1, mode}); n += j.read || 0; if(j.remaining > 0) toast(`새 사업자등록증 읽는 중… ${n}개 읽음, 남은 ${j.remaining}개`); } while(j.remaining > 0);
  }catch(e){ toast('읽지 못했습니다: ' + e.message); return; }
  finally{ bizBusy = false; }
  const fails = j.fails || [];
  const items = (j.items || []).filter(x => x.name || x.biz);
  const blank = (j.items || []).filter(x => !(x.name || x.biz));
  const failHTML = fails.length || blank.length ? `<details class="home-more"><summary>글자를 읽지 못한 파일 ${fails.length + blank.length}개 — 파일이 바뀌기 전에는 다시 읽지 않음</summary><ul>${[...fails, ...blank].map(x => `<li>${safeUrl(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(x.fileName || '')}</a>` : esc(x.fileName || '')}</li>`).join('')}</ul></details>` : '';
  if(typeof logProc === 'function' && j.read) logProc('drive', `사업자등록증: 새 파일 ${j.read}개 글자 인식`);
  if(!items.length){
    openDialog({title:'사업자등록증 폴더 반영', saveLabel: mode === 'all' ? '닫기' : '읽어 둔 전체 보기',
      body:`<p>${mode === 'all' ? '읽어 둔 사업자등록증이 없습니다.' : `새로 올라오거나 바뀐 사업자등록증이 없습니다. <span class="hint">(폴더 파일 ${j.total}개 — 모두 읽어 둠, 글자 인식 0회)</span>`}</p>${failHTML}
        <p class="hint">특정 업체만 다시 확인하려면 업체 화면의 <b>‘사업자등록증에서 채우기’</b>를 쓰세요(파일 이름으로 찾아 그 파일만 읽음).</p>`,
      onSave(){ $('#dlg').close(); bizAck([...fails, ...blank].map(x => x.fileId)); if(mode !== 'all') setTimeout(() => bizImport('all'), 50); return false; }});
    return;
  }
  const plan = items.map(it => { const M = bizMatch(it); const sim = M.kind === 'new' && typeof similarClients === 'function' ? similarClients(it.name || '', it.biz || '') : []; return {it, M, sim}; });
  const KIND = {same:'기존 업체(사업자번호 같음)', update:'기존 업체 · 정보 변경', link:'기존 업체 연결 후보(한쪽 번호 없음)', conflict:'⚠ 상호 같고 사업자번호 다름 — 별도 업체로', check:'⚠ 사업자번호 확인 필요', new:'새 업체'};
  const rowHTML = ({it, M, sim}, i) => {
    const base = ['same', 'update', 'link'].includes(M.kind) ? M.c : null;
    const sel = M.kind === 'conflict' || (M.kind === 'check' && M.c) ? `<select name="to${i}">${opts([['', '새 업체로 추가'], [M.c.id, `기존 ‘${M.c.name}’에 반영(같은 회사일 때만)`]], '')}</select>`
      : M.kind === 'new' && sim.length ? `<select name="to${i}" title="비슷한 기존 업체가 있습니다. 같은 회사면 그 업체에 반영하세요.">${opts([['', '새 업체로 추가'], ...sim.slice(0, 3).filter(x => !(bizKey(x.c.bizNo) && bizKey(it.biz) && bizKey(x.c.bizNo) !== bizKey(it.biz))).map(x => [x.c.id, `기존 ‘${x.c.name}’에 반영 (${x.why})`])], sim[0] && !bizKey(sim[0].c.bizNo) ? sim[0].c.id : '')}</select>` : '';
    const ds = base ? bizDiffs(it, base) : [];
    const chg = ds.filter(x => !x.fill).map(x => `<label class="check chg"><input type="checkbox" name="chg${i}_${x.ck}"${x.keep || x.older ? '' : ' checked'}> ${x.lab}: <s>${esc(x.old)}</s> → <b>${esc(x.nw)}</b>${x.keep ? ' <span class="hint">(직접 입력한 값 — 기본 유지)</span>' : x.older ? ' <span class="hint">(더 예전 등록증 — 기본 유지)</span>' : ''}</label>`).join('');
    const fill = ds.filter(x => x.fill).map(x => x.lab).join('·');
    const q = [it.name, it.biz, bizKey(it.biz), it.rep, it.addr, base ? base.name : ''].join(' ').toLowerCase();
    return `<tr data-q="${esc(q)}"><td><input type="checkbox" name="pick" value="${i}" data-old="${base || M.kind === 'conflict' ? 1 : 0}"${M.kind === 'check' ? '' : ' checked'}></td><td>${esc(it.name || '(상호 미인식)')}<div class="hint">${esc(bizFmt(it.biz || ''))}${it.fileAt ? ` · 파일 ${esc(it.fileAt)}` : ''} ${safeUrl(it.link) ? `<a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">원본</a>` : ''}</div></td><td>${esc(it.rep)}</td><td class="pre">${esc(it.addr)}</td>
      <td><span class="tag ${['conflict', 'check'].includes(M.kind) ? 'bad' : ''}">${KIND[M.kind]}</span>${base ? ` <b>${esc(base.name)}</b>` : ''}${M.why && M.kind !== 'same' ? `<div class="hint">${esc(M.why)}</div>` : ''}${sel}${fill ? `<div class="hint">빈 칸 채움: ${fill}</div>` : ''}${chg}</td></tr>`;
  };
  openDialog({
    title: mode === 'all' ? `사업자등록증 ${items.length}건 (읽어 둔 전체)` : `새 사업자등록증 ${items.length}건 반영`,
    saveLabel: '선택 항목 반영',
    body: `<p class="hint">${mode === 'all' ? `폴더 파일 ${j.total}개 중 읽어 둔 ${items.length}건입니다(글자 인식 없음).` : `새로 올라오거나 바뀐 파일 ${items.length}건입니다(이번에 글자 인식 ${j.read || 0}회). 반영하면 다음부터는 이 파일들이 나오지 않습니다.`} <b>사업자번호가 같으면 기존 업체</b>, 상호만 같고 번호가 다르면 합치지 않습니다. 기존 값과 다른 칸은 고른 것만 바꾸고 이력에 남깁니다.</p>${failHTML}
      <label class="check"><input type="checkbox" name="mail" checked> 메일에서 담당자 후보와 관련업무도 찾기 (업체당 몇 초씩, 담당자는 '후보'로 들어가고 업체 화면에서 확정)</label>
      <div class="pick-bar"><input type="search" data-x-q class="item-q" placeholder="상호·사업자번호·대표자·주소 검색" style="max-width:16rem"><button type="button" class="mini" data-x-pick="all">전체 선택</button><button type="button" class="mini" data-x-pick="none">전체 해제</button><button type="button" class="mini" data-x-pick="new">새 업체만</button><button type="button" class="mini" data-x-pick="old">기존 업체만</button><span class="hint" data-x-pick-n></span></div>
      <div class="table-wrap"><table class="grid"><thead><tr><th><input type="checkbox" data-x-pick-all checked title="보이는 항목 전체 선택 / 해제"></th><th>회사명</th><th>대표자</th><th>사업장 소재지</th><th>판별·반영</th></tr></thead><tbody>
      ${plan.map(rowHTML).join('')}
      </tbody></table></div>`,
    onOpen(f){                                                              // 전체 선택·해제는 검색으로 보이는 항목에만 (11/16)
      const rows = () => [...f.querySelectorAll('tbody tr')], vis = () => rows().filter(tr => tr.style.display !== 'none').map(tr => tr.querySelector('input[name="pick"]'));
      const sync = () => { const all = rows().map(tr => tr.querySelector('input[name="pick"]')), v = vis(), n = all.filter(x => x.checked).length, nv = v.filter(x => x.checked).length, box = f.querySelector('[data-x-pick-all]'), lab = f.querySelector('[data-x-pick-n]');
        if(box){ box.checked = nv === v.length && nv > 0; box.indeterminate = nv > 0 && nv < v.length; } if(lab) lab.textContent = `${n} / ${all.length}건 선택${v.length !== all.length ? ` · 보이는 ${v.length}건` : ''}`; };
      f.addEventListener('click', e => { const b = e.target.closest('[data-x-pick]'); if(!b) return; e.preventDefault(); const k = b.dataset.xPick;
        vis().forEach(x => { x.checked = k === 'all' || (k === 'new' && x.dataset.old === '0') || (k === 'old' && x.dataset.old === '1'); }); sync(); });
      f.addEventListener('change', e => { if(e.target.matches('[data-x-pick-all]')){ vis().forEach(x => { x.checked = e.target.checked; }); } sync(); });
      const q = f.querySelector('[data-x-q]');
      if(q){ q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(), td = t.replace(/[^0-9]/g, ''); rows().forEach(tr => { const s = tr.dataset.q || ''; tr.style.display = !t || s.includes(t) || (td.length >= 3 && s.includes(td)) ? '' : 'none'; }); sync(); });
        q.addEventListener('keydown', e => { if(e.key === 'Enter') e.preventDefault(); }); }
      sync();
    },
    onSave(fd){
      const picks = fd.getAll('pick').map(Number), withMail = fd.get('mail') === 'on';
      if(!picks.length){ toast('반영할 업체를 하나 이상 고르세요.'); return false; }
      const touched = []; let nNew = 0, nChg = 0;
      picks.forEach(i => {
        const {it, M} = plan[i]; let c = ['same', 'update', 'link'].includes(M.kind) ? M.c : null;
        if(!c && fd.get('to' + i)) c = db.clients.find(x => x.id === fd.get('to' + i)) || null;
        if(c && bizKey(c.bizNo) && bizKey(it.biz) && bizKey(c.bizNo) !== bizKey(it.biz) && !fd.get('to' + i)) c = null;   // 번호가 다른 업체에는 사람이 고른 경우에만
        if(!c){ c = bizNewClient(it); db.clients.push(c); nNew++; touched.push(c); return; }
        if(bizApplyTo(c, it, x => !!fd.get(`chg${i}_${x.ck}`)).length) nChg++;
        touched.push(c);
      });
      bizAck([...items, ...fails, ...blank].map(x => x.fileId));              // 보여 준 파일은 반영 여부와 상관없이 '확인함'
      $('#dlg').close(); route = {name:'clientlist', id:null}; commit();
      const msg = `업체 ${touched.length}곳 반영(새 업체 ${nNew}, 정보 변경 ${nChg})`;
      if(typeof logProc === 'function') logProc('drive', '사업자등록증: ' + msg);
      if(!withMail){ toast(msg + '.'); return false; }
      bizMailScan(touched, msg);
      return false;
    }
  });
}
/* 업체별: 파일 이름으로 찾기(글자 인식 없음) → 고른 파일 하나만 읽기 */
function bizTerms(c){
  return [...new Set([c.name, ...(c.aliases || []), (c.ext || {}).conm, ...kwList(c).filter(k => !k.includes('@'))].map(x => dupNameKey(normName(x || ''))).filter(x => x.length >= 2))];
}
function bizScore(fileName, terms){ const k = dupNameKey(normName(String(fileName || '').replace(/\.[^.]+$/, ''))); return Math.max(0, ...terms.map(t => k.includes(t) ? t.length : 0)); }
async function bizPick(cid){
  const c = db.clients.find(x => x.id === cid); if(!c) return;
  let list;
  try{ toast('사업자등록증 폴더에서 파일 이름을 찾는 중…'); list = (await bizCall({bizlist:1})).items || []; }
  catch(e){ toast('파일 목록을 받지 못했습니다: ' + e.message); return; }
  const terms = bizTerms(c);
  const rows = list.map(x => ({...x, sc:bizScore(x.fileName, terms)})).sort((a, b) => b.sc - a.sc || String(b.fileAt).localeCompare(String(a.fileAt)));
  const hit = rows.filter(x => x.sc > 0).length;
  const tag = x => x.err ? '<span class="tag bad">읽기 실패</span>' : x.read ? `<span class="tag">읽어 둠${x.isNew ? ' · 새 파일' : ''}</span>` : '<span class="tag warn">새 파일 — 고르면 읽음</span>';
  const li = (x, i) => `<label class="check biz-file" data-n="${esc(dupNameKey(normName(x.fileName)))}"${!hit || x.sc > 0 || i < 15 ? '' : ' hidden'}><input type="radio" name="file" value="${esc(x.fileId)}"${hit && i === 0 ? ' checked' : ''}> ${esc(x.fileName)} <span class="hint">${esc(x.fileAt || '')}</span> ${tag(x)}${safeUrl(x.link) ? ` <a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">보기</a>` : ''}</label>`;
  openDialog({title:`${c.name} — 사업자등록증에서 채우기`, saveLabel:'이 파일로 채우기',
    body:`<p class="hint">${hit ? `파일 이름에 업체명(별칭·공식 상호 포함)이 든 파일 <b>${hit}개</b>를 위에 놓았습니다.` : '이름이 맞는 파일이 없습니다 — 최근 파일입니다. 검색칸에 다른 이름을 넣어 보세요.'} 고른 파일 <b>하나만</b> 읽습니다(읽어 둔 파일은 글자 인식 없음).</p>
      <input type="search" data-x-bq class="item-q" placeholder="파일 이름 검색 (예: 영문명·약칭)" style="max-width:18rem">
      <div class="biz-files" style="max-height:22rem;overflow:auto;margin-top:.5rem">${rows.length ? rows.map(li).join('') : '<p class="empty">폴더에 파일이 없습니다.</p>'}</div>`,
    onOpen(f){
      const q = f.querySelector('[data-x-bq]');
      q.addEventListener('input', () => { const t = dupNameKey(normName(q.value)); f.querySelectorAll('.biz-file').forEach((el, i) => { el.hidden = t ? !el.dataset.n.includes(t) : !(!hit || rows[i].sc > 0 || i < 15); }); });
      q.addEventListener('keydown', e => { if(e.key === 'Enter') e.preventDefault(); });
    },
    onSave(fd){
      const id = fd.get('file'); if(!id){ toast('파일을 고르세요.'); return false; }
      const x = rows.find(r => r.fileId === id);
      $('#dlg').close();
      (async () => {
        toast(x && x.read ? '읽어 둔 내용을 불러옵니다…' : '이 파일 하나만 글자 인식 중… (몇 초~30초)');
        try{ const j = await bizCall({bizread:id}); if(j.ocr && typeof logProc === 'function') logProc('drive', `사업자등록증 1개 글자 인식(${c.name})`); bizApplyOne(c, j.item); }
        catch(e){ toast('읽지 못했습니다: ' + e.message); }
      })();
      return false;
    }});
}
function bizApplyOne(c, it){
  const M = bizMatch(it);
  const other = M.c && M.c.id !== c.id && bizKey(M.c.bizNo) && bizKey(M.c.bizNo) === bizKey(it.biz) ? M.c : null;   // 같은 사업자번호가 다른 업체에 있음
  const diff = bizKey(c.bizNo) && bizKey(it.biz) && bizKey(c.bizNo) !== bizKey(it.biz);
  const ds = bizDiffs(it, c);
  const row = x => `<label class="check chg"><input type="checkbox" name="k_${x.ck}"${(x.fill || !(x.keep || x.older)) && !(other && x.ck === 'bizNo') ? ' checked' : ''}> ${x.lab}: ${x.fill ? '<span class="hint">(빈 칸)</span>' : `<s>${esc(x.old)}</s>`} → <b>${esc(x.nw)}</b>${x.keep ? ' <span class="hint">(직접 입력한 값 — 기본 유지)</span>' : x.older ? ' <span class="hint">(등록증이 더 오래됨 — 기본 유지)</span>' : ''}</label>`;
  openDialog({title:`${c.name} — 사업자등록증 반영`, saveLabel:'선택한 칸 반영',
    body:`<p class="hint">파일 ${safeUrl(it.link) ? `<a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">${esc(it.fileName || '')}</a>` : esc(it.fileName || '')}${it.fileAt ? ` · ${esc(it.fileAt)}` : ''} — 읽은 상호 <b>${esc(it.name || '(미인식)')}</b> ${esc(bizFmt(it.biz || ''))}</p>
      ${other ? `<p class="warn">⚠ 사업자번호가 같은 업체 <b>${esc(other.name)}</b>가 이미 있습니다. 같은 회사면 업체 정리에서 <b>합치기</b>를 쓰세요(사업자번호 칸은 기본 해제).</p>` : ''}
      ${diff ? `<p class="warn">⚠ 이 업체의 사업자번호(${esc(c.bizNo)})와 등록증 번호가 다릅니다. 다른 회사·지점 파일이 아닌지 확인하세요.</p>` : ''}
      ${M.kind === 'check' ? `<p class="warn">⚠ ${esc(M.why)}</p>` : ''}
      ${ds.length ? ds.map(row).join('') : '<p>바뀐 칸이 없습니다. 반영하면 등록증 링크·날짜만 연결합니다.</p>'}`,
    onSave(fd){
      const done = bizApplyTo(c, it, x => fd.get('k_' + x.ck) === 'on', '등록증 확인(바뀐 칸 없음)');
      bizAck([it.fileId]);
      if(typeof logProc === 'function') logProc('drive', `사업자등록증: ${c.name} ${done.length ? done.map(x => x.k).join('·') + ' 반영' : '등록증 연결'}`);
      toast(done.length ? `${done.map(x => x.k).join('·')}을(를) 반영했습니다.` : '등록증 링크·날짜를 연결했습니다.');
    }});
}


document.addEventListener('click', e => {                                    // 11/20 업체별 사업자등록증 (업체 화면·업체 정리)
  const b = db && e.target.closest('[data-biz-pick]'); if(!b || e.target.closest('dialog')) return;
  e.preventDefault(); bizPick(b.dataset.bizPick);
});

/* ---------- 12/09 업체 거래 조건·주의사항 / 위임장 / 수수료 요율 (업체 화면 패널) ---------- */
const TERM_FIELDS = [['flow', '수출입 진행 방법', '예: 서류는 포워더가 보냄, 수입 전 요건 확인 후 진행'], ['settle', '정산 방법', '예: 전도금 / 건별 정산서 / 월정산, 받는 사람'], ['pay', '결제 조건', '예: T/T 30일, L/C at sight'],
  ['items', '주요 취급 품목', '예: 건조 고추, 플라스틱 용기'], ['docs', '필요 서류·양식', '예: CI·PL·원산지증명, 사유서는 업체 양식'], ['caution', '주의·특이사항', '업체에 들어오면 맨 위에 한 줄로 보입니다']];
function clientTermsSection(c){
  const tm = c.terms || {}, rows = TERM_FIELDS.filter(([k]) => String(tm[k] || '').trim());
  return `<section class="items"><div class="sec-head"><h3>거래 조건·주의사항</h3><button class="mini" data-terms-edit="${esc(c.id)}">${rows.length ? '고치기' : '적기'}</button></div>
    ${rows.length ? `<dl class="terms">${rows.map(([k, l]) => `<dt>${esc(l)}</dt><dd class="pre${k === 'caution' ? ' warn' : ''}">${esc(tm[k])}</dd>`).join('')}</dl>${tm.at ? `<p class="hint">${esc(String(tm.at).slice(0, 10))} ${esc(accountName(tm.by || ''))} 수정</p>` : ''}`
      : '<p class="empty">진행 방법·정산 방법·결제 조건·주의사항을 적어 두면 이 업체 건을 처리할 때 바로 봅니다.</p>'}</section>`;
}
function clientPoaSection(c){
  const L = (c.poa || []).slice().sort((a, b) => String(a.to || '9999').localeCompare(String(b.to || '9999')));
  const st = x => !x.to ? '' : x.to < today() ? '<span class="tag warn">만료</span>' : x.to < addPeriod(today(), 30, 'd') ? '<span class="tag warn">30일 안 만료</span>' : '';
  return `<section class="items"><div class="sec-head"><h3>위임장 <span class="cnt">${L.length}건</span></h3><button class="mini" data-poa-edit="${esc(c.id)}|">위임장 추가</button></div>
    ${L.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>종류</th><th>파일</th><th>기간</th><th>메모</th><th></th></tr></thead><tbody>${L.map(x => `<tr><td>${esc(x.kind)} ${st(x)}</td><td>${safeUrl(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || '열기')}</a>` : esc(x.title || '')}</td><td>${esc([x.from, x.to].filter(Boolean).join(' ~ '))}</td><td>${esc(x.note || '')}</td><td><button class="mini" data-poa-edit="${esc(c.id)}|${esc(x.id)}">수정</button></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">통관고유부호·수출입 통관 위임장 Drive 링크를 붙여 두세요. 기간을 적으면 만료 30일 전부터 버튼에 ⚠가 붙습니다.</p>'}
    ${safeUrl(c.bizDoc) ? `<p class="hint">사업자등록증: <a href="${esc(c.bizDoc)}" target="_blank" rel="noopener noreferrer">열기</a></p>` : ''}</section>`;
}
function rateRowsHTML(rows){
  return rows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>구분</th><th>항목</th><th>기준</th><th class="num">금액·요율</th><th>비고</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.cat || '')}</td><td><strong>${esc(x.item || '')}</strong></td><td>${esc(x.unit || '')}</td><td class="num">${esc(x.amt || '')}</td><td>${esc(x.note || '')}</td></tr>`).join('')}</tbody></table></div>` : '';
}
function clientRatesSection(c){
  const R = c.rates || [];
  return `<section class="items"><div class="sec-head"><h3>이 업체 수수료 요율 <span class="cnt">${R.length}개</span></h3>${isAdmin() ? `<button class="mini" data-rates-edit="${esc(c.id)}">고치기</button>` : ''}</div>
    ${R.length ? rateRowsHTML(R) : '<p class="empty">따로 정한 요율이 없으면 관리 › 수수료 요율표의 표준 요율을 씁니다.</p>'}
    <p class="hint"><button class="linkish" data-go="rates">표준 요율표 보기</button>${c.ratesAt ? ` · ${esc(String(c.ratesAt || '').slice(0, 10))} 수정` : ''}</p></section>`;
}
