'use strict';
/* ---------- KC 인증 목록 ---------- */
function kcRowsFor(cid, q){
  const terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean), sq = x => x.replace(/[\s\-\/.]/g, '');
  return db.kc.filter(k => k.c === cid && terms.every(t => { const h = hay(k.a, k.m, k.pc, k.n, k.no, k.rm, k.hs); return h.includes(t) || sq(h).includes(sq(t)); }));
}
/* KC 표: show개만 먼저 보이고 나머지는 '펼치기'(11/9, 모델이 많은 업체의 스크롤 줄이기). 검색 결과는 60건까지 */
function kcRowHTML(k, showClient){
  return `<tr>${showClient ? `<td>${esc(clientName(k.c))}</td>` : ''}<td class="hs">${esc(k.a)}</td><td>${esc(k.m)}<div class="hint">${esc(k.n || k.pc || '')}</div></td><td class="hs">${esc(k.hs)}</td><td>${esc(k.t || '')}</td><td>${esc(k.no || '')}${kcChip(k)}</td><td>${esc(k.d || '')}${k.chk && k.chk.date && k.chk.date !== k.d ? `<div class="hint">RRA ${esc(k.chk.date)}</div>` : ''}</td><td>${k.rm ? `<span class="tag cause">${esc(k.rm)}</span>` : ''}</td></tr>`;
}
function kcTableHTML(rows, showClient, show = 5){
  if(!rows.length) return '<p class="empty">해당하는 품목이 없습니다.</p>';
  const head = `<thead><tr>${showClient ? '<th>업체</th>' : ''}<th>Article No</th><th>모델</th><th>HS</th><th>인증 유형</th><th>KC 인증번호</th><th>인증일</th><th>비고</th></tr></thead>`;
  const list = rows.slice(0, 60), top = list.slice(0, show), rest = list.slice(show);
  return `<div class="table-wrap"><table class="grid">${head}<tbody>${top.map(k => kcRowHTML(k, showClient)).join('')}</tbody></table></div>
    ${rest.length ? `<details class="more fold"><summary>나머지 ${rest.length}건 펼치기</summary><div class="table-wrap"><table class="grid">${head}<tbody>${rest.map(k => kcRowHTML(k, showClient)).join('')}</tbody></table></div></details>` : ''}
    ${rows.length > 60 ? `<p class="hint">${rows.length}건 중 60건만 보입니다. 검색어를 더 넣어 좁히세요.</p>` : ''}`;
}
const kcNorm = s => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
function kcChip(k){
  const c = k.chk; if(!c) return '';
  const m = {ok:['ok', '✓ 유효'], model:['warn', '△ 모델 확인'], none:['bad', '✗ 조회 안 됨'], err:['', '? 조회 오류']}[c.st] || ['', ''];
  return ` <span class="kc-chip ${m[0]}" title="${esc([c.mtl, c.bsm, c.models ? '모델: ' + c.models.slice(0, 200) : '', c.err || ''].filter(Boolean).join(' · '))}">${m[1]}</span>`;
}
/* 국립전파연구원 적합성평가 DB로 인증번호 유효 여부와 모델명 포함 여부를 확인 (Apps Script 경유, 100개씩) */
async function kcCheck(cid){
  const cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token){ toast('먼저 Apps Script 연동을 설정하세요.'); return; }
  const rows = db.kc.filter(k => k.c === cid && k.no);
  const nos = [...new Set(rows.map(k => k.no.trim()))];
  if(!nos.length){ toast('인증번호가 있는 품목이 없습니다.'); return; }
  const results = {};
  try{
    for(let i = 0; i < nos.length; i += 100){
      toast(`국립전파연구원 DB와 대조 중… ${Math.min(i + 100, nos.length)}/${nos.length}`);
      const j = await syncPost(cfg, {op:'kc', items:nos.slice(i, i + 100)});
      if(!j.ok) throw new Error(j.error || '응답 오류');
      Object.assign(results, j.results || {});
    }
  }catch(e){ toast('대조하지 못했습니다: ' + e.message); return; }
  const at = nowIso();
  rows.forEach(k => {
    const r = results[k.no.trim()];
    if(!r) return;
    const inf = r.info || {};
    let st = r.code === '0000' ? 'ok' : r.code === '0001' ? 'none' : 'err';
    const models = [inf.matlBscMdlNm, inf.matlDerivMdlNm].filter(Boolean).join(',');
    if(st === 'ok' && k.m && models){ const mk = kcNorm(k.m); if(!models.split(/[,;\n]/).some(x => { const xk = kcNorm(x); return xk && (xk === mk || mk.includes(xk) || xk.includes(mk)); })) st = 'model'; }
    k.chk = {at, st, date:inf.cvaPcsYmd || '', bsm:inf.bsmNm || '', mtl:inf.mtlNm || '', models:models.slice(0, 1000), err:r.err || (st === 'err' ? r.code : '')};
  });
  db.kcMeta = db.kcMeta || {}; db.kcMeta[cid] = {...(db.kcMeta[cid] || {}), checkedAt:at};
  commit();
  const c = st => rows.filter(k => k.chk && k.chk.st === st).length;
  toast(`대조 완료: 유효 ${c('ok')} · 모델 확인 필요 ${c('model')} · 조회 안 됨 ${c('none')}${c('err') ? ' · 오류 ' + c('err') : ''}`);
}
function kcSection(c){
  const all = db.kc.filter(k => k.c === c.id);
  if(!all.length) return '';
  const meta = (db.kcMeta || {})[c.id] || {};
  const cnt = t => all.filter(k => k.t === t).length;
  return `<section class="items">
    <div class="sec-head"><h3>KC 인증 목록 <span class="cnt">${all.length}건${meta.version ? ', ' + esc(meta.version) + ' 기준' : ''}</span></h3></div>
    <p class="hint">적합등록 ${cnt('적합등록')}건, 적합인증 ${cnt('적합인증')}건, 확인 필요 표시 ${all.filter(k => k.rm).length}건. 수입 전 Article No나 모델명으로 인증 여부를 확인하세요.</p>
    <p class="hint">${meta.checkedAt ? `국립전파연구원 확인 ${esc(meta.checkedAt.slice(0, 10))}: 유효 ${all.filter(k => k.chk && k.chk.st === 'ok').length}건 · 모델 확인 필요 ${all.filter(k => k.chk && k.chk.st === 'model').length}건 · 조회 안 됨 ${all.filter(k => k.chk && k.chk.st === 'none').length}건` : '아직 국립전파연구원 DB와 대조하지 않았습니다.'} <button class="mini" data-kc-check="${esc(c.id)}">인증번호 일괄 확인</button></p>
    <input id="kcQ" data-kc-client="${esc(c.id)}" type="search" placeholder="Article No, 모델명, 인증번호로 찾기" style="max-width:420px;margin-top:.5rem">
    <div id="kcTable" style="margin-top:.5rem">${(() => { const bad = all.filter(k => k.rm || (k.chk && k.chk.st !== 'ok')); return kcTableHTML(bad.length ? bad : all, false, 5); })()}</div>
    <p class="hint">처음에는 비고가 있거나 국립전파연구원 대조에서 문제가 나온 품목을 5건만 보여 주고, 나머지는 ‘펼치기’로 봅니다. 검색하면 맞는 품목을 10건까지 바로 보여 줍니다.</p>
  </section>`;
}

/* ---------- 연락처 ---------- */
function contactRows(){
  const q = ($('#contactQ') ? $('#contactQ').value : '').trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  return db.contacts.filter(c => (contactCat === '전체' || c.cat === contactCat) && terms.every(t => hay(c.cat, c.name, c.code, c.dept, c.person, c.phone, c.fax, c.email, c.address, c.note).includes(t)))
    .sort((a,b) => CONTACT_CATS.indexOf(a.cat) - CONTACT_CATS.indexOf(b.cat) || a.name.localeCompare(b.name,'ko'));
}
function contactTable(){
  const rows = contactRows();
  if(!rows.length) return '<p class="empty">찾는 연락처가 없습니다.</p>';
  return `<div class="table-wrap"><table class="grid"><thead><tr><th>구분</th><th>이름</th><th>부서·담당</th><th>전화</th><th>팩스</th><th>메일</th><th>주소</th><th>메모</th><th></th></tr></thead><tbody>
    ${rows.map(c => `<tr><td>${esc(c.cat)}</td><td><strong>${esc(c.name)}</strong>${c.code ? `<div class="hint">${esc(c.code)}</div>` : ''}</td><td>${esc([c.dept, c.person].filter(Boolean).join(' '))}</td><td class="pre">${esc(c.phone || '')}</td><td>${esc(c.fax || '')}</td><td>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}</td><td class="pre">${esc(c.address || '')}</td><td class="pre">${esc(c.note || '')}</td><td><button class="mini" data-contact-edit="${esc(c.id)}">수정</button></td></tr>`).join('')}
  </tbody></table></div>`;
}
function viewContacts(){
  const cats = ['전체', ...CONTACT_CATS.filter(k => db.contacts.some(c => c.cat === k))];
  return `<header class="client-head"><div><h2>연락처</h2><p class="client-meta">선사·포워더·운송·창고·세관·검역기관 등 유관 업체 연락처 ${db.contacts.length}건 — 화주(업체) 목록과 따로라 업무 기록의 화주로 잡히지 않습니다</p></div>
      <div class="client-act"><button class="primary" data-contact-new>연락처 추가</button></div></header>
    <div class="chips">${cats.map(k => `<button class="chip${k === contactCat ? ' on' : ''}" data-contact-cat="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    <div class="filters"><input id="contactQ" type="search" placeholder="이름, 전화번호, 부호, 메모로 찾기" style="max-width:420px"></div>
    <div id="contactTable">${contactTable()}</div>
    <p class="hint">사이트 아이디와 비밀번호는 연락처에 넣지 말고 비밀번호 관리 프로그램에 따로 보관하세요.</p>`;
}
function openContact(c){
  const isNew = !c;
  const ct = c || {id:uid(), cat: contactCat !== '전체' ? contactCat : '선사', name:'', code:'', dept:'', person:'', phone:'', fax:'', email:'', address:'', note:''};
  openDialog({
    title: isNew ? '연락처 추가' : '연락처 수정',
    body: `<div class="row2"><label>구분<select name="cat">${opts(CONTACT_CATS, ct.cat)}</select></label><label>이름<input name="name" required value="${esc(ct.name)}"></label></div>
      <div class="row2"><label>부호·코드<input name="code" value="${esc(ct.code || '')}" placeholder="장치장 부호 등"></label><label>부서<input name="dept" value="${esc(ct.dept || '')}"></label></div>
      <div class="row2"><label>담당자<input name="person" value="${esc(ct.person || '')}"></label><label>메일<input name="email" value="${esc(ct.email || '')}"></label></div>
      <div class="row2"><label>전화 (여러 개면 줄바꿈)<textarea name="phone" rows="2">${esc(ct.phone || '')}</textarea></label><label>팩스<input name="fax" value="${esc(ct.fax || '')}"></label></div>
      <label>주소<textarea name="address" rows="2">${esc(ct.address || '')}</textarea></label>
      <label>메모 (D/O 신청 방법, 프리타임, 주의사항)<textarea name="note" rows="3">${esc(ct.note || '')}</textarea></label>`,
    onSave(fd){
      if(/(비번|비밀번호|password|\bpw\b)/i.test(fd.get('note')) && !confirm('메모에 비밀번호로 보이는 내용이 있습니다. 그래도 저장할까요?')) return false;
      ['cat','name','code','dept','person','phone','fax','email','address','note'].forEach(k => ct[k] = String(fd.get(k) || '').trim());
      if(isNew) db.contacts.push(ct);
      toast(isNew ? '연락처를 추가했습니다.' : '연락처를 수정했습니다.');
    },
    onDelete: isNew ? null : () => { if(!confirm(`‘${ct.name}’ 연락처를 삭제할까요?`)) return false; db.contacts = db.contacts.filter(x => x.id !== ct.id); toast('삭제했습니다.'); }
  });
}

/* ---------- 통관수수료 계산 ---------- */
function floor10(n){return Math.floor(n / 10) * 10;}
function num(v){return Number(String(v ?? '').replace(/[^\d.]/g,'')) || 0;}
function calcFee(amount, p){
  let fee = p.flat ? p.flat : floor10(amount * (p.rate || 0));
  if(!p.flat && p.min && fee < p.min) fee = p.min;
  if(!p.flat && p.max && fee > p.max) fee = p.max;
  return {fee, vat: floor10(fee * 0.1)};
}
function feeProfileText(p){
  if(p.flat) return `정액 ${won(p.flat)}`;
  return `${+(p.rate * 100).toFixed(4)}%` + (p.min ? `, 최소 ${won(p.min)}` : '') + (p.max ? `, 최대 ${won(p.max)}` : '');
}
function currentFeeProfile(){
  if(feeState.pid && feeState.pid !== '__own') return db.settings.feeProfiles.find(p => p.id === feeState.pid);
  return {name:'직접 입력', rate: num(feeState.rate) / 100, min: num(feeState.min), max: num(feeState.max)};
}
function feeOutHTML(){
  const amount = num(feeState.amount), p = currentFeeProfile();
  if(!p) return '';
  const {fee, vat} = calcFee(amount, p);
  const extras = lines(feeState.extras).map(l => { const [n, a, t] = l.split('|').map(x => x.trim()); const amt = num(a); return {n: n || '추가 항목', amt, vat: /^(y|과세|o)$/i.test(t || '') ? floor10(amt * 0.1) : 0}; }).filter(e => e.amt);
  const total = fee + vat + extras.reduce((s, e) => s + e.amt + e.vat, 0);
  const rows = [['통관수수료 (공급가)', fee], ['부가세', vat], ...extras.flatMap(e => e.vat ? [[e.n, e.amt], [e.n + ' 부가세', e.vat]] : [[e.n, e.amt]])];
  return `<table class="grid"><tbody>${rows.map(([n,v]) => `<tr><td>${esc(n)}</td><td class="num">${won(v)}</td></tr>`).join('')}<tr class="total"><td>합계</td><td class="num">${won(total)}</td></tr></tbody></table>
    <p class="hint">${esc(p.name)}: ${esc(feeProfileText(p))}. 신고금액 ${won(amount)} 기준, 수수료와 부가세는 10원 미만 버림.</p>
    <button class="ghost" data-fee-copy>결과 복사</button>`;
}
function viewFee(){
  const ps = db.settings.feeProfiles;
  if(!feeState.pid && ps.length) feeState.pid = ps[0].id;
  return `<header class="client-head"><div><h2>통관수수료 계산</h2><p class="client-meta">신고금액에 요율을 곱하고 최소·최대 금액을 적용합니다.</p></div></header>
    <div class="fee-grid">
      <section>
        <label>신고금액 (원)<input data-fee="amount" inputmode="numeric" value="${esc(feeState.amount)}" placeholder="예: 22,286,729"></label>
        <label>수수료 기준<select data-fee="pid">${opts([...ps.map(p => [p.id, `${p.name} (${feeProfileText(p)})`]), ['__own','직접 입력']], feeState.pid)}</select></label>
        <div class="row2" ${feeState.pid === '__own' ? '' : 'hidden'} data-own>
          <label>요율 (%)<input data-fee="rate" inputmode="decimal" value="${esc(feeState.rate)}" placeholder="0.15"></label>
          <label>최소 / 최대 (원)<span style="display:flex;gap:.4rem"><input data-fee="min" inputmode="numeric" value="${esc(feeState.min)}" placeholder="최소"><input data-fee="max" inputmode="numeric" value="${esc(feeState.max)}" placeholder="최대"></span></label>
        </div>
        <label>추가 항목 (항목 | 금액 | 과세면 Y, 한 줄에 하나)<textarea data-fee="extras" rows="3" placeholder="검사대행 | 30,000 | Y&#10;개별담보 설정 | 200,000">${esc(feeState.extras)}</textarea></label>
        <div class="fee-out" id="feeOut">${feeOutHTML()}</div>
      </section>
      <section>
        <div class="sec-head"><h3>수수료 기준 <span class="cnt">${ps.length}개</span></h3><button class="mini" data-fee-new>기준 추가</button></div>
        ${ps.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>이름</th><th>구분</th><th>기준</th><th></th></tr></thead><tbody>${ps.map(p => `<tr><td>${esc(p.name)}${p.note ? `<div class="hint">${esc(p.note)}</div>` : ''}</td><td>${esc(p.kind || '')}</td><td>${esc(feeProfileText(p))}</td><td><button class="mini" data-fee-edit="${esc(p.id)}">수정</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">수수료 기준이 없습니다. 병합 파일을 가져오거나 직접 추가하세요.</p>'}
      </section>
    </div>`;
}
function openFeeProfile(p){
  const isNew = !p;
  const fp = p || {id:uid(), name:'', kind:'수입', rate:0.002, min:0, max:0, flat:0, note:''};
  openDialog({
    title: isNew ? '수수료 기준 추가' : '수수료 기준 수정',
    body: `<div class="row2"><label>이름 (업체명 등)<input name="name" required value="${esc(fp.name)}"></label><label>구분<select name="kind">${opts(['수입','수출','공통'], fp.kind || '수입')}</select></label></div>
      <div class="row2"><label>요율 (%)<input name="rate" inputmode="decimal" value="${fp.rate ? +(fp.rate * 100).toFixed(4) : ''}"></label><label>정액 (원, 넣으면 요율 대신 사용)<input name="flat" inputmode="numeric" value="${fp.flat || ''}"></label></div>
      <div class="row2"><label>최소 공급가 (원)<input name="min" inputmode="numeric" value="${fp.min || ''}"></label><label>최대 공급가 (원)<input name="max" inputmode="numeric" value="${fp.max || ''}"></label></div>
      <label>메모<input name="note" value="${esc(fp.note || '')}"></label>`,
    onSave(fd){
      const v = {name: fd.get('name').trim(), kind: fd.get('kind'), rate: num(fd.get('rate')) / 100, flat: num(fd.get('flat')), min: num(fd.get('min')), max: num(fd.get('max')), note: fd.get('note').trim()};
      if(!v.rate && !v.flat){toast('요율이나 정액 중 하나는 넣어 주세요.'); return false;}
      Object.assign(fp, v);
      if(isNew) db.settings.feeProfiles.push(fp);
      toast('저장했습니다.');
    },
    onDelete: isNew ? null : () => { if(!confirm(`‘${fp.name}’ 기준을 삭제할까요?`)) return false; db.settings.feeProfiles = db.settings.feeProfiles.filter(x => x.id !== fp.id); if(feeState.pid === fp.id) feeState.pid = ''; }
  });
}

/* ---------- B/L 조회 (UNI-PASS, Apps Script 경유) ---------- */
const BL_LABELS = {cargMtNo:'화물관리번호', prgsStts:'진행상태', csclPrgsStts:'통관진행상태', mblNo:'M B/L', hblNo:'H B/L', shipNm:'선박·편명', shipNatNm:'선박 국적', shcoFlco:'선사·항공사', agnc:'선박대리점', etprDt:'입항일', etprCstm:'입항세관', vydf:'항차', ldprNm:'적재항', dsprNm:'양륙항', prnm:'품명', pckGcnt:'포장 개수', pckUt:'포장 단위', ttwg:'총중량', wghtUt:'중량 단위', msrm:'용적', cntrGcnt:'컨테이너 수', cntrNo:'컨테이너 번호', cargTp:'화물구분', blPtNm:'B/L 유형', frwrEntsConm:'포워더', prcsDttm:'처리 일시', spcnCargCd:'특수화물', mtTrgtCargYnNm:'관리대상', rlseDtyPridPassTpcd:'반출의무 경과', dclrDelyAdtxYn:'신고지연 가산세', cargTrcnRelaBsopTpcd:'처리구분', shedNm:'장치장', shedSgn:'장치장 부호', rlbrCn:'반출입 내용', rlbrDttm:'반출입 일시', dclrNo:'신고번호', wght:'중량', bfhnGdncCn:'사전안내', tkinDt:'반입일'};
function viewBl(){
  const cfg = db.settings.mail || {};
  const yr = new Date().getFullYear();
  return `<header class="client-head"><div><h2>B/L 조회</h2><p class="client-meta">관세청 UNI-PASS 화물통관진행정보를 Apps Script를 거쳐 조회합니다.</p></div>
      <div class="client-act"><a class="btn" href="https://unipass.customs.go.kr/csp/index.do" target="_blank" rel="noopener noreferrer">UNI-PASS 열기</a></div></header>
    ${!cfg.endpoint ? '<div class="setup"><p>Drive 자동 저장과 같은 Apps Script를 씁니다. 데이터 메뉴에 웹 앱 주소와 토큰을 넣고, Apps Script에서 <code>saveUnipassKey</code>로 UNI-PASS 인증키를 저장하세요. 자세한 순서는 관리자 안내 문서(README)의 ‘B/L 조회’를 보세요.</p></div>' : ''}
    <div class="bl-form">
      <label>B/L 번호<input id="blNo" placeholder="예: ABCD1234567" style="min-width:16rem"></label>
      <label>구분<select id="blType"><option value="M">Master B/L</option><option value="H">House B/L</option></select></label>
      <label>연도<input id="blYear" type="number" value="${yr}" min="2000" max="${yr + 1}" style="width:6.5rem"></label>
      <button class="primary" data-bl-go${blBusy ? ' disabled' : ''}>${blBusy ? '조회 중…' : '조회'}</button>
    </div>
    <div id="blOut" class="narrow">${blResult ? blResultHTML(blResult) : ''}</div>`;
}
function blResultHTML(j){
  if(!j.ok) return `<p class="msg">${esc(j.error || '조회하지 못했습니다.')}</p>`;
  const main = j.main || [];
  if(!main.length) return `<p class="empty">결과가 없습니다. ${esc((j.info || {}).ntceInfo || '')}</p>`;
  if(main.length > 1 && !(j.details || []).length) return `<p class="hint">같은 번호의 화물이 ${main.length}건 있습니다. 화물관리번호를 골라 다시 조회하세요.</p><ul class="pre-check">${main.map(m => `<li><button class="linkish" data-bl-cargo="${esc(m.cargMtNo)}">${esc(m.cargMtNo)}</button> <span class="hint">${esc([m.prnm, m.etprDt, m.csclPrgsStts].filter(Boolean).join(' / '))}</span></li>`).join('')}</ul>`;
  const kv = Object.entries(main[0]).filter(([,v]) => v !== '' && v != null);
  const det = j.details || [];
  const cols = det.length ? Object.keys(det[0]) : [];
  return `<dl class="kv">${kv.map(([k,v]) => `<dt>${esc(BL_LABELS[k] || k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${det.length ? `<h4 class="sub">처리 이력 ${det.length}건</h4><div class="table-wrap"><table class="grid"><thead><tr>${cols.map(k => `<th>${esc(BL_LABELS[k] || k)}</th>`).join('')}</tr></thead><tbody>${det.map(d => `<tr>${cols.map(k => `<td>${esc(d[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}`;
}
async function queryBl(params){
  const cfg = db.settings.mail || {};
  if(!cfg.endpoint || !cfg.token){toast('먼저 데이터 메뉴에서 Apps Script 웹 앱 주소와 토큰을 넣어 주세요.'); return;}
  blBusy = true; renderView();
  try{
    blResult = await gasGet(cfg, params, {long:true});   // 12/20 보안: POST 본문
  }catch(e){ blResult = {ok:false, error:'조회하지 못했습니다 (' + e.message + '). Apps Script를 새 버전으로 배포했는지 확인하세요.'}; }
  blBusy = false; renderView();
}

/* ---------- 12/09 자료실: 서류 양식·선사 자료·HS 정리·인코텀즈·국가별 요건 등 Drive 폴더·파일 링크 모음 ---------- */
const LIB_CATS = ['서류 양식', '위임장 양식', '선사·항공 자료', '주요 HS 정리', '인코텀즈·무역 용어', '국가별 수입 요건', '법령·고시', '기타'];
let libCat = '전체';
function libRows(){
  const q = ($('#libQ') ? $('#libQ').value : '').trim().toLowerCase(), terms = q.split(/\s+/).filter(Boolean);
  return (db.library || []).filter(x => (libCat === '전체' || x.cat === libCat) && terms.every(t => hay(x.cat, x.title, x.note, x.url).includes(t)))
    .sort((a, b) => LIB_CATS.indexOf(a.cat) - LIB_CATS.indexOf(b.cat) || String(a.title).localeCompare(String(b.title), 'ko'));
}
function libTable(){
  const rows = libRows();
  if(!rows.length) return '<p class="empty">찾는 자료가 없습니다. ‘자료 추가’로 Drive 폴더·파일 링크를 넣어 주세요.</p>';
  return `<div class="table-wrap"><table class="grid"><thead><tr><th>구분</th><th>자료</th><th>설명</th><th>수정</th><th></th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.cat)}</td><td>${safeUrl(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(x.title)}</strong></a>` : `<strong>${esc(x.title)}</strong>`}${/\/folders\//.test(x.url || '') ? ' <span class="hint">폴더</span>' : ''}</td><td class="pre">${esc(x.note || '')}</td><td class="hint">${esc(String(x.at || '').slice(0, 10))} ${esc(accountName(x.by || ''))}${libStHTML(x)}</td><td><button class="mini" data-lib-edit="${esc(x.id)}">수정</button></td></tr>`).join('')}</tbody></table></div>`;
}
/* 12/20 P2-2 자료실 = Drive 원본 연결: 링크에서 Drive id를 뽑아 원본 상태(이름·수정일·삭제)를 하루 한 번 확인하고, 같은 원본을 두 번 연결하지 않게 함.
   내용은 복사해 두지 않음(원본만). Drive에서 찾기는 BSGC-Backup 아래만. 상태: it.drive = {id, name, mod, gone, outside, at} — 바뀐 경우에만 저장 */
function libDriveId(url){ const u = String(url || ''); const m = u.match(/\/(?:d|folders)\/([A-Za-z0-9_-]{10,})/) || u.match(/[?&]id=([A-Za-z0-9_-]{10,})/); return m ? m[1] : ''; }
function libStHTML(x){
  const d = x.drive; if(!d) return '';
  if(d.gone) return '<div class="lib-st bad">원본 없음(삭제·이동) — 링크를 고치세요</div>';
  if(d.outside) return `<div class="lib-st">BSGC-Backup 밖 원본${d.mod ? ' · 원본 수정 ' + esc(d.mod.slice(0, 10)) : ''}</div>`;
  return `<div class="lib-st">원본 수정 ${esc(String(d.mod || '').slice(0, 10))}${d.name && d.name !== x.title ? ` · Drive 이름 ‘${esc(d.name)}’` : ''}</div>`;
}
function libDup(it, url){ const id = libDriveId(url); if(!id) return null; return (db.library || []).find(z => z !== it && libDriveId(z.url) === id) || null; }
let libChecking = false;
async function libCheck(silent){
  const cfg = typeof syncCfg === 'function' ? syncCfg() : null, L = (db.library || []).filter(x => libDriveId(x.url));
  if(!cfg || !L.length || libChecking) return;
  libChecking = true;
  try{
    const res = await gasGet(cfg, {libmeta:[...new Set(L.map(x => libDriveId(x.url)))].join(',')});
    if(!res || !res.ok){ if(!silent) toast('원본 확인 실패: ' + ((res && res.error) || '응답 없음') + ' (Apps Script 새 판 배포 필요할 수 있음)'); return; }
    const by = {}; (res.items || []).forEach(y => by[y.id] = y); let ch = 0;
    L.forEach(x => { const y = by[libDriveId(x.url)]; if(!y) return; const nd = {id:y.id, name:y.name || '', mod:y.modified || '', gone:!!y.gone, outside:!!y.outside};
      const o = x.drive || {}; if(o.name !== nd.name || o.mod !== nd.mod || !!o.gone !== nd.gone || !!o.outside !== nd.outside){ x.drive = {...nd, at:today()}; ch++; } });
    db.settings.libCheckAt = today();
    if(ch) commit(); if(!silent) toast(`원본 ${L.length}건 확인${ch ? ` — 바뀐 것 ${ch}건 반영` : ''}${L.filter(x => (x.drive || {}).gone).length ? ` · 원본 없음 ${L.filter(x => (x.drive || {}).gone).length}건` : ''}`);
    if(route.name === 'library') renderView();
  }catch(e){ if(!silent) toast('원본 확인 실패: ' + e.message); }
  finally{ libChecking = false; }
}
function viewLibrary(){
  if(db.settings.libCheckAt !== today()) setTimeout(() => libCheck(true), 400);   // 하루 한 번 저절로
  const L = db.library || [], cats = ['전체', ...LIB_CATS.filter(k => L.some(x => x.cat === k))];
  return `<header class="client-head"><div><h2>자료실</h2><p class="client-meta">서류 양식·선사 자료·주요 HS·인코텀즈·국가별 요건 등 ${L.length}건 — 파일은 Drive에 두고 여기엔 링크만 모읍니다</p></div>
      <div class="client-act"><button class="ghost" data-lib-check>원본 확인</button><button class="primary" data-lib-edit="">자료 추가</button></div></header>
    <div class="chips">${cats.map(k => `<button class="chip${k === libCat ? ' on' : ''}" data-lib-cat="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    <div class="filters"><input id="libQ" type="search" placeholder="자료 이름·설명으로 찾기" style="max-width:420px"></div>
    <div id="libTable">${libTable()}</div>
    <p class="hint">업체별 위임장·사업자등록증은 업체 화면의 ‘위임장’ 패널에, 사건별 선사 자료(A/N·D/O·운임 등)는 그 기록의 메일·자료에 둡니다(기록 아래 ‘선사 자료’ 줄). 여기에는 공용 양식·참고 자료의 Drive 원본 링크만 — 내용이 바뀌면 Drive 파일을 고치고, 원본이 옮겨져 ‘원본 없음’이 뜨면 링크만 고치세요.</p>`;
}
function openLib(x){
  const isNew = !x, it = x || {id:uid(), cat:libCat !== '전체' ? libCat : LIB_CATS[0], title:'', url:'', note:''};
  openDialog({
    title:isNew ? '자료 추가' : '자료 수정',
    body:`<div class="row2"><label>구분<select name="cat">${opts(LIB_CATS, it.cat)}</select></label><label>이름<input name="title" required value="${esc(it.title)}"></label></div>
      <label>Drive 링크 (폴더나 파일)<input name="url" value="${esc(it.url || '')}" placeholder="https://drive.google.com/…"></label>
      <div class="btn-row"><input data-x="libQ" placeholder="Drive(BSGC-Backup)에서 이름으로 찾기" style="flex:1"><button type="button" class="ghost" data-x="libFind">Drive에서 찾기</button></div><div data-x="libRes"></div>
      <label>설명<textarea name="note" rows="3" placeholder="언제 쓰는지, 최종 확인일 등">${esc(it.note || '')}</textarea></label>`,
    onSave(fd){
      const v = k => String(fd.get(k) || '').trim(), url = v('url');
      if(url && !safeUrl(url)){ toast('https로 시작하는 링크를 넣어 주세요.'); return false; }
      const dup = libDup(it, url); if(dup){ toast(`같은 Drive 원본이 이미 ‘${dup.title}’(${dup.cat})로 연결돼 있습니다 — 그 자료를 고쳐 주세요.`); return false; }
      if(libDriveId(url) !== libDriveId(it.url)) delete it.drive;
      Object.assign(it, {cat:v('cat'), title:v('title'), url, note:v('note'), at:nowIso(), by:me ? me.id : '', updatedAt:nowIso()});
      db.library = db.library || []; if(isNew) db.library.push(it); toast('저장했습니다.');
    },
    onDelete:isNew ? null : () => { if(!confirm(`‘${it.title}’ 링크를 지울까요? (Drive 파일은 그대로)`)) return false; db.library = db.library.filter(z => z !== it); },
    onOpen(f){
      const q = f.querySelector('[data-x="libQ"]'), out = f.querySelector('[data-x="libRes"]');
      const run = async () => {
        const cfg = typeof syncCfg === 'function' ? syncCfg() : null, t = q.value.trim() || f.elements.title.value.trim();
        if(!cfg){ out.innerHTML = '<p class="hint">이 PC에 Apps Script 주소·토큰이 없어 찾을 수 없습니다. 링크를 붙여 넣어 주세요.</p>'; return; }
        if(t.length < 2){ out.innerHTML = '<p class="hint">두 글자 이상 넣어 주세요.</p>'; return; }
        out.innerHTML = '<p class="hint">찾는 중…</p>';
        try{
          const res = await gasGet(cfg, {libfind:t});
          if(!res || !res.ok){ out.innerHTML = `<p class="hint">${esc((res && res.error) || '찾지 못했습니다')} (Apps Script 새 판 배포 필요할 수 있음)</p>`; return; }
          out.innerHTML = (res.items || []).length ? `<div class="lib-pick">${res.items.map((y, i) => `<button type="button" class="ghost" data-i="${i}">${y.folder ? '📁 ' : ''}${esc(y.name)} <span class="hint">${esc(String(y.modified || '').slice(0, 10))}${libDup(it, y.url) ? ' · 이미 연결됨' : ''}</span></button>`).join('')}</div>` : '<p class="hint">BSGC-Backup 안에서 찾지 못했습니다.</p>';
          out.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const y = res.items[+b.dataset.i]; f.elements.url.value = y.url; if(!f.elements.title.value.trim()) f.elements.title.value = y.name.replace(/\.[a-z0-9]{2,5}$/i, ''); out.innerHTML = `<p class="hint">고름: ${esc(y.name)}</p>`; });
        }catch(e){ out.innerHTML = `<p class="hint">찾지 못했습니다: ${esc(e.message)}</p>`; }
      };
      f.querySelector('[data-x="libFind"]').onclick = run;
      q.addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); run(); } });
    }
  });
}

/* ---------- 12/09 수수료 요율표: 통관·C/O·FTA 사후적용·환급·검사 등 표준 요율 + 업체별 요율 + 통관수수료 계산 기준 ---------- */
function viewRates(){
  const T = (db.rateTable || {}).rows || [], cl = sortedClients().filter(c => (c.rates || []).length);
  const ps = db.settings.feeProfiles || [];
  return `<header class="client-head"><div><h2>수수료 요율표</h2><p class="client-meta">표준 요율 ${T.length}개 · 업체별 요율 ${cl.length}곳 · 통관수수료 계산 기준 ${ps.length}개</p></div>
      <div class="client-act">${isAdmin() ? '<button class="primary" data-rates-edit="">표준 요율 고치기</button>' : ''}<button class="ghost" data-go="tools">통관수수료 계산</button></div></header>
    <section class="items"><div class="sec-head"><h3>표준 요율</h3>${(db.rateTable || {}).at ? `<span class="hint">${esc(String(db.rateTable.at).slice(0, 10))} ${esc(accountName(db.rateTable.by || ''))} 수정</span>` : ''}</div>
      ${T.length ? RATE_CATS.concat(['']).map(k => { const rs = T.filter(x => (x.cat || '') === k); return rs.length ? `<h4 class="sub">${esc(k || '구분 없음')}</h4>${rateRowsHTML(rs)}` : ''; }).join('') : `<p class="empty">${isAdmin() ? '‘표준 요율 고치기’로' : '관리자가'} 통관·C/O·FTA 사후적용·검사비 환급 등의 요율을 넣으면 여기서 봅니다.</p>`}</section>
    <section class="items"><div class="sec-head"><h3>업체별 요율 <span class="cnt">${cl.length}곳</span></h3></div>
      ${cl.length ? cl.map(c => `<h4 class="sub"><button class="linkish" data-go="client" data-id="${esc(c.id)}">${esc(c.name)}</button></h4>${rateRowsHTML(c.rates)}`).join('') : '<p class="empty">업체 화면 › ‘수수료 요율’ 패널에서 업체별 요율을 따로 정할 수 있습니다(관리자).</p>'}</section>
    ${ps.length ? `<section class="items"><div class="sec-head"><h3>통관수수료 계산 기준 <span class="cnt">${ps.length}개</span></h3></div><div class="table-wrap"><table class="grid"><thead><tr><th>이름</th><th>구분</th><th>기준</th></tr></thead><tbody>${ps.map(p => `<tr><td>${esc(p.name)}${p.note ? `<div class="hint">${esc(p.note)}</div>` : ''}</td><td>${esc(p.kind || '')}</td><td>${esc(feeProfileText(p))}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
}
