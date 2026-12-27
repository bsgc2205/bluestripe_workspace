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
  try{ const j = await syncPost(cfg, {op:'runstat', pc:pcId(), name:me ? me.name : '', label:pcLabel(), stat:{...runStat, ver:{ok:APP_VER}}}); /* 12/28: 판 표시 */ if(!j.ok && /알 수 없는 요청/.test(j.error || '')) rsUnsupported = true; }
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
    ${pcs.map(([id, p]) => `<tr${id === pcId() ? ' class="me-row"' : ''}><td>${esc(p.name || '')}${id === pcId() ? ' <span class="tag">이 PC</span>' : ''}<div class="hint">${esc(p.label || '')}${p.stat && p.stat.ver && p.stat.ver.ok ? ` · 판 ${esc(p.stat.ver.ok)}${p.stat.ver.ok < APP_VER ? ' (예전 판)' : ''}` : ''}</div></td>${Object.keys(RUN_KEYS).map(k => `<td>${cell((p.stat || {})[k])}</td>`).join('')}<td class="hint">${esc(ago(p.at))}</td></tr>`).join('')}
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
    : me1 ? '<b>이 PC</b>' : `<b>${esc(p ? p.name || '' : '')}</b> <span class="hint">${esc(p ? p.label || '' : '')}${p && p.at ? ` · 마지막 소식 ${esc(ago(p.at))}` : ' · 소식 없음'}${p && p.stat && p.stat.ver && p.stat.ver.ok ? ` · 판 ${esc(p.stat.ver.ok)}${p.stat.ver.ok < APP_VER ? ' <b class="bad">(예전 판 — 그 PC에서 Ctrl+F5)</b>' : ''}` : ''}</span>`;
  const st = !a || me1 ? '이 PC가 자동 처리합니다.' : take ? '<b class="bad">지정 PC 소식이 70분 넘게 없어 이 PC가 대신 자동 처리 중</b>' : '이 PC는 메일 목록만 새로 받고, 자동 처리는 지정 PC가 합니다(버튼을 직접 누르면 이 PC에서 실행).';
  const rf = (typeof routeFixHTML === 'function' ? routeFixHTML() : '') + (typeof certFixHTML === 'function' ? certFixHTML() : '');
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

/* ---------- 주간 업무일지 (관리 › 주간 업무일지) — 12/20 W1~W3 개편 ----------
   기준: 그 주(한국시간 월 00시 ~ 다음 월 00시 직전)에 '누가 무엇을 처리했는가'. 담당자로 지정돼 있다는 사실만으로는 넣지 않는다.
   처리 = 직원이 보낸 메일(회신·필증 전달·내역서·전달), 직원 손 이력(접수·수정·정정·종결 등). 시스템 자동 처리(자동 접수·UNI-PASS 수리·자동 완료)는
   그때 담당자의 '관리 건'으로 따로 표시하고 직접 처리로 세지 않는다. 같은 사람·같은 주·같은 사건은 한 줄. 보고 메모는 사건마다 선택(db.weekly[주].caseMemos[계정][기록]). */
let wkAt = '', wkWho = null, wkMore = {}, wkEdit = '', wkOnlyMemo = false;   // wkWho: null = 처음(직원은 자기, 관리자는 전체), '' = 전체
function wkMon(iso){ return weekKey(iso || today()); }
const wkDay = d => (typeof kst === 'function' && /Z$|[+-]\d\d:\d\d$/.test(String(d || '')) ? kst(d) : String(d || '')).slice(0, 10);   // 한국시간 날짜
function wkIn(d, a, b){ d = wkDay(d); return !!d && d >= a && d <= b; }
function leaveDays(x){ if(/반차|반일/.test(x.kind)) return 0.5; let n = 0, d = x.from; while(d && d <= (x.to || x.from) && n < 400){ const w = new Date(d + 'T00:00:00Z').getUTCDay(); if(w && w !== 6) n++; d = addPeriod(d, 1, 'd'); } return n; }
function leavesIn(a, b){ return (db.leaves || []).filter(x => x.from <= b && (x.to || x.from) >= a).sort((x, y) => x.from.localeCompare(y.from)); }
/* ---------- W3 직원 식별: 검증된 업무 메일 → 등록 별칭 → 유일한 표시명 → (공용 주소면) 본문 첫머리의 유일한 직원 이름 ----------
   설정은 계정 관리 '업무 메일·별칭'(db.settings.staffMail[계정] = 'a@x, 별칭'), 공용 주소 앞부분은 db.settings.sharedMail. 받는 사람·참조만 된 직원은 세지 않는다. */
const SHARED_DEF = ['customs', 'bsgc', 'info', 'admin', 'office', 'noreply', 'no-reply'];
let staffCfgMemo = {k:null, v:null};
function staffCfg(){
  const sm = (db && db.settings.staffMail) || {}, sh = (db && db.settings.sharedMail) || '', k = JSON.stringify([sm, sh, accounts.map(a => a.id + ':' + a.name)]);
  if(staffCfgMemo.k === k) return staffCfgMemo.v;
  const email = new Map(), alias = new Map(), add = (m, key, id) => { if(!key) return; m.set(key, m.has(key) && m.get(key) !== id ? '!' : id); };   // '!' = 둘 이상(동명·중복) → 판정 안 함
  accounts.forEach(a => {
    String(sm[a.id] || '').split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean).forEach(x => x.includes('@') ? add(email, x, a.id) : add(alias, x, a.id));
    add(alias, String(a.id).toLowerCase(), a.id);
  });
  const shared = new Set([...SHARED_DEF, ...String(sh).split(/[,;\s]+/).map(x => x.trim().toLowerCase().split('@')[0]).filter(Boolean)]);
  staffCfgMemo = {k, v:{email, alias, shared}}; mailStaffMemo.clear(); return staffCfgMemo.v;
}
const mailStaffMemo = new Map();
function splitAddr(s){ s = String(s || ''); const em = (s.match(/[^\s<>"',;]+@[^\s<>"',;]+/) || [''])[0].toLowerCase(), nm = s.replace(/<[^>]*>/g, '').replace(em, '').replace(/["']/g, '').trim(); return {em, nm}; }
let mcById = {src:null, n:-1, map:new Map()};
function mailById(id){ if(typeof mailCache === 'undefined' || !mailCache) return null; if(mcById.src !== mailCache || mcById.n !== mailCache.length) mcById = {src:mailCache, n:mailCache.length, map:new Map(mailCache.map(x => [x.id, x]))}; return mcById.map.get(id) || null; }
/* 메일의 실제 발신자(전달 메일이면 원발신자가 아니라 보낸 직원) — 색인 원본(60일) → 기록에 남긴 sender → 기록의 from */
function mailActual(m){
  const src = m && m.id ? mailById(m.id) : null;
  if(src) return {em:String(src.from || '').toLowerCase(), nm:String(src.fromName || '').trim(), body:String(src.snippet || ''), fwd:!!src.fwdFrom};
  const x = splitAddr(m.sender || m.from); return {em:x.em, nm:x.nm, body:'', fwd:!!m.sender};
}
function staffIdent(m){
  const a = mailActual(m); if(!a.em || !isOwn(a.em)) return {id:'', how:'외부'};
  const cfg = staffCfg(), k = (m.id || '') + '|' + a.em + '|' + a.nm; if(mailStaffMemo.has(k)) return mailStaffMemo.get(k);
  const local = a.em.split('@')[0], uniq = xs => { const s = [...new Set(xs)]; return s.length === 1 ? s[0] : ''; };
  let v = null;
  const e = cfg.email.get(a.em); if(e && e !== '!') v = {id:e, how:'업무 메일'};
  if(!v){ const x = cfg.alias.get(local); if(x && x !== '!') v = {id:x, how:'별칭'}; }
  if(!v && a.nm){ const id = uniq(accounts.filter(x => x.name && (a.nm === x.name || a.nm.includes(x.name))).map(x => x.id)); if(id) v = {id, how:'표시 이름'}; }
  if(!v && a.body && (cfg.shared.has(local) || !cfg.alias.has(local))){ const head = a.body.slice(0, 300), id = uniq(accounts.filter(x => x.name && x.name.length >= 2 && head.includes(x.name)).map(x => x.id)); if(id) v = {id, how:'본문 이름'}; }
  v = v || {id:'', how:cfg.shared.has(local) ? '공용 주소' : '미등록 주소', em:a.em, nm:a.nm};
  mailStaffMemo.set(k, v); return v;
}
function mailStaff(m){ return staffIdent(m).id; }
/* 기존 판정(12/09: 이름 포함 또는 아이디 = 주소 앞부분) — 진단의 '수정 전' 비교용 */
function staffAccountOld(m){ const nm = String(m.fromName || '').replace(/["']/g, '').trim(), local = String(m.from || '').split('@')[0].toLowerCase(); const a = accounts.find(x => (nm && x.name && (nm.includes(x.name) || x.name.includes(nm))) || x.id.toLowerCase() === local); return a ? a.id : ''; }
staffAccount = m => staffIdent({id:m.id, sender:m.fromName ? `${m.fromName} <${m.from}>` : m.from, from:m.from}).id;   // 자동 접수 담당 지정도 같은 규칙
function recStaff(r){
  if(r.assignee && accounts.some(a => a.id === r.assignee)) return r.assignee;
  const own = (r.mails || []).filter(m => isOwn(mailActual(m).em)).sort((x, y) => String(x.date) < String(y.date) ? 1 : -1);
  for(const m of own){ const a = mailStaff(m); if(a) return a; }
  return '';
}
/* 담당자를 비워 둔 진행 중 기록에 회신한 직원을 자동으로 붙임(근거: 그 직원이 보낸 메일). 사람이 고른 담당자는 바꾸지 않음 */
function autoAssignStaff(r){
  if(r.assignee || r.status === '완료') return false;
  const own = (r.mails || []).filter(m => isOwn(mailActual(m).em)).sort((x, y) => String(x.date) < String(y.date) ? 1 : -1);
  for(const m of own){ const a = mailStaff(m); if(a){ r.assignee = a; r.assigneeBy = 'mail'; addHist(r, `담당자 자동: ${accountName(a)} (회신 메일 ${String(m.date || '').slice(0, 10)})`); r.updatedAt = nowIso(); return true; } }
  return false;
}
/* ---------- W1 그 주 처리 내역 ---------- */
const AUTO_HIST = /자동|UNI-PASS|메일 \d+통 연결|불러오기|수집|규칙|동시 수정|합침|합치|병합|AI|색인|되돌림|근거가 없어짐/;
function histAuto(h){ return !!h.auto || !h.by || !accounts.some(a => a.id === h.by) || AUTO_HIST.test(h.text || ''); }
function histKind(t){
  t = String(t || '');
  return /^기록 생성/.test(t) ? '접수' : /→\s*완료|완료 처리|업무 완료/.test(t) ? '종결' : /필증.*전달|결과\(필증\)/.test(t) ? '필증 전달'
    : /정정|보완|causes|원인/.test(t) ? '정정·보완' : /기한 처리/.test(t) ? '기한 처리' : /단계|체크/.test(t) ? '진행' : /메일.*(붙|연결)/.test(t) ? '메일 연결' : '수정';
}
function wkEvents(r, a, b){
  const ev = [], put = (who, kind, at, auto) => ev.push({who, kind, at:wkDay(at), auto:!!auto});
  (r.mails || []).forEach(m => {
    if(!wkIn(m.date, a, b)) return;
    const act = mailActual(m); if(!isOwn(act.em)) return;
    const si = staffIdent(m), cm = typeof certMail === 'function' ? certMail(Object.assign({}, m, act.fwd ? {} : {from:act.em})) : null;
    const kind = cm && cm.byFile ? '필증 전달' : typeof expStmtMail === 'function' && EXP_STMT_RE.test(m.subject || '') ? '내역서' : act.fwd ? '메일 전달' : '회신';
    put(si.id || '?', kind, m.date, false);
  });
  (r.history || []).forEach(h => { if(wkIn(h.at, a, b) && !histAuto(h)) put(h.by, histKind(h.text), h.at, false); });
  const mgr = (r.autoDone && r.autoDone.assignee) || r.assignee || '', st = r.stage || {};
  if(wkIn(r.startDate, a, b)){ if(r.createdBy === 'auto') put(mgr, '자동 접수', r.startDate, true); else if(accounts.some(x => x.id === r.createdBy) && !ev.some(x => x.who === r.createdBy && x.kind === '접수')) put(r.createdBy, '접수', r.startDate, false); }
  if(r.status === '완료' && r.autoDone && wkIn(r.date || r.autoDone.at, a, b)) put(mgr, '자동 완료', r.date || r.autoDone.at, true);
  [['accept', '수리'], ['customs', isExp(r) ? '선적' : '수리']].forEach(([k, t]) => { if(wkIn(st[k], a, b) && /UNI-PASS/.test(st[k + 'By'] || '')) put(mgr, t, st[k], true); });
  return ev;
}
function wkState(r){
  if(r.status === '완료') return '완료' + (r.autoDone ? ' (자동)' : '');
  if(r.status === '보류') return '보류';
  const x = isExp(r) && typeof exportState === 'function' ? exportState(r) : isImp(r) && typeof importState === 'function' ? importState(r) : null;
  const rs = !x && typeof replyState === 'function' ? replyState(r) : null;
  return (x && x.t) || (rs ? (rs.k === 'need' ? '회신 필요' : '회신 완료 · 추가 질의 대기') : '') || r.status;
}
const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '';
function wkRows(a, who){
  const b = addPeriod(a, 6, 'd'), per = {}, unk = [];
  db.records.forEach(r => {
    const ev = wkEvents(r, a, b); if(!ev.length) return;
    const by = {}; ev.forEach(e => { if(e.who === '?'){ unk.push({r, e}); return; } if(!e.who) return; (by[e.who] = by[e.who] || []).push(e); });
    Object.entries(by).forEach(([w, es]) => {
      if(who && w !== who) return;
      const direct = es.filter(e => !e.auto), use = (direct.length ? direct : es).slice().sort((x, y) => x.at < y.at ? -1 : x.at > y.at ? 1 : 0), ds = use.map(e => e.at).filter(Boolean).sort();
      const kinds = [...new Set(use.map(e => e.kind))], cnt = {}; use.forEach(e => { cnt[e.kind] = (cnt[e.kind] || 0) + 1; });
      (per[w] = per[w] || []).push({r, managed:!direct.length, from:ds[0] || '', to:ds[ds.length - 1] || '', kinds:kinds.map(k => cnt[k] > 1 && /회신|전달/.test(k) ? `${k} ${cnt[k]}` : k)});
    });
  });
  Object.values(per).forEach(xs => xs.sort((x, y) => (x.managed - y.managed) || (x.from < y.from ? -1 : x.from > y.from ? 1 : 0)));
  return {a, b, per, unk};
}
/* 12/20 P2 운영 지표 — 주간 집계(전체)에 붙임. 기록·이력만으로 코드가 셈(AI 호출 없음).
   접수: 그 주 접수일 · 자동 = createdBy 'auto'   종결: 그 주 완료일 · 자동 = autoDone
   수동 처리: 그 주 직원 이력(자동 처리 이력·기록 생성 제외)   오종결: 자동 완료를 되돌린 건(근거 없어짐·단계 취소·사람이 완료 → 다른 상태로)
   재개: 자동 종결 뒤 추가 질의·취하 메일로 다시 진행   누락: 지금 '누락 대조'에 남은 건(주와 무관한 현재 값) */
const OPS_OOPS = /^자동 완료 취소|^자동 완료 되돌림/, OPS_REOPEN = /^다시 진행: 자동 종결|^완료 뒤 신고 취하/;
function wkOps(a){
  const b = addPeriod(a, 6, 'd'), inW = x => wkIn(x, a, b), O = {recv:0, recvAuto:0, done:0, doneAuto:0, manual:0, manualRec:0, oops:0, reopen:0, oopsList:[]};
  db.records.forEach(r => {
    if(inW(r.startDate)){ O.recv++; if(r.createdBy === 'auto') O.recvAuto++; }
    if(r.status === '완료' && inW(r.date)){ O.done++; if(r.autoDone) O.doneAuto++; }
    const hs = r.history || []; let man = 0, oops = false, re = false;
    hs.forEach((h, i) => {
      if(!inW(h.at)) return;
      const t = String(h.text || '');
      if(!histAuto(h) && !/^기록 생성/.test(t)) man++;
      if(OPS_OOPS.test(t)) oops = true;
      else if(/^상태 완료 →/.test(t) && (r.autoDoneUndo || hs.slice(0, i).some(x => /^자동 완료:/.test(x.text || '')))) oops = true;
      if(OPS_REOPEN.test(t)) re = true;
    });
    O.manual += man; if(man) O.manualRec++;
    if(oops){ O.oops++; O.oopsList.push(r); } if(re) O.reopen++;
  });
  return O;
}
function wkOpsNow(){ const rows = typeof reconRows === 'function' ? reconRows() : []; const un = rows.filter(x => /^등록되지 않은 신고/.test(x.t1 || '')).length; return {miss:rows.length, unreg:un, noev:rows.length - un}; }
const pctOf = (x, n) => n ? `${x}/${n} (${Math.round(x * 100 / n)}%)` : '—';
function wkOpsHTML(a){
  const T = wkOps(a), L = wkOps(addPeriod(a, -7, 'd')), N = wkOpsNow(), row = (k, t, l, h) => `<tr><td>${k}${h ? ` <span class="hint">${h}</span>` : ''}</td><td class="num">${t}</td><td class="num">${l}</td></tr>`;
  return `<table class="grid"><thead><tr><th>지표</th><th class="num">이번 주</th><th class="num">지난주</th></tr></thead><tbody>
    ${row('자동 접수율', pctOf(T.recvAuto, T.recv), pctOf(L.recvAuto, L.recv), '자동 접수 / 전체 접수')}
    ${row('자동 종결률', pctOf(T.doneAuto, T.done), pctOf(L.doneAuto, L.done), '자동 완료 / 전체 완료')}
    ${row('수동 확인·처리', `${T.manual}회 · ${T.manualRec}건`, `${L.manual}회 · ${L.manualRec}건`, '직원이 직접 남긴 이력(자동 처리 제외)')}
    ${row('오종결', T.oops, L.oops, '자동 완료를 되돌린 건')}
    ${row('자동 종결 뒤 재개', T.reopen, L.reopen, '추가 질의·취하 메일로 다시 진행')}
    ${row('누락 의심 (현재)', N.miss, '', `등록되지 않은 신고 ${N.unreg} · 근거 없이 완료 ${N.noev} — 확인함 › 누락 대조`)}
  </tbody></table>${T.oopsList.length ? `<p class="hint">이번 주 오종결: ${T.oopsList.slice(0, 8).map(r => `<button class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.caseNo || r.title)}</button>`).join(', ')}</p>` : ''}`;
}
function wkOpsText(a){ const T = wkOps(a), N = wkOpsNow(); return ['', '■ 운영 지표', `- 자동 접수율 ${pctOf(T.recvAuto, T.recv)} · 자동 종결률 ${pctOf(T.doneAuto, T.done)}`, `- 수동 확인·처리 ${T.manual}회(${T.manualRec}건) · 오종결 ${T.oops} · 자동 종결 뒤 재개 ${T.reopen} · 누락 의심(현재) ${N.miss}`]; }
let wkMemoCache = {k:'', v:null};
function wkCalc(a, who){ const k = (typeof tickKey === 'function' ? tickKey() : Date.now()) + '|' + a + '|' + who + '|' + accounts.length; if(wkMemoCache.k !== k) wkMemoCache = {k, v:wkRows(a, who)}; return wkMemoCache.v; }
function caseMemo(wk, acc, rid){ return ((((db.weekly || {})[wk] || {}).caseMemos || {})[acc] || {})[rid] || null; }
/* 이 담당자 업무인가(보완할 것 목록용): 담당자로 붙었거나, 그 기간에 처리한 기록 */
function wkMine(r, who, a, b){ if(!who) return true; if(recStaff(r) === who) return true; return wkEvents(r, a, b).some(e => e.who === who); }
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
function wkWhoNow(){ if(wkWho === null) wkWho = me && accounts.some(a => a.id === me.id) && !isAdmin() ? me.id : ''; return wkWho; }   // 직원은 본인, 관리자는 전체로 시작(누구나 다른 사람도 볼 수 있음)
const WK_PAGE = 20;
function wkCanEdit(who){ return !!me && (me.id === who || isAdmin()); }
function wkRowsFor(R, who, wk){ const xs = R.per[who] || []; return wkOnlyMemo ? xs.filter(x => caseMemo(wk, who, x.r.id) || clientRep(wk, who, x.r.clientId || '-')) : xs; }
function wkTable(wk, who, xs, forText, mk){
  mk = mk || who;
  const lim = wkMore[mk] === 'all' ? 1e9 : (wkMore[mk] || WK_PAGE), can = wkCanEdit(who), dir = xs.filter(x => !x.managed).length;
  const tr = (x, i) => {
    const r = x.r, m = caseMemo(wk, who, r.id), hide = i >= lim ? ' wk-x' : '', ed = wkEdit === r.id + '|' + who;
    const dt = x.from === x.to ? md(x.from) : `${md(x.from)}~${x.to.slice(5, 7) === x.from.slice(5, 7) ? +x.to.slice(8, 10) : md(x.to)}`;
    return `${i === dir && dir < xs.length ? `<tr class="wk-sep${hide}"><td colspan="7">관리 건 — 시스템이 자동 처리(자동 접수·UNI-PASS 수리·자동 완료), 직접 처리 수에 넣지 않음</td></tr>` : ''}
      <tr class="${x.managed ? 'wk-mg' : ''}${hide}"><td>${esc(dt)}</td><td>${esc(clientName(r.clientId))}</td><td><span class="linkish" data-edit-rec="${esc(r.id)}">${esc(r.caseNo || '-')}</span></td><td>${esc(r.type || '')}</td>
        <td>${x.managed ? '<span class="hint">(자동)</span> ' : ''}${esc(x.kinds.join(' · '))}</td><td>${esc(wkState(r))}</td>
        <td>${m ? '' : can && !ed ? `<button class="mini wk-ctl" data-wk-cm="${esc(r.id)}|${esc(who)}">보고 추가</button>` : ''}</td></tr>
      ${ed ? `<tr class="wk-memo wk-ctl"><td></td><td colspan="6"><textarea id="wkCm" rows="3" placeholder="회의에 보고할 내용 (예: 성분표 재요청, 12/21 확인 예정)">${esc(m ? m.text : '')}</textarea><div class="btn-row"><button class="mini strong" data-wk-cm-save="${esc(r.id)}|${esc(who)}|${esc(m ? m.upd || m.at : '')}">저장</button><button class="mini" data-wk-cm-cancel>취소</button></div></td></tr>`
        : m ? `<tr class="wk-memo${hide}"><td></td><td colspan="6"><span class="wk-mlab">보고</span> <span class="pre">${esc(m.text)}</span> <span class="hint">${esc(accountName(m.by) || '')} ${esc(String(m.upd || m.at || '').slice(5, 16).replace('T', ' '))}</span>${can ? ` <span class="btn-row wk-ctl"><button class="mini" data-wk-cm="${esc(r.id)}|${esc(who)}">수정</button><button class="mini ghosty" data-wk-cm-del="${esc(r.id)}|${esc(who)}">삭제</button></span>` : ''}</td></tr>` : ''}`;
  };
  if(!xs.length) return `<p class="empty">${wkOnlyMemo ? '보고를 쓴 건이 없습니다.' : '해당 주 처리 내역 없음'}</p>`;
  const rest = xs.length - Math.min(lim, xs.length);
  return `<table class="grid wk-tbl"><thead><tr><th>처리일</th><th>업체</th><th>사건번호</th><th>업무</th><th>이번 주 처리</th><th>현재 상태</th><th>추가 보고</th></tr></thead><tbody>${xs.map(tr).join('')}</tbody></table>
    ${rest > 0 ? `<p class="wk-ctl"><button class="mini" data-wk-more="${esc(mk)}">${WK_PAGE}건 더 보기 (남은 ${rest}건)</button> <button class="mini" data-wk-more="${esc(mk)}|all">모두 보기</button></p>` : ''}`;
}
function wkPersonHead(R, who, wk){ const xs = R.per[who] || [], d = xs.filter(x => !x.managed).length, mg = xs.length - d, cs = [...new Set(xs.map(x => x.r.clientId || '-'))], rp = cs.filter(c => clientRep(wk, who, c)).length, mm = xs.filter(x => caseMemo(wk, who, x.r.id)).length;
  return `업체 ${cs.length}곳 · 직접 처리 ${d}건${mg ? ` · 관리 건 ${mg}건` : ''}${rp ? ` · 업체 보고 ${rp}곳` : ''}${mm ? ` · 건별 보고 ${mm}건` : ''}`; }
/* ---------- 12/20 P2-2 업체별 요약 보고 ----------
   담당자마다 그 주 처리 건을 업체별로 묶고, 업체마다 ① 진행사항(자동 요약을 붙여 넣고 다듬음) ② 특이사항 ③ 추가 진행 이슈를 직접 씀.
   저장: db.weekly[주].clientReps[담당][업체] = {prog, note, issue, by, at, upd, updBy}. 건별 보고(caseMemos)는 그대로 두고 업체 아래 '처리 건'에서 봄.
   인쇄·복사는 업체별 보고만(없으면 자동 요약 한 줄) — 간결하게. 본인(관리자는 모두)만 고침. 다른 PC에서 먼저 고쳤으면 두 내용을 함께 남김 */
let wkRepEdit = '';
const WK_REP_F = [['prog', '진행사항', '이번 주 진행 — ‘자동 요약 붙여넣기’ 뒤 다듬기'], ['note', '특이사항', '정정·검사·지연·업체 요청 등 (없으면 비움)'], ['issue', '추가 진행 이슈', '다음 주 할 일·확인 필요·결정 필요 (없으면 비움)']];
function clientRep(wk, who, cid){ return ((((db.weekly || {})[wk] || {}).clientReps || {})[who] || {})[cid || '-'] || null; }
function wkByClient(xs){
  const m = new Map(); xs.forEach(x => { const k = x.r.clientId || '-'; if(!m.has(k)) m.set(k, []); m.get(k).push(x); });
  const dn = ys => ys.filter(x => !x.managed).length;
  return [...m.entries()].sort((p, q) => dn(q[1]) - dn(p[1]) || q[1].length - p[1].length || String(clientName(p[0]) || '').localeCompare(String(clientName(q[0]) || ''), 'ko'));
}
function wkCaseLabel(r){ return r.caseNo || r.refNo || r.bl || String(r.title || '').slice(0, 24); }
function wkAutoSum(ys){
  const ty = {}, kd = {};
  ys.forEach(x => { const t = x.r.type || '기타', o = ty[t] = ty[t] || {n:0, done:0}; o.n++; if(x.r.status === '완료') o.done++; x.kinds.forEach(k => { const b = k.replace(/\s\d+$/, ''); kd[b] = (kd[b] || 0) + 1; }); });
  const t = Object.entries(ty).map(([k, o]) => `${k} ${o.n}건${o.done ? `(완료 ${o.done})` : ''}`).join(', ');
  const k = Object.entries(kd).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([x, n]) => n > 1 ? `${x} ${n}` : x).join(', ');
  return t + (k ? ` — ${k}` : '');
}
function wkPasteText(ys){ return ys.map(x => `- ${wkCaseLabel(x.r)} ${x.r.type || ''}: ${x.managed ? '(자동) ' : ''}${x.kinds.join('·')} → ${wkState(x.r)}`.replace(/[ \t]+/g, ' ')).join('\n'); }
function wkClientsHTML(wk, who, xs){
  if(!xs.length) return `<p class="empty">${wkOnlyMemo ? '보고를 쓴 건이 없습니다.' : '해당 주 처리 내역 없음'}</p>`;
  const can = wkCanEdit(who);
  return wkByClient(xs).map(([cid, ys]) => {
    const rp = clientRep(wk, who, cid), ed = wkRepEdit === who + '|' + cid, d = ys.filter(x => !x.managed).length, cms = ys.map(x => ({x, m:caseMemo(wk, who, x.r.id)})).filter(y => y.m);
    const name = cid === '-' ? '(업체 없음)' : clientName(cid);
    const view = rp ? `<dl class="wk-rep">${WK_REP_F.filter(([k]) => String(rp[k] || '').trim()).map(([k, l]) => `<dt>${l}</dt><dd class="pre">${esc(rp[k])}</dd>`).join('')}</dl><p class="hint wk-ctl">${esc(accountName(rp.updBy || rp.by) || '')} ${esc(String(rp.upd || rp.at || '').slice(5, 16).replace('T', ' '))}</p>` : '';
    const form = ed ? `<div class="wk-rpf wk-ctl">${WK_REP_F.map(([k, l, ph]) => `<label>${l}<textarea id="wkRp-${k}" rows="${k === 'prog' ? 4 : 2}" placeholder="${esc(ph)}">${esc(rp ? rp[k] || '' : '')}</textarea></label>`).join('')}
        <div class="btn-row"><button class="mini" data-wk-rp-paste="${esc(who)}|${esc(cid)}">자동 요약 붙여넣기</button><button class="mini strong" data-wk-rp-save="${esc(who)}|${esc(cid)}|${esc(rp ? rp.upd || rp.at || '' : '')}">저장</button><button class="mini" data-wk-rp-cancel>취소</button>${rp ? `<button class="mini ghosty" data-wk-rp-del="${esc(who)}|${esc(cid)}">삭제</button>` : ''}</div></div>` : '';
    return `<div class="wk-cli${rp || cms.length ? '' : ' wk-norep'}"><div class="wk-cli-h"><b>${cid === '-' ? esc(name) : `<button class="linkish" data-go="client" data-id="${esc(cid)}">${esc(name)}</button>`}</b> <span class="hint">${d ? `직접 ${d}건` : ''}${d && ys.length - d ? ' · ' : ''}${ys.length - d ? `관리 ${ys.length - d}건` : ''}</span>
        <span class="wk-auto">${esc(wkAutoSum(ys))}</span>${can && !ed ? ` <button class="mini wk-ctl" data-wk-rp="${esc(who)}|${esc(cid)}">${rp ? '보고 수정' : '보고 쓰기'}</button>` : ''}</div>
      ${form || view}
      ${cms.length ? `<ul class="plain wk-cms">${cms.map(({x, m}) => `<li><span class="wk-mlab">건별</span> ${esc(wkCaseLabel(x.r))} — <span class="pre">${esc(m.text)}</span></li>`).join('')}</ul>` : ''}
      <details class="wk-cases no-print"><summary>처리 건 ${ys.length}</summary>${wkTable(wk, who, ys, false, who + '~' + cid)}</details></div>`;
  }).join('');
}
function wkClientsText(wk, who, xs){
  const L = [];
  wkByClient(xs).forEach(([cid, ys]) => {
    const rp = clientRep(wk, who, cid), name = cid === '-' ? '(업체 없음)' : clientName(cid);
    L.push(`▶ ${name} — ${wkAutoSum(ys)}`);
    if(rp) WK_REP_F.forEach(([k, l]) => { const v = String(rp[k] || '').trim(); if(v) L.push(`  [${l}] ${v.replace(/\n/g, '\n    ')}`); });
    ys.forEach(x => { const m = caseMemo(wk, who, x.r.id); if(m) L.push(`  [건별 ${wkCaseLabel(x.r)}] ${m.text.replace(/\n/g, ' ')}`); });
  });
  return L;
}
function viewWeekly(){
  const who = wkWhoNow(), a = wkMon(wkAt || today()), b = addPeriod(a, 6, 'd'), wk = (db.weekly || {})[a] || {}, R = wkCalc(a, who);
  const sec = (t, n, body, cls) => `<section class="items wk-sec${cls ? ' ' + cls : ''}"><div class="sec-head"><h3>${t}${n === '' ? '' : ` <span class="cnt">${n}</span>`}</h3></div>${body}</section>`;
  const chips = [['', '전체'], ...accounts.map(x => [x.id, x.name])].map(([id, n]) => `<button class="chip${id === who ? ' on' : ''}" data-wk-who="${esc(id)}">${esc(n)}</button>`).join('');
  const nav = `<button class="ghost" data-wk-go="${esc(addPeriod(a, -7, 'd'))}">‹ 지난주</button>${a !== wkMon(today()) ? `<button class="ghost" data-wk-go="">이번 주</button>` : ''}<button class="ghost" data-wk-go="${esc(addPeriod(a, 7, 'd'))}"${a >= wkMon(today()) ? ' disabled' : ''}>다음 주 ›</button><button class="ghost" data-wk-copy>본문 복사</button><button class="ghost" data-wk-print>인쇄·PDF</button>`;
  const top = `<header class="client-head"><div><h2>주간 업무일지${who ? ` — ${esc(accountName(who))}` : ''}</h2><p class="client-meta">${esc(a)} (월) ~ ${esc(b)} (일) · 그 주에 실제로 처리한 업무${who ? '' : ' — 사람별'}. 미처리·기한은 오늘 할 일·확인함에서 봅니다.</p></div><div class="client-act">${nav}</div></header>
    <div class="chips wk-ctl" role="group" aria-label="담당자">${chips}${isAdmin() ? `<label class="chip-tg"><input type="checkbox" data-wk-only${wkOnlyMemo ? ' checked' : ''}> 보고 있는 건만</label>` : ''}</div>`;
  if(who){
    const xs = wkRowsFor(R, who, a), old = (wk.memos || {})[who], fix = wkFixList(a, b, who);
    return top + `<p class="wk-line">${esc(wkPersonHead(R, who, a))}</p>${wkClientsHTML(a, who, xs)}
      ${old && old.memo ? sec('주간 메모 (이전 방식)', '', `<p class="pre">${esc(old.memo)}</p>`) : ''}
      ${fix.length ? sec('보완할 것', fix.length, wkFixHTML(fix), 'no-print') : ''}`;
  }
  const ids = accounts.map(x => x.id).filter(id => (R.per[id] || []).length || !wkOnlyMemo), all = new Set(), dset = new Set();
  Object.values(R.per).forEach(xs => xs.forEach(x => { all.add(x.r.id); if(!x.managed) dset.add(x.r.id); }));
  const sumRows = accounts.map(x => { const xs = R.per[x.id] || [], d = xs.filter(y => !y.managed).length; return `<tr><td><button class="linkish" data-wk-who="${esc(x.id)}">${esc(x.name)}</button></td><td class="num">${d}</td><td class="num">${xs.length - d}</td><td class="num">${[...new Set(xs.map(y => y.r.clientId || '-'))].filter(c => clientRep(a, x.id, c)).length}</td></tr>`; }).join('');
  const lv = leavesIn(a, b), items = db.items.filter(i => wkIn(i.createdAt, a, b) || wkIn((i.chg || {}).at, a, b)), newC = db.clients.filter(c => wkIn(c.createdAt, a, b));
  const unkN = R.unk.length, fix = wkFixList(a, b, '');
  return top + `<section class="items wk-sec ${wk.memo ? '' : 'no-print-empty'}"><div class="sec-head"><h3>회의 메모</h3>${wk.at ? `<span class="hint">${esc(String(wk.at).slice(0, 16).replace('T', ' '))} ${esc(accountName(wk.by || ''))}</span>` : ''}</div>
      <textarea id="wkMemo" class="wk-ctl" rows="3" placeholder="회의 결정·공유 사항 (선택)">${esc(wk.memo || '')}</textarea><p class="wk-ctl"><button class="mini" data-wk-memo="${esc(a)}|">메모 저장</button></p>${wk.memo ? `<p class="pre print-only">${esc(wk.memo)}</p>` : ''}</section>
    ${sec('담당자별', accounts.length, `<table class="grid"><thead><tr><th>담당</th><th class="num">직접 처리</th><th class="num">관리 건</th><th class="num">업체 보고</th></tr></thead><tbody>${sumRows}<tr class="wk-tot"><td>전체 (사건 기준, 겹침 없음)</td><td class="num">${dset.size}</td><td class="num">${all.size - dset.size}</td><td></td></tr></tbody></table>${unkN ? `<p class="hint wk-ctl">직원을 알아보지 못한 보낸 메일 ${unkN}통 — 계정 관리 ‘업무 메일·별칭’에 등록하면 다시 셉니다. ${isAdmin() ? '<button class="linkish" data-wk-diag>직원 식별 진단</button>' : ''}</p>` : ''}`)}
    ${sec('운영 지표', '', wkOpsHTML(a), 'wk-ops')}
    ${ids.map(id => { const xs = wkRowsFor(R, id, a); return `<section class="items wk-sec wk-person${xs.length ? '' : ' no-print'}"><div class="sec-head"><h3>${esc(accountName(id))} <span class="cnt">${esc(wkPersonHead(R, id, a))}</span></h3></div>${wkClientsHTML(a, id, xs)}</section>`; }).join('')}
    ${sec('휴가·연차', lv.length, (lv.length ? `<ul class="plain">${lv.map(x => `<li><b>${esc(accountName(x.who) || x.who)}</b> ${esc(lvLabel(x.kind))} ${esc(x.from.slice(5))}${x.to && x.to !== x.from ? '~' + esc(x.to.slice(5)) : ''}</li>`).join('')}</ul>` : '<p class="empty">없음</p>'), 'wk-all')}
    ${items.length + newC.length ? sec('품목·업체 변경', items.length + newC.length, `<ul class="plain">${[...newC.map(c => `<li>새 업체 ${esc(c.name)}</li>`), ...items.map(i => `<li>${(i.chg && wkIn(i.chg.at, a, b)) ? '품목 변경' : '새 품목'} ${esc(clientName(i.clientId))} · ${esc(i.name)}</li>`)].join('')}</ul>`) : ''}
    ${fix.length ? sec('보완할 것', fix.length, wkFixHTML(fix), 'no-print') : ''}
    ${isAdmin() ? `<details class="wk-diag no-print"${wkDiagOpen ? ' open' : ''}><summary>직원 식별 진단 (이 주, 관리자)</summary>${wkDiagOpen ? wkDiagHTML(a) : ''}</details>` : ''}`;
}
let wkDiagOpen = false;
function wkFixHTML(fix){ return `<ul class="plain wk-fix">${fix.map(x => `<li>${x.r ? `<button class="linkish" data-edit-rec="${esc(x.r.id)}">${esc(x.r.caseNo || '')} ${esc(clientName(x.r.clientId))} · ${esc(x.r.title)}</button>` : `<button class="linkish" data-go="client" data-id="${esc(x.c.id)}">${esc(x.c.name)}</button>`} <span class="hint">${esc(x.why)}</span> <span class="btn-row">${x.act}<button class="mini ghosty" data-wk-skip="${esc(x.key)}">해당 없음</button></span></li>`).join('')}</ul><p class="hint">최근 4주 기록 기준. 반영하면 다음에 저절로 빠지고, ‘해당 없음’은 이력이 남습니다.</p>`; }
/* W3 진단: 그 주 색인 메일(최근 60일) 중 우리 쪽이 보낸 메일 → 직원 식별(새 규칙·기존 규칙) → 기록 연결 → 사건 수 */
function wkDiagData(a){
  const b = addPeriod(a, 6, 'd'), ms = (typeof mailCache !== 'undefined' && mailCache ? mailCache : []).filter(m => wkIn(m.date, a, b) && isOwn(m.from));
  const per = {}, unk = {}, P = id => per[id] = per[id] || {neu:0, old:0, linked:0, how:{}};
  ms.forEach(m => {
    const n = staffIdent({id:m.id}), o = staffAccountOld(m), linked = typeof mailRecord === 'function' && !!mailRecord(m);
    if(n.id){ const x = P(n.id); x.neu++; x.how[n.how] = (x.how[n.how] || 0) + 1; if(linked) x.linked++; }
    else { const k = `${m.from}${m.fromName ? ' (' + m.fromName + ')' : ''}`; unk[k] = unk[k] || {n:0, how:n.how, linked:0}; unk[k].n++; if(linked) unk[k].linked++; }
    if(o) P(o).old++;
  });
  const R = wkRows(a, ''), cases = {}; Object.entries(R.per).forEach(([id, xs]) => { cases[id] = xs.filter(x => !x.managed).length; });
  return {a, b, total:ms.length, ok:ms.length - Object.values(unk).reduce((s, x) => s + x.n, 0), per, unk, cases, covered:!!ms.length || a >= addPeriod(today(), -56, 'd')};
}
function wkDiagHTML(a){
  const D = wkDiagData(a);
  if(!D.covered) return '<p class="empty">이 주는 메일 색인(최근 60일) 밖이라 확인할 수 없습니다 — 미검증.</p>';
  return `<p class="hint">${esc(D.a)} ~ ${esc(D.b)} · 우리 쪽이 보낸 메일(customs@가 받거나 참조된 것) ${D.total}통 중 직원 식별 ${D.ok}통, 실패 ${D.total - D.ok}통. 메일 수와 사건 수는 따로 셉니다.</p>
    <table class="grid"><thead><tr><th>직원</th><th class="num">보낸 메일(새 규칙)</th><th class="num">기존 규칙</th><th class="num">기록에 연결</th><th>식별 근거</th><th class="num">직접 처리 사건</th></tr></thead><tbody>
    ${accounts.map(x => { const p = D.per[x.id] || {neu:0, old:0, linked:0, how:{}}; return `<tr><td>${esc(x.name)} <span class="hint">${esc(x.id)}</span></td><td class="num">${p.neu}</td><td class="num">${p.old}</td><td class="num">${p.linked}</td><td class="hint">${esc(Object.entries(p.how).map(([k, v]) => `${k} ${v}`).join(', '))}</td><td class="num">${D.cases[x.id] || 0}</td></tr>`; }).join('')}</tbody></table>
    ${Object.keys(D.unk).length ? `<h4 class="sub">알아보지 못한 보낸 주소</h4><table class="grid"><thead><tr><th>주소(표시 이름)</th><th class="num">메일</th><th class="num">기록 연결</th><th>까닭</th></tr></thead><tbody>${Object.entries(D.unk).sort((x, y) => y[1].n - x[1].n).slice(0, 15).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.n}</td><td class="num">${v.linked}</td><td class="hint">${esc(v.how)}</td></tr>`).join('')}</tbody></table>
      <p class="hint">공용 주소(customs@ 등)로 보낸 메일은 표시 이름이나 본문 첫머리의 직원 이름이 하나일 때만 그 직원으로 셉니다. 직원 개인 주소는 계정 관리 ‘업무 메일·별칭’에 넣으면 됩니다.</p>` : ''}`;
}
function wkText(a, who){
  const R = wkRows(a, who), wk = (db.weekly || {})[a] || {}, b = addPeriod(a, 6, 'd'), L = [`[주간 업무일지${who ? ' — ' + accountName(who) : ''}] ${a} ~ ${b}`];
  const one = id => { const xs = wkRowsFor(R, id, a); L.push('', `■ ${accountName(id)} — ${wkPersonHead(R, id, a)}`); if(!xs.length){ L.push('해당 주 처리 내역 없음'); return; }
    L.push(...wkClientsText(a, id, xs)); };   // 12/20 P2-2: 업체별 보고(없으면 자동 요약 한 줄)
  if(who) one(who);
  else { if(wk.memo) L.push('', '■ 회의 메모', wk.memo); L.push(...wkOpsText(a)); accounts.forEach(x => { if((R.per[x.id] || []).length) one(x.id); }); }
  return L.join('\n');
}

/* ---------- 일정·휴가 달력 (관리 › 일정·휴가) — 12/20 W4: 날짜를 눌러 본인 일정 등록 ----------
   한 탭에서 일정과 휴가를 함께 보고 '휴가만' 필터로 휴가를 본다(같은 db.leaves[]). 날짜 칸을 누르면 로그인한 사람·그 날짜로 등록 창,
   기존 일정 표시를 누르면 그 건만 연다. 직원은 본인 것만 등록·수정·삭제, 관리자는 모두. 공용 달력에는 이름·유형만(메모는 창 안에서만). */
const LEAVE_KINDS = ['연차', '반차(오전)', '반차(오후)', '월차', '휴가', '병가', '경조', '외근', '교육', '기타'];
const LEAVE_RE = /연차|반차|월차|휴가|병가|경조/;
const lvLabel = k => k === '반차(오전)' ? '오전 반차' : k === '반차(오후)' ? '오후 반차' : k;
const lvHalf = k => k === '반차(오전)' ? 'am' : k === '반차(오후)' ? 'pm' : '';
let calAt = '', calSel = '', calOnlyLeave = false;
function viewCalendar(){
  const ym = (calAt || today()).slice(0, 7), first = ym + '-01', start = wkMon(first), lastDay = addPeriod(addPeriod(first, 1, 'm'), -1, 'd'), end = addPeriod(wkMon(lastDay), 6, 'd');
  const L = leavesIn(start, end).filter(x => !calOnlyLeave || LEAVE_RE.test(x.kind)), days = []; for(let d = start; d <= end; d = addPeriod(d, 1, 'd')) days.push(d);
  const cell = d => { const w = new Date(d + 'T00:00:00Z').getUTCDay(), xs = L.filter(x => x.from <= d && (x.to || x.from) >= d && (!(w === 0 || w === 6) || x.from === d));
    return `<div class="cal-d${d.slice(0, 7) !== ym ? ' out' : ''}${d === today() ? ' cal-today' : ''}${d === calSel ? ' cal-sel' : ''}${w === 0 || w === 6 ? ' we' : ''}" data-cal-day="${esc(d)}" role="button" tabindex="0" aria-label="${esc(d)} 일정 추가"><span class="cal-n">${+d.slice(8)}</span>${xs.map(x => `<button class="cal-lv k-${LEAVE_KINDS.indexOf(x.kind)}${me && x.who === me.id ? ' mine' : ''}" data-lv-edit="${esc(x.id)}" title="${esc((accountName(x.who) || x.who) + ' · ' + lvLabel(x.kind))}">${esc(accountName(x.who) || x.who)} · ${esc(lvLabel(x.kind))}</button>`).join('')}</div>`; };
  const yr = ym.slice(0, 4), use = {}; (db.leaves || []).filter(x => x.from.startsWith(yr) && /연차|반차|월차|휴가/.test(x.kind)).forEach(x => { const k = accountName(x.who) || x.who; use[k] = (use[k] || 0) + leaveDays(x); });
  return `<header class="client-head"><div><h2>일정·휴가</h2><p class="client-meta">${esc(ym.replace('-', '년 '))}월 — 날짜를 누르면 내 일정(연차·반차·외근 등)을 넣습니다. 이름을 누르면 그 일정만 엽니다.</p></div>
      <div class="client-act"><button class="ghost" data-cal-go="${esc(addPeriod(first, -1, 'm'))}">‹ 이전 달</button>${ym !== today().slice(0, 7) ? '<button class="ghost" data-cal-go="">이번 달</button>' : ''}<button class="ghost" data-cal-go="${esc(addPeriod(first, 1, 'm'))}">다음 달 ›</button></div></header>
    <div class="chips" role="group" aria-label="보기"><button class="chip${calOnlyLeave ? '' : ' on'}" data-cal-f="">일정 전체</button><button class="chip${calOnlyLeave ? ' on' : ''}" data-cal-f="leave">휴가만</button></div>
    <div class="cal"><div class="cal-h">${['월', '화', '수', '목', '금', '토', '일'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-g">${days.map(cell).join('')}</div></div>
    <section class="items"><div class="sec-head"><h3>${yr}년 사용 일수 <span class="cnt">연차·반차·월차·휴가</span></h3></div>${Object.keys(use).length ? `<table class="grid"><thead><tr><th>담당</th><th class="num">사용(일)</th></tr></thead><tbody>${Object.entries(use).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">아직 없습니다.</p>'}<p class="hint">주말은 빼고 셉니다. 반차는 0.5일. 공휴일은 따로 빼지 않으니 공휴일이 낀 기간은 나눠서 넣어 주세요.</p></section>`;
}
/* 같은 사람 일정 겹침: 오전·오후 반차 조합만 허용 */
function leaveClash(v){
  const to = v.to || v.from;
  return (db.leaves || []).find(x => x.id !== v.id && x.who === v.who && x.from <= to && (x.to || x.from) >= v.from && !(lvHalf(x.kind) && lvHalf(v.kind) && lvHalf(x.kind) !== lvHalf(v.kind) && x.from === v.from && !x.to && !v.to)) || null;
}
function openLeave(x, day){
  const isNew = !x, mine = !x || (me && x.who === me.id), adm = isAdmin();
  if(!isNew && !mine && !adm){ toast(`${accountName(x.who) || x.who} · ${lvLabel(x.kind)} ${x.from}${x.to && x.to !== x.from ? '~' + x.to : ''} — 다른 직원 일정은 볼 수만 있습니다.`); return; }
  const v = x ? {...x} : {id:uid(), who:me ? me.id : '', kind:'연차', from:day || today(), to:'', note:''};
  if(day) calSel = day;
  openDialog({
    title:isNew ? `${v.from} 일정 추가` : '일정 수정',
    body:`<div class="row2"><label>종류<select name="kind">${opts(LEAVE_KINDS.map(k => [k, lvLabel(k)]), v.kind)}</select></label><label>담당${adm ? `<select name="who">${opts(accounts.map(a => [a.id, a.name]), v.who)}</select>` : `<input value="${esc(accountName(v.who) || v.who)}" disabled><input type="hidden" name="who" value="${esc(v.who)}">`}</label></div>
      <div class="row2"><label>날짜<input type="date" name="from" required value="${esc(v.from)}"></label><label>끝나는 날 <span class="hint">(여러 날일 때만 — 반차는 하루)</span><input type="date" name="to" value="${esc(v.to || '')}"></label></div>
      <label>메모 <span class="hint">(선택 — 달력에는 이름과 종류만 보임)</span><input name="note" value="${esc(v.note || '')}" placeholder="예: 대체 담당 김○○"></label>`,
    onSave(fd){
      const g = k => String(fd.get(k) || '').trim(), from = g('from'), to0 = g('to'), kind = g('kind'), who = adm ? g('who') : (me ? me.id : v.who);
      if(!from){ toast('날짜를 넣어 주세요.'); return false; }
      if(to0 && to0 < from){ toast('끝나는 날이 시작일보다 앞입니다.'); return false; }
      const to = to0 && to0 !== from ? to0 : '';
      if(lvHalf(kind) && to){ toast('반차는 하루 단위로 넣어 주세요.'); return false; }
      const c = leaveClash({id:v.id, who, kind, from, to});
      if(c){ toast(`이미 ${lvLabel(c.kind)} ${c.from}${c.to ? '~' + c.to : ''} 일정이 있습니다 — 그 일정을 눌러 고쳐 주세요.`); return false; }
      const tgt = isNew ? v : (db.leaves || []).find(z => z.id === v.id);
      if(!tgt){ toast('다른 곳에서 지워진 일정입니다. 다시 열어 주세요.'); return false; }
      Object.assign(tgt, {who, kind, from, to, note:g('note'), by:tgt.by || (me ? me.id : ''), at:tgt.at || nowIso(), updatedAt:nowIso(), updBy:me ? me.id : ''});
      db.leaves = db.leaves || []; if(isNew) db.leaves.push(tgt); calSel = from; calAt = from; toast('일정을 저장했습니다.');
    },
    onDelete:isNew ? null : () => { if(!confirm(`${accountName(v.who) || v.who} · ${lvLabel(v.kind)} ${v.from}${v.to ? '~' + v.to : ''} 일정을 지울까요?`)) return false; db.leaves = (db.leaves || []).filter(z => z.id !== v.id); }
  });
}
document.addEventListener('click', e => {
  if(!db || e.target.closest('dialog')) return;
  const b = e.target.closest('[data-wk-go],[data-wk-who],[data-wk-skip],[data-wk-memo],[data-wk-copy],[data-wk-print],[data-wk-more],[data-wk-cm],[data-wk-cm-save],[data-wk-cm-cancel],[data-wk-cm-del],[data-wk-diag],[data-wk-rp],[data-wk-rp-paste],[data-wk-rp-save],[data-wk-rp-cancel],[data-wk-rp-del],[data-cal-go],[data-cal-f],[data-lv-edit],[data-cal-day]'); if(!b) return;
  const d = b.dataset;
  if('wkGo' in d){ wkAt = d.wkGo; wkEdit = ''; wkRepEdit = ''; renderView(); }
  else if('wkWho' in d){ wkWho = d.wkWho; wkEdit = ''; wkRepEdit = ''; renderView(); window.scrollTo(0, 0); }
  else if('wkMore' in d){ const [w, all] = d.wkMore.split('|'); wkMore[w] = all ? 'all' : (wkMore[w] === 'all' ? 'all' : (wkMore[w] || WK_PAGE) + WK_PAGE); renderView(); }
  else if('wkCm' in d){ wkEdit = d.wkCm; renderView(); setTimeout(() => { const t = $('#wkCm'); if(t) t.focus(); }, 30); }
  else if('wkCmCancel' in d){ wkEdit = ''; renderView(); }
  else if('wkCmSave' in d || 'wkCmDel' in d){
    const [rid, who, base] = (d.wkCmSave || d.wkCmDel).split('|'), wk = wkMon(wkAt || today());
    if(!wkCanEdit(who)){ toast('본인 보고만 고칠 수 있습니다.'); return; }
    const W = (db.weekly = db.weekly || {})[wk] = db.weekly[wk] || {}, cm = W.caseMemos = W.caseMemos || {}, mm = cm[who] = cm[who] || {}, cur = mm[rid];
    if('wkCmDel' in d){ if(!cur || !confirm('이 보고를 지울까요?')) return; delete mm[rid]; wkEdit = ''; commit(); toast('보고를 지웠습니다.'); return; }
    const t = $('#wkCm'), v = t ? t.value.trim() : ''; if(!v){ toast('내용을 넣어 주세요(지우려면 ‘삭제’).'); return; }
    const changed = cur && (cur.upd || cur.at) !== (base || undefined) && (cur.upd || cur.at) !== base;   // 연 뒤에 다른 PC에서 바뀜 → 덮어쓰지 않고 함께 남김
    mm[rid] = {text:changed ? `${cur.text}\n— (다른 곳에서 고친 내용 위, 이 PC 내용 아래) —\n${v}` : v, by:cur ? cur.by : (me ? me.id : ''), at:cur ? cur.at : nowIso(), upd:nowIso(), updBy:me ? me.id : ''};
    wkEdit = ''; commit(); toast(changed ? '다른 곳에서 고친 보고가 있어 두 내용을 함께 남겼습니다.' : '보고를 저장했습니다.');
  }
  else if('wkRp' in d){ wkRepEdit = d.wkRp; renderView(); setTimeout(() => { const t = $('#wkRp-prog'); if(t) t.focus(); }, 30); }
  else if('wkRpCancel' in d){ wkRepEdit = ''; renderView(); }
  else if('wkRpPaste' in d){
    const [who, cid] = d.wkRpPaste.split('|'), a = wkMon(wkAt || today()), xs = (wkCalc(a, wkWhoNow()).per[who] || []).filter(x => (x.r.clientId || '-') === cid), t = $('#wkRp-prog'); if(!t) return;
    const add = wkPasteText(xs).split('\n').filter(l => l && !t.value.includes(l));
    t.value = (t.value.trim() ? t.value.replace(/\s+$/, '') + '\n' : '') + add.join('\n'); t.focus();
    if(!add.length) toast('이미 다 붙어 있습니다.');
  }
  else if('wkRpSave' in d || 'wkRpDel' in d){
    const [who, cid, base] = (d.wkRpSave || d.wkRpDel).split('|'), wk = wkMon(wkAt || today());
    if(!wkCanEdit(who)){ toast('본인 보고만 고칠 수 있습니다.'); return; }
    const W = (db.weekly = db.weekly || {})[wk] = db.weekly[wk] || {}, cr = W.clientReps = W.clientReps || {}, mm = cr[who] = cr[who] || {}, cur = mm[cid];
    if('wkRpDel' in d){ if(!cur || !confirm('이 업체 보고를 지울까요?')) return; delete mm[cid]; wkRepEdit = ''; commit(); toast('보고를 지웠습니다.'); return; }
    const v = {}; WK_REP_F.forEach(([k]) => { const t = $('#wkRp-' + k); v[k] = t ? t.value.trim() : ''; });
    if(!WK_REP_F.some(([k]) => v[k])){ toast('내용을 넣어 주세요(지우려면 ‘삭제’).'); return; }
    const changed = cur && (cur.upd || cur.at || '') !== (base || '');      // 연 뒤에 다른 PC에서 바뀜 → 칸마다 두 내용을 함께 남김
    const out = {}; WK_REP_F.forEach(([k]) => { const o = cur ? String(cur[k] || '') : ''; out[k] = changed && o && o !== v[k] && !v[k].includes(o) ? `${o}\n— (다른 곳에서 고친 내용 위, 이 PC 내용 아래) —\n${v[k]}` : v[k]; });
    mm[cid] = {...out, by:cur ? cur.by : (me ? me.id : ''), at:cur ? cur.at : nowIso(), upd:nowIso(), updBy:me ? me.id : ''};
    wkRepEdit = ''; commit(); toast(changed ? '다른 곳에서 고친 보고가 있어 두 내용을 함께 남겼습니다.' : '업체 보고를 저장했습니다.');
  }
  else if('wkDiag' in d){ wkDiagOpen = true; renderView(); setTimeout(() => { const x = document.querySelector('.wk-diag'); if(x) x.scrollIntoView({block:'start'}); }, 40); }
  else if('wkSkip' in d){ db.wkFix = db.wkFix || {}; db.wkFix[d.wkSkip] = {how:'skip', at:nowIso(), by:me ? me.id : ''}; commit(); }
  else if('wkMemo' in d){ const [wk, who] = d.wkMemo.split('|'), t = $('#wkMemo'), v = t ? t.value.trim() : '', W = (db.weekly = db.weekly || {})[wk] = (db.weekly[wk] || {}), stamp = {at:nowIso(), by:me ? me.id : ''};
    if(who){ W.memos = W.memos || {}; W.memos[who] = {memo:v, ...stamp}; } else Object.assign(W, {memo:v, ...stamp}); commit(); toast('메모를 저장했습니다.'); }
  else if('wkCopy' in d){ const txt = wkText(wkMon(wkAt || today()), wkWhoNow()); (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('주간 업무일지를 복사했습니다(메일 본문에 붙여 넣기).'), () => { prompt('복사해서 쓰세요', txt); }); }
  else if('wkPrint' in d){ wkEdit = ''; wkRepEdit = ''; renderView(); setTimeout(() => window.print(), 40); }   // 20건 넘는 줄도 인쇄에는 모두 나옴(.wk-x)
  else if('calGo' in d){ calAt = d.calGo; renderView(); }
  else if('calF' in d){ calOnlyLeave = d.calF === 'leave'; renderView(); }
  else if('lvEdit' in d) openLeave(d.lvEdit ? (db.leaves || []).find(x => x.id === d.lvEdit) : null);
  else if('calDay' in d) openLeave(null, d.calDay);
});
document.addEventListener('change', e => { const t = e.target; if(t && t.matches && t.matches('[data-wk-only]')){ wkOnlyMemo = t.checked; renderView(); } });
document.addEventListener('keydown', e => { if((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('[data-cal-day]')){ e.preventDefault(); openLeave(null, e.target.dataset.calDay); } });
/* 12/20 W1: 사람 손 이력과 자동 처리 이력 구분 — 자동 처리 함수 안에서 쓴 이력에는 auto 표시 */
let histAutoDepth = 0;
['evalStages', 'autoIntake', 'autoAttachMails', 'certStages'].forEach(n => { const f = window[n]; if(typeof f !== 'function') return; window[n] = function(...a){ histAutoDepth++; try{ return f.apply(this, a); } finally { histAutoDepth--; } }; });
document.addEventListener('click', e => {   // 12/20 W3: 계정 관리 '업무 메일·별칭' — 바꾸면 직원 판정을 다시 계산(저장된 집계 없음, 화면이 바로 다시 셈)
  const b = e.target.closest('[data-staff-save],[data-shared-save]'); if(!b || !db || !isAdmin()) return;
  if('staffSave' in b.dataset){ const id = b.dataset.staffSave, t = document.querySelector(`[data-staff-in="${CSS.escape(id)}"]`), v = t ? t.value.trim() : '';
    db.settings.staffMail = db.settings.staffMail || {}; if(v) db.settings.staffMail[id] = v; else delete db.settings.staffMail[id]; }
  else { const t = document.querySelector('[data-shared-in]'); db.settings.sharedMail = t ? t.value.trim() : ''; }
  staffCfgMemo = {k:null, v:null}; mailStaffMemo.clear(); commit(); toast('직원 판정 설정을 저장했습니다. 주간 업무일지가 새 설정으로 다시 셉니다.');
});
/* ---------- 12/20 보안: 공개 소스 점검 ----------
   GitHub Pages로 공개되는 파일(index.html·css·js)에 운영 DB의 업체명·별칭·업체 담당자 이름·메일, 직원 이름·메일, 최근 B/L·신고번호가
   들어 있지 않은지 관리자 PC에서 하루 한 번 자동 점검(이 PC에 실제로 내려온 파일 그대로). 찾으면 확인함 '공개 소스 점검'.
   '검사 목록 내려받기'로 같은 목록을 받아 PC의 배포 전 점검(check_public.py)에 씀 — 이 목록 파일은 GitHub에 올리지 않음. */
const PUB_SKIP = /^(관세사|포워더|화주|수입|수출|통관|업체|담당|customs|bsgc|admin|test|테스트|예시)$/i;
function pubNeedles(){
  const out = new Map(), add = (v, kind) => { v = String(v || '').replace(typeof CORP_MARK !== 'undefined' ? CORP_MARK : /$^/, '').replace(/\s+/g, ' ').trim(); if(v.length < 3 || /^\d+$/.test(v) || PUB_SKIP.test(v)) return; const k = v.toLowerCase(); if(!out.has(k)) out.set(k, {v, kind}); };
  db.clients.forEach(c => { add(c.name, '업체'); (c.aliases || []).forEach(a => add(a, '업체 별칭')); (c.contacts || []).forEach(p => { add(p.name, '업체 담당자'); add(p.email, '업체 담당자 메일'); }); });
  (db.contacts || []).forEach(p => { add(p.name, '유관 업체'); add(p.email, '유관 업체 메일'); });
  accounts.forEach(a => add(a.name, '직원'));
  Object.values((db.settings || {}).staffMail || {}).forEach(v => String(v).split(/[,;\s]+/).filter(x => x.includes('@')).forEach(x => add(x, '직원 메일')));
  db.records.slice(-3000).forEach(r => { if(String(r.bl || '').length >= 8) add(r.bl, 'B/L'); if(r.refNo) add(r.refNo, '신고번호'); (r.refs || []).forEach(x => add(x.no, x.kind === 'decl' ? '신고번호' : '참조번호')); });
  return [...out.values()];
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function pubScan(manual){
  const files = ['index.html', ...[...document.querySelectorAll('link[rel="stylesheet"][href], script[src]')].map(x => x.getAttribute('href') || x.getAttribute('src')).filter(u => u && !/^(https?:)?\/\//.test(u))];
  const ns = pubNeedles(), hits = [];
  if(!ns.length){ if(manual) toast('점검할 업체·직원 정보가 없습니다.'); return; }
  const kindOf = new Map(ns.map(x => [x.v.toLowerCase(), x])), re = new RegExp(ns.map(x => reEsc(x.v)).sort((a, b) => b.length - a.length).join('|'), 'gi');
  for(const f of files){
    let t = ''; try{ const r = await fetch(f, {cache:'no-store'}); t = r.ok ? await r.text() : ''; }catch{}
    if(!t) continue;
    const seen = new Set(); let m; re.lastIndex = 0;
    while((m = re.exec(t)) && hits.length < 200){ const k = m[0].toLowerCase(); if(seen.has(k)) continue; seen.add(k); const x = kindOf.get(k) || {v:m[0], kind:'?'}; const ln = t.slice(0, m.index).split('\n').length; hits.push({file:f.split('?')[0], line:ln, kind:x.kind, v:x.v}); }
    await new Promise(r => setTimeout(r, 0));
  }
  db.settings.pubScan = {at:nowIso(), files:files.length, needles:ns.length, hits, ver:(document.querySelector('script[src*="?v="]') || {src:''}).src.split('?v=')[1] || ''};
  commit(); if(manual) toast(hits.length ? `공개 파일에서 ${hits.length}건을 찾았습니다 — 아래 목록을 고쳐서 다시 배포하세요.` : `공개 파일 ${files.length}개에 업체·직원·번호 정보가 없습니다.`);
}
function pubScanHTML(){
  const p = (db.settings || {}).pubScan;
  return `<section class="items narrow"><div class="sec-head"><h3>공개 소스 점검 <span class="cnt">${p ? (p.hits.length ? `${p.hits.length}건 발견` : '이상 없음') : '아직 안 함'}</span></h3></div>
    <p class="hint">GitHub Pages로 공개되는 index·css·js 파일에 실제 업체명·담당자·직원 이름·메일·최근 B/L·신고번호가 들어 있는지 이 PC에 내려온 파일 그대로 검사합니다(관리자 PC에서 하루 한 번 자동). ${p ? `마지막 ${esc(String(p.at).slice(0, 16).replace('T', ' '))} · 파일 ${p.files}개 · 검사어 ${p.needles}개${p.ver ? ' · 버전 ' + esc(p.ver) : ''}` : ''}</p>
    ${p && p.hits.length ? `<table class="grid"><thead><tr><th>파일</th><th class="num">줄</th><th>종류</th><th>찾은 값</th></tr></thead><tbody>${p.hits.slice(0, 50).map(h => `<tr><td>${esc(h.file)}</td><td class="num">${h.line}</td><td>${esc(h.kind)}</td><td>${esc(h.v)}</td></tr>`).join('')}</tbody></table>` : ''}
    <p><button class="mini" data-pub-scan>지금 점검</button> <button class="mini" data-pub-names>배포 전 점검용 목록 내려받기</button> <span class="hint">목록 파일은 PC의 Bluestripe_workspace 폴더(files 바깥)에 두고 GitHub에 올리지 마세요.</span></p></section>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pub-scan],[data-pub-names]'); if(!b || !db || !isAdmin()) return;
  if('pubScan' in b.dataset){ toast('공개 파일을 점검하는 중입니다…'); pubScan(true).then(() => { if(route.name === 'accounts') renderView(); }); }
  else download('public-check-names.txt', '# BSGC Workspace 배포 전 점검 목록 — 비공개. GitHub에 올리지 마세요.\n' + pubNeedles().map(x => x.v).join('\n') + '\n', 'text/plain;charset=utf-8');
});
setInterval(() => { if(!db || !isAdmin()) return; const p = (db.settings || {}).pubScan; if(p && String(p.at).slice(0, 10) === today()) return; pubScan(false).catch(() => {}); }, 10 * 60e3);   // 관리자 PC: 하루 한 번
{ const base = checkGroups; checkGroups = function(...a){ const g = base.apply(this, a), p = db && (db.settings || {}).pubScan;
  if(p && p.hits.length && isAdmin() && Array.isArray(g)) g.push({k:'publeak', s:'공개 소스', title:'공개 소스 점검 — 공개 파일에 실제 업체·직원·번호 정보', why:'GitHub Pages로 공개되는 파일에서 운영 DB와 같은 값을 찾았습니다. 해당 줄을 가상 예시로 바꿔 다시 배포하세요(계정 관리 › 공개 소스 점검).',
    rows:p.hits.slice(0, 20).map(h => ({key:`pub:${h.file}:${h.v}`, t1:`${h.file} ${h.line}줄`, t2:`${h.kind}: ${h.v}`, lvl:'act', acts:BTN.link('data-go="accounts"', '점검 화면')}))});
  return g; }; }
