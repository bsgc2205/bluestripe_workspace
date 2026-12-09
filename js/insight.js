'use strict';
/* ---------- 주의 경고·업체 특이사항 문장·검토 결과 DB 반영·안정성 보강 (11/13 d) ----------
   ① 업체 특이사항 자동 문장(clientInsights): 최근 12개월 기록의 정정 원인·검사·특이 처리·[유의]·필증 업체 다름·정산 방식을 문장으로.
      업체 화면 위, 업무 기록 창의 주의 상자, 1차 검토 요청문에 쓰인다.
   ② 주의 업체·품목 경고: 업무 기록 창 맨 위에 주의·관심 업체 이유 + 특이사항 문장 + 품목 위험도 + 신고 전 점검(점검표 추가).
      품목 위험도(itemRisk, 별 0~3): 최근 24개월 그 품목 기록의 정정·보완, 검사·검역, 세관장확인 대상, 열린 확인 알림.
   ③ 관세사 확인한 1차 검토 → 세관 질의 DB(‘BSGC 관세사 검토’)와 품목 DB(HS·요건·메모)에 반영. 확인함에 '반영 안 함' 검토 목록.
   ④ 안정성: Drive와 이 PC의 데이터 열쇠가 다르면(mismatch) 로그인 직후 바로 안내 창. 수집 상태를 Apps Script에도 남겨 모든 PC 것을 함께 본다. */

/* ---- ① 업체 특이사항 문장 ---- */
let insCache = {stamp:'', res:new Map()};
const INSP_RE = /검사|검역|정밀/;
const NO_REQ = /^\s*(해당\s*(사항\s*)?없음|없음|비대상|요건\s*없음|-)/;   // '해당 없음' 같은 줄은 요건으로 보지 않음
function recInspected(r){
  const u = r.unipass || {};
  return causesOf(r).includes('검사·검역 불합격') || u.ldp === '검사대상' || (typeof PH_INSP !== 'undefined' && PH_INSP.test([u.last, u.cscl, u.stts].join(' '))) || INSP_RE.test((r.tags || []).join(' ')) || (r.phase && r.phase.k === 'insp');
}
function clientInsights(c){
  if(!c) return [];
  const stamp = (db.meta.updatedAt || '') + '|' + db.records.length;
  if(insCache.stamp !== stamp) insCache = {stamp, res:new Map()};
  if(insCache.res.has(c.id)) return insCache.res.get(c.id);
  const since = addPeriod(today(), -12, 'm');
  const recs = db.records.filter(r => r.clientId === c.id && recDate(r) >= since && !(typeof isUpdateRec === 'function' && isUpdateRec(r)));
  const out = [], put = (t, lvl) => out.push({t, lvl:lvl || 'info'});
  const done = recs.filter(r => r.status === '완료' && r.startDate && r.date);
  if(recs.length){
    const days = done.map(r => Math.round((Date.parse(r.date) - Date.parse(r.startDate)) / 864e5)).filter(d => d >= 0 && d < 365);
    put(`최근 12개월 ${recs.length}건${days.length >= 2 ? ` · 평균 처리 ${(days.reduce((a, b) => a + b, 0) / days.length).toFixed(1)}일` : ''}${c.settleMode === 'monthly' ? ' · 월 정산 업체' : ''}`);
  }
  const wc = recs.filter(r => causesOf(r).length);
  if(wc.length){
    const m = {}; wc.forEach(r => causesOf(r).forEach(k => m[k] = (m[k] || 0) + 1));
    const top = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 3);
    put(`정정·보완 ${wc.length}건(${Math.round(wc.length / recs.length * 100)}%) — 주로 ${top.map(([k, n]) => `${k} ${n}`).join(', ')}${CAUSE_HINTS[top[0][0]] ? `. 신고 전: ${CAUSE_HINTS[top[0][0]]}` : ''}`, wc.length >= 2 ? 'warn' : 'info');
  }
  const ins = recs.filter(recInspected);
  if(ins.length) put(`검사·검역 ${ins.length}건${recs.length >= 3 ? `(${Math.round(ins.length / recs.length * 100)}%)` : ''} — 일정에 검사 기간을 넉넉히 잡으세요`, ins.length >= 2 ? 'warn' : 'info');
  const sp = recs.filter(r => r.special && r.specialNote).sort(byDateDesc);
  if(sp.length) put(`특이 처리 ${sp.length}건 — 최근: “${String(sp[0].specialNote).split('\n')[0].slice(0, 70)}” (${recDate(sp[0])})`);
  const yu = [], seen = new Set();
  recs.slice().sort(byDateDesc).forEach(r => (r.checklist || []).forEach(x => { if(!/^\[유의\]/.test(x.text)) return; const t = x.text.replace(/^\[유의\]\s*/, '').replace(/\s*\((메일|검토)[^)]*\)\s*$/, ''); const k = stepKey(t).slice(0, 30); if(!seen.has(k)){ seen.add(k); yu.push(t); } }));
  if(yu.length) put(`메일·검토로 받은 유의사항: ${yu.slice(0, 2).map(t => `“${t.slice(0, 60)}”`).join(', ')}${yu.length > 2 ? ` 외 ${yu.length - 2}` : ''}`, 'warn');
  const cm = recs.filter(r => r.certMismatch).length;
  if(cm) put(`다른 업체 필증이 섞인 적 ${cm}건 — 필증의 수입자·수출화주를 확인하세요`, 'warn');
  const hold = recs.filter(r => (r.history || []).some(h => /대기 지정: 화주/.test(h.text || ''))).length;
  if(hold >= 2) put(`화주 회신·서류를 기다린 건 ${hold}건 — 서류 요청을 일찍 하세요`);
  insCache.res.set(c.id, out);
  return out;
}
function clientInsightHTML(c){
  const ins = clientInsights(c);
  if(!ins.length) return '';
  if(ins.length === 1 && ins[0].lvl !== 'warn') return `<p class="route-line">${esc(ins[0].t)}</p>`;   // 건수 한 줄뿐이면 상자 없이 (11/14 P3)
  return `<section class="insight"><div class="sec-head"><h3>업체 특이사항 요약 <span class="hint">최근 12개월 기록에서 자동</span></h3></div><ul>${ins.map(x => `<li class="${x.lvl === 'warn' ? 'warn' : ''}">${esc(x.t)}</li>`).join('')}</ul></section>`;
}

/* ---- ② 품목 위험도 · 주의 상자 ---- */
function itemRisk(it){
  if(!it) return {score:0, reasons:[]};
  const since = addPeriod(today(), -24, 'm');
  const recs = db.records.filter(r => r.itemId === it.id && recDate(r) >= since);
  const corr = recs.filter(r => causesOf(r).length).length, insp = recs.filter(recInspected).length;
  let req = lines(it.reqs).some(l => !NO_REQ.test(l));
  try{ if(!req && it.ext && it.ext.ccct && (it.ext.ccct.list || []).length && typeof ccctSplit === 'function') req = ccctSplit(it.ext.ccct.list, it).rel.length > 0; }catch(e){}
  const al = openAlerts().filter(a => a.ttype === 'item' && a.tid === it.id).length;
  let score = 0; const reasons = [];
  if(corr){ score += corr >= 2 ? 2 : 1; reasons.push(`정정·보완 ${corr}건`); }
  if(insp){ score += 1; reasons.push(`검사·검역 ${insp}건`); }
  if(req){ score += 1; reasons.push('세관장확인·수입요건 있음'); }
  if(al){ score += 1; reasons.push(`확인 알림 ${al}건`); }
  return {score:Math.min(3, score), reasons, n:recs.length};
}
function itemRiskHTML(x){
  const list = Array.isArray(x) ? x : [x];
  const best = list.map(itemRisk).sort((a, b) => b.score - a.score)[0];
  if(!best || !best.score) return '';
  return ` <span class="risk r${best.score}" title="품목 위험도 (최근 24개월): ${esc(best.reasons.join(', '))}">${'★'.repeat(best.score)}${'☆'.repeat(3 - best.score)}</span>`;
}
function cautionBoxHTML(cid, itemId, rec){
  const c = db.clients.find(x => x.id === cid); if(!c) return '';
  if(rec && rec.status === '완료') return '';
  const cau = clientCaution(c), ins = clientInsights(c).filter(x => x.lvl === 'warn'), it = itemId ? db.items.find(i => i.id === itemId) : null, rk = itemRisk(it);
  const cc = clientCauses(c.id).list.slice(0, 3);
  if(cau.level === '보통' && !ins.length && rk.score < 2) return '';
  const hasChk = rec && (rec.checklist || []).some(x => /^\[점검\]/.test(x.text));
  return `<div class="caut-box ${cau.level === '주의' ? 'hi' : 'mid'}">
    <div><strong>${cau.level === '보통' ? '확인할 점' : `${esc(cau.level)} 업체`}</strong>${cau.level !== '보통' ? ` <span class="hint">${esc(cau.reasons.join(' · '))}</span>` : ''}</div>
    ${ins.length ? `<ul>${ins.slice(0, 4).map(x => `<li>${esc(x.t)}</li>`).join('')}</ul>` : ''}
    ${rk.score ? `<div>품목 위험도 <span class="risk r${rk.score}">${'★'.repeat(rk.score)}${'☆'.repeat(3 - rk.score)}</span> <span class="hint">${esc(it.name)} — ${esc(rk.reasons.join(', '))}</span></div>` : ''}
    ${cc.length && !hasChk ? `<div class="btn-row"><span class="hint">신고 전 점검: ${esc(cc.map(([k]) => k).join(', '))}</span><button type="button" class="mini strong" data-x="cautAddCheck">점검표 추가</button></div>` : ''}
  </div>`;
}

/* ---- ③ 검토 결과 → 세관 질의 DB·품목 DB ---- */
const RV_TOPIC_MAP = [[/품목\s*분류|hs/i, '품목분류'], [/요건|세관장/, '세관장확인·요건'], [/fta|원산지/i, '원산지·FTA'], [/과세\s*가격/, '과세가격'], [/정정|신고/, '정정·보정'], [/감면|환급/, '감면·환급'], [/검사|검역/, '검사·검역']];
function rvFields(draft){
  const s5 = rvSection(draft, 5), line = k => ((new RegExp(`${k}\\s*[:：]\\s*(.+)`).exec(s5) || [])[1] || '').trim();
  const kind = line('문의\\s*유형'), hsTxt = line('HS\\s*후보'), law = line('관련\\s*요건·?법령');
  const hs = (/\d{4}\.?\d{2}[.\-]?\d{2,4}/.exec(hsTxt) || [])[0] || '';
  const topic = (RV_TOPIC_MAP.find(([re]) => re.test(kind)) || [, '기타'])[1];
  return {s1:rvSection(draft, 1), s2:rvSection(draft, 2), kind, hsTxt, hs, law, topic};
}
function openReviewDb(key){
  const rv = (db.reviews || {})[key];
  if(!rv || !rv.draft){ toast('저장된 검토 초안이 없습니다.'); return; }
  const F = rvFields(rv.draft), rec = rv.recId ? db.records.find(r => r.id === rv.recId) : null, cid = rv.clientId || (rec ? rec.clientId : '');
  const items = db.items.filter(i => i.clientId === cid);
  const h6 = hsDigits(F.hs).slice(0, 6);
  const guess = (rec && rec.itemId && items.some(i => i.id === rec.itemId)) ? rec.itemId : (h6 ? (items.find(i => hsDigits(i.hs).startsWith(h6)) || {}).id : '') || '__new';
  const tag = `[${today()} 관세사 검토${rec && rec.caseNo ? ' ' + rec.caseNo : ''}]`;
  openDialog({title:'검토 결과를 DB에 반영', saveLabel:'반영',
    body:`<p class="hint">${esc(rv.subject || '')}${cid ? ' · ' + esc(clientName(cid)) : ''} — 관세사가 확인한 내용만 남기세요. 고칠 부분은 여기서 고쳐서 반영합니다.</p>
      <label class="check"><input type="checkbox" name="toInq" checked> <b>세관 질의 DB</b>에 남기기 <span class="hint">(세관: ‘BSGC 관세사 검토’ — 다음 검토·유사 업무에 참고 자료로 뜸)</span></label>
      <div class="row2"><label>분류<select name="topic">${opts(INQ_TOPICS, F.topic)}</select></label><label>HS<input name="hs" value="${esc(F.hs)}"></label></div>
      <label>문의 요지<textarea name="q" rows="3">${esc(F.s1 || rv.subject || '')}</textarea></label>
      <label>검토 결론<textarea name="a" rows="6">${esc(F.s2.slice(0, 2500))}</textarea></label>
      <label>근거 (법령·고시·사례)<textarea name="basis" rows="2">${esc(F.law)}</textarea></label>
      <label class="check"><input type="checkbox" name="toItem"${cid ? ' checked' : ' disabled'}> <b>품목 DB</b> 반영${cid ? '' : ' <span class="hint">(업체가 정해지지 않아 반영할 수 없습니다)</span>'}</label>
      ${cid ? `<div class="row2"><label>품목<select name="itemId">${opts([['__new', '새 품목으로 추가'], ...items.map(i => [i.id, `${i.name}${i.hs ? ' (' + i.hs + ')' : ''}`])], guess)}</select></label><label>새 품목명<input name="iname" value="${esc(rec && rec.itemId ? '' : String(rv.subject || '').replace(/^\s*(\[[^\]]*\]|re:|fw:|fwd:)\s*/ig, '').slice(0, 40))}" placeholder="새 품목일 때만"></label></div>
        <div class="row2"><label>품목 HS <span class="hint">(비어 있을 때만 넣음 — 다르면 메모에 남김)</span><input name="ihs" value="${esc(F.hs)}"></label><label>수입요건 추가<textarea name="ireq" rows="2">${esc(NO_REQ.test(F.law) ? '' : F.law)}</textarea></label></div>
        <label>메모 추가<input name="inote" value="${esc(`${tag} ${F.kind ? F.kind + ' — ' : ''}${F.hsTxt}`.slice(0, 200))}"></label>` : ''}`,
    onSave(fd){
      const toInq = !!fd.get('toInq'), toItem = !!fd.get('toItem') && !!cid;
      if(!toInq && !toItem){ toast('반영할 곳을 고르세요.'); return false; }
      const out = [];
      if(toInq){
        const q = String(fd.get('q') || '').trim();
        if(!q){ toast('문의 요지를 입력하세요.'); return false; }
        db.inquiries = db.inquiries || [];
        db.inquiries.push({id:uid(), date:today(), office:'BSGC 관세사 검토', officer:me ? me.name : '', topic:fd.get('topic'), clientId:cid, recId:rv.recId || '', hs:String(fd.get('hs') || '').trim(),
          question:q, answer:String(fd.get('a') || '').trim(), basis:String(fd.get('basis') || '').trim(), tags:['1차 검토', F.kind].filter(Boolean), src:'review', rvKey:key, createdAt:nowIso(), createdBy:me ? me.id : ''});
        out.push('세관 질의 DB');
      }
      if(toItem){
        const ihs = String(fd.get('ihs') || '').trim(), req = String(fd.get('ireq') || '').trim(), note = String(fd.get('inote') || '').trim();
        let it = db.items.find(i => i.id === fd.get('itemId'));
        if(!it){
          const nm = String(fd.get('iname') || '').trim(); if(!nm){ toast('새 품목명을 입력하세요.'); return false; }
          it = {id:uid(), clientId:cid, name:nm, hs:ihs, tariff:'', reqs:req, agency:'', notes:note, createdAt:nowIso(), createdBy:me ? me.id : ''}; db.items.push(it);
          if(rec && !rec.itemId){ rec.itemId = it.id; }
        } else {
          if(ihs && !it.hs) it.hs = ihs;
          const extra = ihs && it.hs && hsDigits(it.hs) !== hsDigits(ihs) ? ` (검토 HS 후보 ${ihs} — 지금 HS와 다름, 확인 필요)` : '';
          const cur = lines(it.reqs); lines(req).forEach(l => { if(!cur.some(x => stepKey(x) === stepKey(l))) cur.push(l); }); it.reqs = cur.join('\n');
          if(note || extra) it.notes = [it.notes, note + extra].filter(Boolean).join('\n');
          it.updatedAt = nowIso();
        }
        out.push(`품목 DB(${it.name})`);
      }
      rv.dbAt = today(); rv.dbBy = me ? me.id : '';
      if(rec){ addHist(rec, `1차 검토 결과 반영: ${out.join(', ')}`); rec.updatedAt = nowIso(); }
      toast(`${out.join('·')}에 반영했습니다.`);
    }});
}
/* 확인함: 관세사 확인했는데 DB 반영 안 한 검토 */
const checkGroupsBase5 = checkGroups;
checkGroups = function(){
  const g = checkGroupsBase5();
  const rvs = Object.values(db.reviews || {}).filter(x => x.status === 'done' && !x.dbAt && x.draft).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  if(rvs.length) g.splice(Math.max(0, g.length - (g.some(x => x.k === 'run') ? 1 : 0)), 0, {k:'rvdb', title:'관세사 확인한 검토 — DB 반영 전', why:'세관 질의 DB·품목 DB에 남기면 다음 검토와 유사 업무에 참고로 뜹니다', rows:rvs.map(x => ({t1:x.subject || '(제목 없음)', t2:`${x.clientId ? clientName(x.clientId) : '업체 미지정'} · 확인 ${x.doneAt || ''}`, lvl:'ref',
    acts:`<button class="mini strong" data-rv-db="${esc(x.key)}">DB에 반영</button><button class="mini" data-rv-nodb="${esc(x.key)}">반영 안 함</button>`}))});
  return g;
};

/* ---- ④ 안정성: 열쇠 다름 바로 안내 · 수집 상태 서버 공유 ---- */
let misNoticed = false;
function showMismatchNotice(){
  if($('#dlg') && $('#dlg').open){ misNoticed = false; return; }                 // 다른 창이 열려 있으면 다음에
  openDialog({title:'이 PC와 Drive의 Workspace가 다릅니다', saveLabel:'합치기 화면 열기',
    body:`<p>이 PC에 저장된 Workspace와 Drive의 <code>data.enc.json</code>이 <b>서로 다른 데이터 열쇠</b>로 만들어져 있어 <b>자동 저장을 멈췄습니다</b>. 지금 이 PC에서 고친 내용은 다른 직원에게 보이지 않습니다.</p>
      <ul><li>다른 PC에서 ‘새 대장 만들기’를 했거나 예전 파일을 연 경우에 생깁니다.</li><li>‘합치기 화면 열기’ → Drive 쪽 계정으로 확인하면 이 PC 내용을 백업 파일로 받은 뒤 Drive 쪽 Workspace로 합칩니다.</li><li>지금 하지 않으려면 ‘취소’ — 오른쪽 위 ‘Drive 자동 저장 꺼짐’을 눌러 나중에 할 수 있습니다.</li></ul>`,
    onSave(){ setTimeout(() => { if(typeof openAdopt === 'function') openAdopt(); }, 80); return true; }});
}
const updateSaveStateBase5 = updateSaveState;
updateSaveState = function(){
  updateSaveStateBase5();
  if(!misNoticed && db && typeof sync !== 'undefined' && sync.state === 'mismatch' && sync.mis){ misNoticed = true; setTimeout(showMismatchNotice, 400); }
};
const PCID_LS = 'bsgc-pcid';
function pcId(){ try{ let v = localStorage.getItem(PCID_LS); if(!v){ v = uid(); localStorage.setItem(PCID_LS, v); } return v; }catch(e){ return 'pc-unknown'; } }
function pcLabel(){ const ua = navigator.userAgent || ''; return `${/Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : '기타'} · ${/Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : '브라우저'}`; }
let rsPostAt = 0, rsUnsupported = false, rsAll = {at:0, data:null, err:''};
async function postRunStat(){
  const cfg = (db && db.settings.mail) || {};
  if(!cfg.endpoint || !cfg.token || rsUnsupported) return;
  rsPostAt = Date.now();
  try{ const j = await syncPost(cfg, {op:'runstat', pc:pcId(), name:me ? me.name : '', label:pcLabel(), stat:runStat}); if(!j.ok && /알 수 없는 요청/.test(j.error || '')) rsUnsupported = true; }
  catch(e){}
}
const markRunBase5 = markRun;
markRun = function(k, ok, err){
  const wasFail = !!(runStat[k] && runStat[k].err);
  markRunBase5(k, ok, err);
  if(wasFail === !!ok || Date.now() - rsPostAt > 3 * 3600e3) postRunStat();      // 성공↔실패가 바뀌었거나 3시간마다
};
async function loadRunStatAll(){
  try{ const j = await collectApi({runstat:1}); rsAll = {at:Date.now(), data:j.pcs || {}, err:''}; }
  catch(e){ rsAll = {at:Date.now(), data:null, err:/알 수 없는 요청/.test(e.message) ? 'Apps Script를 새 버전으로 배포하면 다른 PC 기록도 보입니다(gs-deploy\\배포.bat).' : e.message}; }
  const el = $('#rsAll'); if(el) el.innerHTML = runStatAllHTML();
}
function runStatAllHTML(){
  if(!rsAll.at) return '<p class="hint">불러오는 중…</p>';
  if(rsAll.err) return `<p class="hint">${esc(rsAll.err)}</p>`;
  const pcs = Object.entries(rsAll.data || {}).sort((a, b) => (b[1].at || '').localeCompare(a[1].at || ''));
  if(!pcs.length) return '<p class="hint">아직 기록한 PC가 없습니다.</p>';
  const cell = s => !s ? '<span class="hint">-</span>' : s.err && (!s.ok || (s.fail || '') > s.ok) ? `<b class="bad" title="${esc(s.err)}">실패 ${esc(kstT(s.fail))}</b>` : s.ok ? `<span title="${esc(kstT(s.ok))}">${esc(ago(s.ok))}</span>` : '-';
  return `<div class="table-wrap"><table class="grid status-grid"><thead><tr><th>PC</th>${Object.values(RUN_KEYS).map(l => `<th>${esc(l.replace(/\s*\(.*\)/, ''))}</th>`).join('')}<th>마지막 보고</th></tr></thead><tbody>
    ${pcs.map(([id, p]) => `<tr${id === pcId() ? ' class="me-row"' : ''}><td>${esc(p.name || '')}${id === pcId() ? ' <span class="tag">이 PC</span>' : ''}<div class="hint">${esc(p.label || '')}</div></td>${Object.keys(RUN_KEYS).map(k => `<td>${cell((p.stat || {})[k])}</td>`).join('')}<td class="hint">${esc(ago(p.at))}</td></tr>`).join('')}
  </tbody></table></div>`;
}
/* ---------- 11/20 자동 처리 PC ----------
   settings.autoPc(공유) = 자동 수집·필증·정산서·UNI-PASS·공공데이터·메일 자동 접수를 돌릴 PC 하나. 비어 있으면 예전처럼 모든 PC가 돌림.
   지정 PC는 자동 처리할 때 30분마다 Apps Script에 '살아 있음'(runstat)을 남기고, 다른 PC는 20분마다 그것을 보고
   70분 넘게 소식이 없으면(PC 꺼짐·창 닫힘) 대신 자동 처리한다. 다른 PC도 버튼을 직접 누르면 그 작업은 그 PC에서 한다. */
const AUTO_HB_MS = 30 * 60e3, AUTO_TAKE_MS = 70 * 60e3;
let autoChkAt = 0;
function pcKey(id){ return String(id || '').replace(/[^\w\-]/g, '').slice(0, 40); }
function autoPcSet(){ return (db && db.settings.autoPc) || ''; }
function autoPcInfo(){ const a = autoPcSet(); return a && rsAll.data ? rsAll.data[pcKey(a)] || null : null; }
function isAutoPc(){
  const a = autoPcSet(); if(!a || a === pcId()) return true;
  if(!rsAll.at || !rsAll.data) return !!rsAll.at;                           // 다른 PC 기록을 못 받으면 예전처럼 이 PC도 처리
  const p = autoPcInfo(), t = p && p.at ? Date.parse(p.at) : 0;
  return !t || Date.now() - t > AUTO_TAKE_MS;
}
async function autoPcCheck(){
  const a = autoPcSet(); if(!a || a === pcId()) return;
  if(rsAll.at && Date.now() - autoChkAt < 20 * 60e3) return;
  autoChkAt = Date.now(); await loadRunStatAll();
}
function autoBeat(){ if(autoPcSet() === pcId() && Date.now() - rsPostAt > AUTO_HB_MS) postRunStat(); }
function autoPcHTML(){
  const a = autoPcSet(), me1 = a === pcId(), p = autoPcInfo(), take = a && !me1 && isAutoPc();
  const who = !a ? '<b>지정 안 함</b> — Workspace를 연 모든 PC가 각자 자동 처리(중복 글자 인식·UNI-PASS 조회·저장 충돌이 생길 수 있음)'
    : me1 ? '<b>이 PC</b>' : `<b>${esc(p ? p.name || '' : '')}</b> <span class="hint">${esc(p ? p.label || '' : '')}${p && p.at ? ` · 마지막 소식 ${esc(ago(p.at))}` : ' · 소식 없음'}</span>`;
  const st = !a || me1 ? '이 PC가 자동 처리합니다.' : take ? '<b class="bad">지정 PC 소식이 70분 넘게 없어 이 PC가 대신 자동 처리 중</b>' : '이 PC는 메일 목록만 새로 받고, 자동 처리는 지정 PC가 합니다(버튼을 직접 누르면 이 PC에서 실행).';
  const rf = typeof routeFixHTML === 'function' ? routeFixHTML() : '';
  return `<section class="auto-pc" style="margin:.2rem 0 1rem"><div class="sec-head"><h3>자동 처리 PC</h3><span class="hint">늘 켜 두는 PC 한 대에서 Workspace 창을 열어 두고 지정하세요</span></div>
    <p>${who}</p><p class="hint">${st}</p>
    ${isAdmin() ? `<p>${me1 ? '' : '<button class="mini strong" data-auto-pc="me">이 PC를 자동 처리 PC로</button> '}${a ? '<button class="mini" data-auto-pc="off">지정 해제(모든 PC)</button>' : ''}</p>` : ''}${rf}</section>`;
}
document.addEventListener('click', e => {
  const b = db && e.target.closest('[data-auto-pc]'); if(!b || e.target.closest('dialog')) return;
  if(!isAdmin()) return;
  if(b.dataset.autoPc === 'me'){ db.settings.autoPc = pcId(); postRunStat(); toast('이 PC를 자동 처리 PC로 정했습니다. 다른 PC는 메일 목록만 새로 받습니다.'); }
  else { delete db.settings.autoPc; toast('자동 처리 PC 지정을 풀었습니다. 모든 PC가 자동 처리합니다.'); }
  if(typeof logProc === 'function') logProc('move', b.dataset.autoPc === 'me' ? `자동 처리 PC 지정: ${me ? me.name : ''} (${pcLabel()})` : '자동 처리 PC 지정 해제');
  commit();
});

const viewStatusBase5 = viewStatus;
viewStatus = function(){
  if(!rsAll.at || Date.now() - rsAll.at > 60e3) setTimeout(loadRunStatAll, 0);
  return viewStatusBase5().replace('</header>', '</header>' + autoPcHTML()) + `<section style="margin-top:1.5rem"><div class="sec-head"><h3>모든 PC</h3><span class="hint">각 PC가 Apps Script에 남긴 마지막 상태 (성공↔실패가 바뀔 때와 3시간마다 보고)</span></div><div id="rsAll">${runStatAllHTML()}</div></section>`;
};

document.addEventListener('click', e => {
  if(!db || e.target.closest('dialog')) return;
  const b = e.target.closest('[data-rv-db],[data-rv-nodb]'); if(!b) return;
  if('rvDb' in b.dataset) openReviewDb(b.dataset.rvDb);
  else { const rv = (db.reviews || {})[b.dataset.rvNodb]; if(rv){ rv.dbAt = 'skip'; commit(); toast('반영하지 않는 것으로 표시했습니다.'); } }
});

/* ---------- 12/09 주간 업무일지 (관리 › 주간 업무일지) ----------
   주간 회의에서 모두 함께 보는 화면. 한 주(월~일) 기록으로 자동으로 채우고, 사람은 '보완할 것'만 반영하거나 '해당 없음'으로 넘긴다.
   보완할 것은 근거가 채워지면(특이사항을 쓰면, 업체 주의사항을 적으면 등) 저절로 사라진다. 직원도 반영 가능. 메모는 주마다 선택. */
let wkAt = '', wkWho = null;   // wkWho: null = 처음(직원은 자기, 관리자는 전체), '' = 전체, 계정 id = 그 담당자
function wkMon(iso){ return weekKey(iso || today()); }
function wkIn(d, a, b){ d = String(d || '').slice(0, 10); return !!d && d >= a && d <= b; }
function leaveDays(x){ if(/반차|반일/.test(x.kind)) return 0.5; let n = 0, d = x.from; while(d && d <= (x.to || x.from) && n < 400){ const w = new Date(d + 'T00:00:00Z').getUTCDay(); if(w && w !== 6) n++; d = addPeriod(d, 1, 'd'); } return n; }
function leavesIn(a, b){ return (db.leaves || []).filter(x => x.from <= b && (x.to || x.from) >= a).sort((x, y) => x.from.localeCompare(y.from)); }
/* 12/09 f 담당자 붙이기: 기록에 적힌 담당자(직접 지정·업체 기본 담당) → 없으면 우리 쪽에서 회신한 직원(메일 발신자 이름·주소 = 계정) */
const mailStaffMemo = new Map();
function mailStaff(m){
  if(!m || !isOwn(m.from)) return '';
  const k = m.id + '|' + m.from; if(mailStaffMemo.has(k)) return mailStaffMemo.get(k);
  const f = String(m.from || ''), em = (f.match(/[^\s<>"']+@[^\s<>"']+/) || [''])[0], nm = f.replace(/<[^>]*>/, '').replace(/["']/g, '').trim();
  const v = typeof staffAccount === 'function' ? staffAccount({fromName:nm === em ? '' : nm, from:em}) : '';
  mailStaffMemo.set(k, v); return v;
}
function recStaff(r){
  if(r.assignee && accounts.some(a => a.id === r.assignee)) return r.assignee;
  const own = (r.mails || []).filter(m => isOwn(m.from)).sort((x, y) => String(x.date) < String(y.date) ? 1 : -1);
  for(const m of own){ const a = mailStaff(m); if(a) return a; }
  return '';
}
/* 담당자를 비워 둔 진행 중 기록에 회신한 직원을 자동으로 붙임(근거: 그 직원이 보낸 메일). 사람이 고른 담당자는 바꾸지 않음 */
function autoAssignStaff(r){
  if(r.assignee || r.status === '완료') return false;
  const own = (r.mails || []).filter(m => isOwn(m.from)).sort((x, y) => String(x.date) < String(y.date) ? 1 : -1);
  for(const m of own){ const a = mailStaff(m); if(a){ r.assignee = a; r.assigneeBy = 'mail'; addHist(r, `담당자 자동: ${accountName(a)} (회신 메일 ${String(m.date || '').slice(0, 10)})`); r.updatedAt = nowIso(); return true; } }
  return false;
}
/* 이 담당자 업무인가: 담당자로 붙었거나, 그 주에 그 직원이 회신 메일을 보냈으면 */
function wkMine(r, who, a, b){ if(!who) return true; if(recStaff(r) === who) return true; return (r.mails || []).some(m => wkIn(m.date, a, b) && mailStaff(m) === who); }
function wkFixList(a, b, who){
  const done = db.wkFix || {}, out = [], since = addPeriod(b, -27, 'd'), recent = r => wkIn(r.date, since, b) || wkIn(r.startDate, since, b) || wkIn(String(r.updatedAt || '').slice(0, 10), since, b);
  const skip = k => !!done[k], mine = r => wkMine(r, who, since, b);
  db.records.filter(r => recent(r) && mine(r)).forEach(r => {
    const cs = typeof causesOf === 'function' ? causesOf(r) : [];
    if(r.status === '완료' && cs.length && !String(r.specialNote || '').trim() && !skip('sp:' + r.id))
      out.push({key:'sp:' + r.id, why:`정정·보완·검사(${cs.slice(0, 3).join(', ')})가 있었는데 특이사항이 비어 있음`, r, act:`<button class="mini strong" data-edit-rec="${esc(r.id)}">특이사항 쓰기</button>`});
    if(r.special && String(r.specialNote || '').trim() && !(r.reflected || []).length && !skip('rf:' + r.id))
      out.push({key:'rf:' + r.id, why:'특이 처리 내용이 아직 절차(매뉴얼)에 반영되지 않음', r, act:`<button class="mini strong" data-reflect="${esc(r.id)}">절차에 반영</button>`});
  });
  const by = {}; db.records.filter(r => wkIn(r.date || r.startDate, addPeriod(b, -89, 'd'), b) && (r.special || (typeof causesOf === 'function' && causesOf(r).length))).forEach(r => { (by[r.clientId] = by[r.clientId] || []).push(r); });
  Object.entries(by).forEach(([cid, rs]) => { const c = db.clients.find(x => x.id === cid); if(!c || rs.length < 2 || String((c.terms || {}).caution || '').trim() || skip('cau:' + cid) || (who && !rs.some(mine))) return;
    out.push({key:'cau:' + cid, why:`최근 90일 특이·정정 ${rs.length}건 — 업체 주의사항이 비어 있음`, c, act:`<button class="mini strong" data-terms-edit="${esc(cid)}">주의사항 적기</button>`}); });
  const touched = new Set(db.records.filter(r => (wkIn(r.startDate, a, b) || wkIn(r.date, a, b)) && wkMine(r, who, a, b)).map(r => r.clientId));
  touched.forEach(cid => { const c = db.clients.find(x => x.id === cid); if(!c || skip('info:' + cid)) return;
    const miss = [!Object.keys(c.terms || {}).some(k => !['at', 'by'].includes(k)) && '거래 조건', !(c.contacts || []).some(p => p.phone || p.mobile) && '담당자 전화'].filter(Boolean);
    if(miss.length) out.push({key:'info:' + cid, why:`이번 주 처리한 업체 — ${miss.join('·')} 비어 있음`, c, act:`<button class="mini strong" data-go="client" data-id="${esc(cid)}">업체 화면</button>`}); });
  return out;
}
function wkData(a, who){
  const b = addPeriod(a, 6, 'd'), R = db.records.filter(r => wkMine(r, who, a, b)), nm = id => accountName(id || '') || '미지정';
  const own = r => !who || recStaff(r) === who, intake = R.filter(r => wkIn(r.startDate, a, b) && own(r)), done = R.filter(r => r.status === '완료' && wkIn(r.date, a, b) && own(r));
  const autoN = done.filter(r => r.autoDone).length, open = R.filter(r => r.status !== '완료' && r.status !== '보류' && (!who || recStaff(r) === who));
  const replied = R.filter(r => (r.mails || []).some(m => wkIn(m.date, a, b) && isOwn(m.from) && (!who || mailStaff(m) === who)));   // 이번 주 회신한 업무
  const sp = R.filter(r => r.special && (wkIn(r.date, a, b) || wkIn(r.startDate, a, b)));
  const amend = R.filter(r => (wkIn(r.date, a, b) || wkIn(r.startDate, a, b)) && typeof causesOf === 'function' && causesOf(r).length && !r.special);
  const rs = open.map(r => ({r, s:typeof replyState === 'function' ? replyState(r) : null})).filter(x => x.s);
  const inq = who ? [] : (db.inquiries || []).filter(q => wkIn(q.date, a, b) || wkIn(q.answerAt, a, b));
  const items = who ? [] : db.items.filter(i => wkIn(i.createdAt, a, b) || wkIn((i.chg || {}).at, a, b));
  const newC = who ? [] : db.clients.filter(c => wkIn(c.createdAt, a, b));
  const poa = who ? [] : db.clients.flatMap(c => (c.poa || []).filter(x => x.to && x.to <= addPeriod(b, 30, 'd')).map(x => ({c, x})));
  const who2 = {}; if(!who){ const all = db.records; accounts.forEach(x => { who2[x.id] = {in:0, done:0, rep:0, open:0}; });
    all.forEach(r => { const st = recStaff(r), w = who2[st] || (who2[st || '-'] = who2[st || '-'] || {in:0, done:0, rep:0, open:0});
      if(wkIn(r.startDate, a, b)) w.in++; if(r.status === '완료' && wkIn(r.date, a, b)) w.done++; if(r.status !== '완료' && r.status !== '보류') w.open++;
      const reps = new Set((r.mails || []).filter(m => wkIn(m.date, a, b) && isOwn(m.from)).map(mailStaff).filter(Boolean)); reps.forEach(x => { (who2[x] = who2[x] || {in:0, done:0, rep:0, open:0}).rep++; }); }); }
  const leaves = leavesIn(a, b).filter(x => !who || x.who === who);
  return {a, b, who, intake, done, autoN, open, replied, sp, amend, rs, inq, items, newC, poa, who2, leaves, fix:wkFixList(a, b, who)};
}
function wkRecLi(r, extra){ return `<li><button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.caseNo || '')} ${esc(clientName(r.clientId))} · ${esc(r.title)}</button>${!wkWho && recStaff(r) ? ` <span class="tag">${esc(accountName(recStaff(r)))}</span>` : ''}${extra ? ` <span class="hint">${extra}</span>` : ''}</li>`; }
function wkWhoNow(){ if(wkWho === null) wkWho = me && !isAdmin() && accounts.some(a => a.id === me.id) ? me.id : ''; return wkWho; }
function viewWeekly(){
  const who = wkWhoNow(), a = wkMon(wkAt || today()), W = wkData(a, who), wk = (db.weekly || {})[a] || {}, b = W.b, memos = wk.memos || {};
  const memoOf = k => k ? memos[k] || {} : {memo:wk.memo, at:wk.at, by:wk.by};
  const sec = (t, n, body) => `<section class="items wk-sec"><div class="sec-head"><h3>${t} <span class="cnt">${n}</span></h3></div>${body}</section>`;
  const ul = (xs, f, max = 12) => xs.length ? `<ul class="plain">${xs.slice(0, max).map(f).join('')}</ul>${xs.length > max ? `<p class="hint">외 ${xs.length - max}건</p>` : ''}` : '<p class="empty">없음</p>';
  const lv = W.leaves.map(x => `<li><b>${esc(accountName(x.who) || x.who)}</b> ${esc(x.kind)} ${esc(x.from.slice(5))}${x.to && x.to !== x.from ? '~' + esc(x.to.slice(5)) : ''}${x.note ? ` <span class="hint">${esc(x.note)}</span>` : ''}</li>`);
  const chips = [['', '전체'], ...accounts.map(x => [x.id, x.name])].map(([id, n]) => `<button class="chip${id === who ? ' on' : ''}" data-wk-who="${esc(id)}">${esc(n)}${id && memos[id] && memos[id].memo ? ' ✓' : ''}</button>`).join('');
  const m = memoOf(who), ro = !!who && !isAdmin() && !(me && me.id === who);   // 직원은 자기 업무일지만 씀
  const staffTbl = !who ? sec('담당자별', accounts.length, `<table class="grid"><thead><tr><th>담당</th><th class="num">접수</th><th class="num">회신한 업무</th><th class="num">완료</th><th class="num">진행 중</th><th>업무일지</th></tr></thead><tbody>${Object.entries(W.who2).filter(([k, v]) => k !== '-' || v.in + v.open).map(([k, v]) => `<tr><td>${k === '-' ? '<span class="hint">담당 미지정</span>' : `<button class="linkish" data-wk-who="${esc(k)}">${esc(accountName(k))}</button>`}</td><td class="num">${v.in}</td><td class="num">${v.rep}</td><td class="num">${v.done}</td><td class="num">${v.open}</td><td class="hint">${k !== '-' && memos[k] && memos[k].memo ? esc(String(memos[k].memo).split('\n')[0].slice(0, 60)) : ''}</td></tr>`).join('')}</tbody></table><p class="hint">담당은 기록의 담당자, 없으면 회신한 직원(메일 발신자 = 계정 이름)으로 자동으로 붙습니다.</p>`) : '';
  const memosAll = !who && Object.keys(memos).some(k => memos[k].memo) ? sec('담당자별 업무일지', Object.keys(memos).filter(k => memos[k].memo).length, `<div class="wk-memos">${accounts.filter(x => (memos[x.id] || {}).memo).map(x => `<div><b>${esc(x.name)}</b> <span class="hint">${esc(String(memos[x.id].at || '').slice(5, 16).replace('T', ' '))}</span><p class="pre">${esc(memos[x.id].memo)}</p></div>`).join('')}</div>`) : '';
  return `<header class="client-head"><div><h2>주간 업무일지${who ? ` — ${esc(accountName(who))}` : ''}</h2><p class="client-meta">${esc(a)} (월) ~ ${esc(b)} (일) — 기록에서 자동으로 만듭니다. ${who ? '이 담당자에게 붙은 업무와 이번 주 회신한 업무입니다.' : '담당자를 고르면 그 사람 업무일지를 봅니다.'}</p></div>
      <div class="client-act"><button class="ghost" data-wk-go="${esc(addPeriod(a, -7, 'd'))}">‹ 지난주</button>${a !== wkMon(today()) ? `<button class="ghost" data-wk-go="">이번 주</button>` : ''}<button class="ghost" data-wk-go="${esc(addPeriod(a, 7, 'd'))}"${a >= wkMon(today()) ? ' disabled' : ''}>다음 주 ›</button><button class="ghost" data-wk-copy>본문 복사</button><button class="ghost" data-wk-print>인쇄·PDF</button></div></header>
    <div class="chips" role="group" aria-label="담당자">${chips}</div>
    <div class="wk-sum">${[['접수', W.intake.length], ['회신한 업무', W.replied.length], ['완료', W.done.length + (W.autoN ? ` (자동 ${W.autoN})` : '')], ['진행 중', W.open.length], ['특이', W.sp.length], ['정정·보완·검사', W.amend.length], ['문의 회신 필요', W.rs.filter(x => x.s.k === 'need').length], ['보완할 것', W.fix.length]].map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    <section class="items wk-sec"><div class="sec-head"><h3>${who ? `${esc(accountName(who))} 업무일지` : '회의 메모'}</h3>${m.at ? `<span class="hint">${esc(String(m.at).slice(0, 16).replace('T', ' '))} ${esc(accountName(m.by || ''))}</span>` : ''}</div>
      <textarea id="wkMemo"${ro ? ' readonly' : ''} rows="${who ? 5 : 3}" placeholder="${who ? '이번 주 한 일·특이사항·다음 주 할 일 (아래 자동 목록에 없는 것만 적어도 됩니다)' : '회의 결정·공유 사항 (선택)'}">${esc(m.memo || '')}</textarea>${ro ? '<p class="hint">다른 담당자의 업무일지는 본인이나 관리자가 씁니다.</p>' : `<p><button class="mini" data-wk-memo="${esc(a)}|${esc(who)}">${who ? '업무일지 저장' : '메모 저장'}</button></p>`}</section>
    ${sec('보완할 것', W.fix.length, W.fix.length ? `<ul class="plain wk-fix">${W.fix.map(x => `<li>${x.r ? `<button class="linkish" data-edit-rec="${esc(x.r.id)}">${esc(x.r.caseNo || '')} ${esc(clientName(x.r.clientId))} · ${esc(x.r.title)}</button>` : `<button class="linkish" data-go="client" data-id="${esc(x.c.id)}">${esc(x.c.name)}</button>`} <span class="hint">${esc(x.why)}</span> <span class="btn-row">${x.act}<button class="mini ghosty" data-wk-skip="${esc(x.key)}">해당 없음</button></span></li>`).join('')}</ul><p class="hint">최근 4주 기록 기준. 반영하면 다음에 저절로 빠지고, ‘해당 없음’은 이력이 남습니다.</p>` : '<p class="empty">보완할 것이 없습니다.</p>')}
    ${staffTbl}${memosAll}
    ${sec('휴가·연차', W.leaves.length, (W.leaves.length ? `<ul class="plain">${lv.join('')}</ul>` : '<p class="empty">없음</p>') + '<p class="hint"><button class="linkish" data-go="calendar">일정·휴가 달력</button></p>')}
    ${sec('이번 주 회신한 업무', W.replied.length, ul(W.replied, r => wkRecLi(r, (r.mails || []).filter(m => wkIn(m.date, a, b) && isOwn(m.from) && (!who || mailStaff(m) === who)).length + '통')))}
    ${sec('특이 처리', W.sp.length, ul(W.sp, r => wkRecLi(r, esc(String(r.specialNote || '').split('\n')[0].slice(0, 80)))))}
    ${sec('정정·보완·검사', W.amend.length, ul(W.amend, r => wkRecLi(r, esc(causesOf(r).slice(0, 3).join(', ')))))}
    ${sec('문의', W.rs.length + W.inq.length, ul(W.rs.sort((x, y) => (x.s.k === 'need' ? 0 : 1) - (y.s.k === 'need' ? 0 : 1)), x => wkRecLi(x.r, x.s.k === 'need' ? (x.s.follow ? '추가 질의 — 회신 필요' : '회신 필요') : '회신 완료 ' + esc(String(x.s.at).slice(5, 10)))) + (W.inq.length ? `<h4 class="sub">세관 질의</h4>${ul(W.inq, q => `<li>${esc(q.date || '')} ${esc(q.office || '')} ${esc(String(q.question || q.title || '').slice(0, 60))} <span class="hint">${q.answer ? '회신 받음' : '미회신'}</span></li>`)}` : ''))}
    ${sec('접수', W.intake.length, ul(W.intake, r => wkRecLi(r, esc(r.type))))}
    ${sec('완료', W.done.length, ul(W.done, r => wkRecLi(r, r.autoDone ? '자동 완료' : '')))}
    ${who ? '' : sec('품목·업체 변경', W.items.length + W.newC.length + W.poa.length, ul([...W.newC.map(c => `<li>새 업체 <button class="linkish" data-go="client" data-id="${esc(c.id)}">${esc(c.name)}</button></li>`), ...W.items.map(i => `<li>${(i.chg && wkIn(i.chg.at, a, b)) ? '품목 변경' : '새 품목'} ${esc(clientName(i.clientId))} · ${esc(i.name)} <span class="hint">${esc((i.chg || {}).what ? i.chg.what.join('·') : '')}</span></li>`), ...W.poa.map(({c, x}) => `<li>위임장 ${x.to < today() ? '만료' : '만료 임박'} <button class="linkish" data-go="client" data-id="${esc(c.id)}">${esc(c.name)}</button> ${esc(x.kind)} ~${esc(x.to)}</li>`)], x => x))}`;
}
function wkText(a, who){
  const W = wkData(a, who), wk = (db.weekly || {})[a] || {}, memos = wk.memos || {};
  const L = [`[주간 업무일지${who ? ' — ' + accountName(who) : ''}] ${W.a} ~ ${W.b}`, `접수 ${W.intake.length} · 회신한 업무 ${W.replied.length} · 완료 ${W.done.length}(자동 ${W.autoN}) · 진행 중 ${W.open.length} · 특이 ${W.sp.length} · 정정·보완·검사 ${W.amend.length}`];
  const add = (t, xs, f) => { if(xs.length){ L.push('', `■ ${t} ${xs.length}`); xs.slice(0, 20).forEach(x => L.push('- ' + f(x))); } };
  const mm = who ? (memos[who] || {}).memo : wk.memo; if(mm) L.push('', who ? '■ 업무일지' : '■ 회의 메모', mm);
  if(!who) accounts.filter(x => (memos[x.id] || {}).memo).forEach(x => L.push('', `■ ${x.name} 업무일지`, memos[x.id].memo));
  add('특이 처리', W.sp, r => `${clientName(r.clientId)} ${r.title} — ${String(r.specialNote || '').split('\n')[0].slice(0, 80)}`);
  add('정정·보완·검사', W.amend, r => `${clientName(r.clientId)} ${r.title} (${causesOf(r).join(', ')})`);
  add('문의 회신 필요', W.rs.filter(x => x.s.k === 'need'), x => `${clientName(x.r.clientId)} ${x.r.title}`);
  add('보완할 것', W.fix, x => `${x.r ? clientName(x.r.clientId) + ' ' + x.r.title : x.c.name} — ${x.why}`);
  add('휴가·연차', W.leaves, x => `${accountName(x.who) || x.who} ${x.kind} ${x.from}${x.to && x.to !== x.from ? '~' + x.to : ''}`);
  return L.join('\n');
}

/* ---------- 12/09 일정·휴가 달력 (관리 › 일정·휴가) — 담당자별 연차·반차·월차·휴가·외근·교육, 올해 사용 일수 ---------- */
const LEAVE_KINDS = ['연차', '반차(오전)', '반차(오후)', '월차', '휴가', '병가', '경조', '외근', '교육', '기타'];
let calAt = '';
function viewCalendar(){
  const ym = (calAt || today()).slice(0, 7), first = ym + '-01', start = wkMon(first), lastDay = addPeriod(addPeriod(first, 1, 'm'), -1, 'd'), end = addPeriod(wkMon(lastDay), 6, 'd');
  const L = leavesIn(start, end), days = []; for(let d = start; d <= end; d = addPeriod(d, 1, 'd')) days.push(d);
  const cell = d => { const w = new Date(d + 'T00:00:00Z').getUTCDay(), xs = L.filter(x => x.from <= d && (x.to || x.from) >= d && (!(w === 0 || w === 6) || x.from === d));
    return `<div class="cal-d${d.slice(0, 7) !== ym ? ' out' : ''}${d === today() ? ' cal-today' : ''}${w === 0 || w === 6 ? ' we' : ''}"><span class="cal-n">${+d.slice(8)}</span>${xs.map(x => `<button class="cal-lv k-${LEAVE_KINDS.indexOf(x.kind)}" data-lv-edit="${esc(x.id)}" title="${esc((accountName(x.who) || x.who) + ' ' + x.kind + (x.note ? ' — ' + x.note : ''))}">${esc(accountName(x.who) || x.who)} ${esc(x.kind.replace(/\(.*\)/, m => m === '(오전)' ? 'AM' : 'PM'))}</button>`).join('')}</div>`; };
  const yr = ym.slice(0, 4), use = {}; (db.leaves || []).filter(x => x.from.startsWith(yr) && /연차|반차|월차|휴가/.test(x.kind)).forEach(x => { const k = accountName(x.who) || x.who; use[k] = (use[k] || 0) + leaveDays(x); });
  return `<header class="client-head"><div><h2>일정·휴가</h2><p class="client-meta">${esc(ym.replace('-', '년 '))}월 — 담당자별 연차·반차·월차·휴가·외근 (주간 업무일지에도 그 주 것이 보입니다)</p></div>
      <div class="client-act"><button class="ghost" data-cal-go="${esc(addPeriod(first, -1, 'm'))}">‹ 이전 달</button>${ym !== today().slice(0, 7) ? '<button class="ghost" data-cal-go="">이번 달</button>' : ''}<button class="ghost" data-cal-go="${esc(addPeriod(first, 1, 'm'))}">다음 달 ›</button><button class="primary" data-lv-edit="">일정 추가</button></div></header>
    <div class="cal"><div class="cal-h">${['월', '화', '수', '목', '금', '토', '일'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-g">${days.map(cell).join('')}</div></div>
    <section class="items"><div class="sec-head"><h3>${yr}년 사용 일수 <span class="cnt">연차·반차·월차·휴가</span></h3></div>${Object.keys(use).length ? `<table class="grid"><thead><tr><th>담당</th><th class="num">사용(일)</th></tr></thead><tbody>${Object.entries(use).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">아직 없습니다.</p>'}<p class="hint">주말은 빼고 셉니다. 공휴일은 따로 빼지 않으니 공휴일이 낀 기간은 나눠서 넣어 주세요.</p></section>`;
}
function openLeave(x){
  const isNew = !x, v = x || {id:uid(), who:me ? me.id : '', kind:'연차', from:today(), to:'', note:''};
  openDialog({
    title:isNew ? '일정 추가' : '일정 수정',
    body:`<div class="row2"><label>담당<select name="who">${opts(accounts.map(a => [a.id, a.name]), v.who)}</select></label><label>종류<select name="kind">${opts(LEAVE_KINDS, v.kind)}</select></label></div>
      <div class="row2"><label>시작일<input type="date" name="from" required value="${esc(v.from)}"></label><label>끝나는 날 <span class="hint">(하루면 비움)</span><input type="date" name="to" value="${esc(v.to || '')}"></label></div>
      <label>메모<input name="note" value="${esc(v.note || '')}" placeholder="예: 대체 담당 김○○, 오후 복귀"></label>`,
    onSave(fd){
      const g = k => String(fd.get(k) || '').trim(), from = g('from'), to = g('to');
      if(!from){ toast('시작일을 넣어 주세요.'); return false; }
      if(to && to < from){ toast('끝나는 날이 시작일보다 앞입니다.'); return false; }
      Object.assign(v, {who:g('who'), kind:g('kind'), from, to:to && to !== from ? to : '', note:g('note'), by:me ? me.id : '', at:nowIso(), updatedAt:nowIso()});
      db.leaves = db.leaves || []; if(isNew) db.leaves.push(v); toast('일정을 저장했습니다.');
    },
    onDelete:isNew ? null : () => { if(!confirm('이 일정을 지울까요?')) return false; db.leaves = db.leaves.filter(z => z !== v); }
  });
}
document.addEventListener('click', e => {
  if(!db || e.target.closest('dialog')) return;
  const b = e.target.closest('[data-wk-go],[data-wk-who],[data-wk-skip],[data-wk-memo],[data-wk-copy],[data-wk-print],[data-cal-go],[data-lv-edit]'); if(!b) return;
  const d = b.dataset;
  if('wkGo' in d){ wkAt = d.wkGo; renderView(); }
  else if('wkWho' in d){ wkWho = d.wkWho; renderView(); window.scrollTo(0, 0); }
  else if('wkSkip' in d){ db.wkFix = db.wkFix || {}; db.wkFix[d.wkSkip] = {how:'skip', at:nowIso(), by:me ? me.id : ''}; commit(); }
  else if('wkMemo' in d){ const [wk, who] = d.wkMemo.split('|'), t = $('#wkMemo'), v = t ? t.value.trim() : '', W = (db.weekly = db.weekly || {})[wk] = (db.weekly[wk] || {}), stamp = {at:nowIso(), by:me ? me.id : ''};
    if(who){ W.memos = W.memos || {}; W.memos[who] = {memo:v, ...stamp}; } else Object.assign(W, {memo:v, ...stamp}); commit(); toast(who ? '업무일지를 저장했습니다.' : '메모를 저장했습니다.'); }
  else if('wkCopy' in d){ const txt = wkText(wkMon(wkAt || today()), wkWhoNow()); (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('주간 업무일지를 복사했습니다(메일 본문에 붙여 넣기).'), () => { prompt('복사해서 쓰세요', txt); }); }
  else if('wkPrint' in d) window.print();
  else if('calGo' in d){ calAt = d.calGo; renderView(); }
  else if('lvEdit' in d) openLeave(d.lvEdit ? (db.leaves || []).find(x => x.id === d.lvEdit) : null);
});
