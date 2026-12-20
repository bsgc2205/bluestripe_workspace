'use strict';
/* ---------- events ---------- */
const CLICK_SEL = '[data-lib-check],[data-recon-ok],[data-expstmt-set],[data-lib-edit],[data-lib-cat],[data-terms-edit],[data-poa-edit],[data-rates-edit],[data-cc-edit],[data-mail-sort],[data-mail-pin],[data-intake-redo],[data-cpanel],[data-type-set],[data-type-ok],[data-exp-f],[data-ship-set],[data-dl-ext],[data-pay-set],[data-cc-ok],[data-kw-del],[data-proc-page],[data-home-tab],[data-home-page],[data-act-page],[data-chk-later],[data-chk-unlater],[data-chk-tab],[data-chk-page],[data-mail-unignore],[data-pend-undrop],[data-conf-ok],[data-conf-theirs],[data-mail-mv],[data-file-mv],[data-pend-rec],[data-rdup-merge],[data-rdup-swap],[data-rdup-no],[data-rdup-undo],[data-bill-set],[data-fwd-move],[data-clist-fwd],[data-act-more],[data-crec-more],[data-client-dup],[data-client-unmerge],[data-dl-done],[data-today-mine],[data-amode],[data-asort],[data-man-scope],[data-mail-audit],[data-ext-items],[data-ext-all],[data-api-ping],[data-law-check],[data-alert-done],[data-alert-all],[data-man-open],[data-kc-check],[data-sim-copy],[data-inq-new],[data-inq-edit],[data-inq-rec],[data-inq-topic],[data-inq-hs],[data-req-badge],[data-pp-apply],[data-pp-drop],[data-man-draft],[data-man-review],[data-man-print],[data-mail-old-clear],[data-mail-backfill],[data-unstage],[data-stage],[data-intake-undo],[data-client-ext],[data-undo-auto],[data-copy-case],[data-sug],[data-sug-off],[data-mine],[data-mail-attach],[data-collect-now],[data-pend-apply],[data-pend-drop],[data-bl-q],[data-biz-import],[data-scan],[data-cc-del],[data-contact-new],[data-contact-edit],[data-contact-cat],[data-fee-new],[data-fee-edit],[data-fee-copy],[data-bl-go],[data-bl-cargo],[data-acct-new],[data-acct-edit],[data-letter],[data-go],[data-new-rec],[data-edit-rec],[data-complete],[data-reflect],[data-new-proc],[data-edit-proc],[data-start-proc],[data-new-client],[data-edit-client],[data-new-item],[data-edit-item],[data-chip],[data-month],[data-csv],[data-mail-load],[data-mail-make],[data-mail-ignore],[data-mail-client],[data-mail-to],[data-open-data],.rec-sum';
document.addEventListener('click', e => { if(e.target.closest('summary button, summary a')) e.preventDefault(); }, true);
document.addEventListener('change', e => { if(e.target && e.target.tagName === 'SELECT') e.target.dataset.touched = '1'; }, true);   // 다시 그려도 사람이 고른 값 유지 (11/15 b)   // 11/15: 행 요약 안의 버튼은 펼치기와 따로
document.addEventListener('click', e => {
  const t = e.target.closest(CLICK_SEL);
  if(!t || !db || t.closest('dialog')) return;
  if(t.classList.contains('rec-sum')){t.classList.toggle('open'); return;}
  const d = t.dataset;
  const curClient = route.name === 'client' ? route.id : '';
  const curType = typeFilter !== '전체' ? typeFilter : '';
  const findRec = id => db.records.find(r => r.id === id);
  if('reconOk' in d){ const r = findRec(d.reconOk); if(r){ r.reconOk = {at:today(), by:me ? me.id : ''}; addHist(r, '누락 대조: 근거를 직접 확인함'); r.updatedAt = nowIso(); commit(); toast('직접 확인으로 표시했습니다.'); } return; }   // 12/20 P1
  if('expstmtSet' in d){ const [cid, ym] = d.expstmtSet.split('|'), c = db.clients.find(x => x.id === cid); if(c){ db.expStmt = db.expStmt || {}; const o = db.expStmt[cid] = db.expStmt[cid] || {}, x = o[ym] = o[ym] || {at:today(), mid:'', subj:'직접 표시', sends:[]}; x.sends = x.sends || []; x.sends.push({at:today(), mid:'', subj:'직접 표시', decls:[], manual:true, by:me ? me.id : ''}); if(typeof expStmtScan === 'function') expStmtScan(); commit(); toast(`${c.name} ${+ym.slice(5)}월 수출내역서를 보냄으로 표시했습니다.`); } return; }   // 12/20 ②
  if('dlDone' in d){const [rid, did] = d.dlDone.split('|'), r = findRec(rid), dl = r && (r.deadlines || []).find(x => x.id === did); if(dl){ dl.done = true; dl.doneAt = today(); addHist(r, `기한 처리: ${dl.kind} ${dl.due}`); commit(); toast(`‘${dl.kind}’을(를) 처리 완료로 표시했습니다.`); } return;}
  if('todayMine' in d){todayMine = !todayMine; render(); return;}
  if('amode' in d){activeMode = d.amode; renderView(); return;}
  if('asort' in d){activeSort = activeSort.k === d.asort ? {k:d.asort, dir:-activeSort.dir} : {k:d.asort, dir:1}; renderView(); return;}
  if('manScope' in d){manualScope = d.manScope; manPage = 0; manSel = ''; renderView(); return;}
  if('mailAudit' in d){openAudit(); return;}
  if('extItems' in d){const ids = d.extItems.split(','); checkItemsExt(db.items.filter(i => ids.includes(i.id)), false); return;}
  if('extAll' in d){const due = db.items.filter(i => itemReqs(i).length && (!i.ext || daysLeft(String(i.ext.at).slice(0, 10)) < -30)).slice(0, 30); if(!due.length){ toast('30일 안에 모두 확인했거나, HS 10단위·CAS·원재료명이 있는 품목이 없습니다.'); return; } db.settings.extPause = ''; checkItemsExt(due, false); return;}
  if('apiPing' in d){openApiPing(); return;}
  if('lawCheck' in d){db.settings.extPause = ''; checkLaws(false); return;}
  if('alertDone' in d){const a = (db.alerts || []).find(x => x.id === d.alertDone); if(a){ a.status = 'done'; a.doneAt = nowIso(); a.doneBy = me ? me.id : ''; commit(); } return;}
  if('alertAll' in d){if(confirm('열린 알림을 모두 확인함으로 바꿀까요?')){ openAlerts().forEach(a => { a.status = 'done'; a.doneAt = nowIso(); a.doneBy = me ? me.id : ''; }); commit(); } return;}
  if('manOpen' in d){const p = db.procedures.find(x => x.id === d.manOpen); manSel = p ? p.id : ''; manTab = 'list'; manualQ = ''; $('#q').value = ''; go('manual'); return;}
  if('simCopy' in d){const [rid, sid] = d.simCopy.split('|'), r = findRec(rid), src = findRec(sid); if(r && src){ const n = copyFromRecord(r, src); openCk.add(rid); commit(); toast(n ? `${src.caseNo || src.title}의 단계·서류 ${n}개를 체크리스트에 더했습니다.` : '이미 모두 들어 있습니다.'); } return;}
  if('inqNew' in d){openInquiry(null, {rec: d.inqNew ? findRec(d.inqNew) : null}); return;}
  if('inqEdit' in d){const q = (db.inquiries || []).find(x => x.id === d.inqEdit); if(q) openInquiry(q); return;}
  if('inqRec' in d){const r = findRec(d.inqRec); inqQ = ''; inqTopic = ''; $('#q').value = ''; go('inquiries'); if(r){ const qs = (db.inquiries || []).filter(x => x.recId === r.id); if(qs.length === 1) openInquiry(qs[0]); } return;}
  if('inqTopic' in d){inqTopic = d.inqTopic; renderView(); return;}
  if('inqHs' in d){inqQ = d.inqHs; inqTopic = ''; $('#q').value = ''; go('inquiries'); return;}
  if('reqBadge' in d){itemBadge = d.reqBadge; renderView(); return;}
  if('collectNow' in d){runCollect(true); return;}
  if('confOk' in d || 'confTheirs' in d){const x = (db.syncConflicts || []).find(y => y.id === (d.confOk || d.confTheirs)); if(!x) return;
    const m = /^\/records\/([^/]+)\//.exec(x.path), r = m && findRec(m[1]);
    if('confTheirs' in d){
      if(x.del){ if(!isAdmin() && /^\/records\/[^/]+$/.test(x.path)){ toast('기록 삭제는 관리자만 할 수 있습니다.'); return; } setByPath(db, x.path, undefined); if(r && db.records.includes(r)){ addHist(r, `동시 수정 정리: ${x.path.split('/').slice(3).join('/') || '기록'} 지움`); r.updatedAt = nowIso(); } }
      else if(!setByPath(db, x.path, x.theirs)){ toast('그 항목이 지워져 바꿀 수 없습니다.'); } else if(r){ addHist(r, `동시 수정 정리: 다른 PC 값으로 — “${String(x.theirs).slice(0, 40)}”`); r.updatedAt = nowIso(); } }
    x.done = 'confTheirs' in d ? 'theirs' : 'mine'; x.doneAt = nowIso(); x.doneBy = me ? me.id : ''; commit(); return;}
  if('typeSet' in d){const [rid, ty] = d.typeSet.split('|'), r = findRec(rid); if(r){ const old = r.type; retypeRecord(r, ty, '확인함에서 직원 확정'); r.history.push({at:nowIso(), by:me ? me.id : '', text:`유형 ${old} → ${ty} (확인함)`}); commit(); toast(`${ty}로 바꿨습니다.`); } return;}
  if('typeOk' in d){const r = findRec(d.typeOk); if(r){ delete r.typeChk; r.history.push({at:nowIso(), by:me ? me.id : '', text:`유형 ${r.type} 맞음 (확인함) — 유형 → 유지`}); r.updatedAt = nowIso(); commit(); } return;}
  if('expF' in d){expF = d.expF; activePage = 0; renderView(); return;}
  if('shipSet' in d){const r = findRec(d.shipSet); if(r) openShipDialog(r); return;}
  if('paySet' in d){const r = findRec(d.paySet); if(r) openPayDialog(r); return;}
  if('dlExt' in d){const [rid, did] = d.dlExt.split('|'), r = findRec(rid), dl = r && (r.deadlines || []).find(x => x.id === did); if(!dl) return;
    const v = prompt(`적재기한 연장 승인 날짜 (YYYY-MM-DD)\n지금: ${dl.due} (${(typeof DL_SRC !== 'undefined' && DL_SRC[dl.src || 'calc']) || ''})`, dl.due); if(!v) return;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(v.trim())){ toast('날짜를 YYYY-MM-DD로 넣어 주세요.'); return; }
    addHist(r, `적재기한 연장 승인 입력: ${dl.due} → ${v.trim()}${me ? ` (${me.name})` : ''}`); dl.due = v.trim(); dl.src = 'ext'; r.updatedAt = nowIso(); commit(); toast('연장 승인 날짜로 바꿨습니다.'); return;}
  if('ccOk' in d){const [cid, em] = d.ccOk.split('|'), c = db.clients.find(x => x.id === cid), p = c && (c.contacts || []).find(x => x.email === em); if(p){ p.st = 'ok'; p.by = me ? me.id : ''; commit(); toast('업체 담당자로 확정했습니다. 이 주소로 오는 메일은 이 업체로 알아봅니다.'); } return;}
  if('kwDel' in d){const [cid, k] = d.kwDel.split('|'), c = db.clients.find(x => x.id === cid); if(c){ c.keyword = String(c.keyword || '').split(/[,;\n]/).map(x => x.trim()).filter(x => x && x.toLowerCase() !== String(k).toLowerCase()).join(', '); c.learned = (c.learned || []).filter(x => x.key !== k); c.kwOff = [...new Set([...(c.kwOff || []), k])]; c.updatedAt = nowIso(); commit(); toast(`검색어 ${k}를 뺐습니다. 다시 배우지 않습니다.`); } return;}
  if('procPage' in d){procPage = Math.max(0, Number(d.procPage)); renderView(); return;}
  if('homeTab' in d){homeTab = d.homeTab; homePage = 0; renderView(); return;}
  if('homePage' in d){homePage = Math.max(0, Number(d.homePage)); renderView(); window.scrollTo(0, 0); return;}
  if('actPage' in d){activePage = Math.max(0, Number(d.actPage)); renderView(); window.scrollTo(0, 0); return;}
  if('mailMv' in d){openMailMove(...d.mailMv.split('|')); return;}
  if('fileMv' in d){openFileMove(...d.fileMv.split('|')); return;}
  if('pendRec' in d){const i = pendIdx(d.pendRec), s = [...document.querySelectorAll('[data-pend-cand]')].find(x => x.dataset.pendCand === d.pendRec); if(i >= 0 && s) applyPendingRec(i, s.value); return;}
  if('pendApply' in d){const i = pendIdx(d.pendApply), s = [...document.querySelectorAll('[data-pend-client]')].find(x => x.dataset.pendClient === d.pendApply); if(i >= 0 && s) applyPending(i, s.value); return;}
  if('pendDrop' in d){const pi = pendIdx(d.pendDrop); if(pi < 0) return; const x = db.collectPending.splice(pi, 1)[0]; if(x){ db.collectDropped = [...(db.collectDropped || []), {...x, droppedAt:nowIso(), droppedBy:me ? me.name || me.id : ''}].slice(-300); } commit(); toast('업무 아님으로 뺐습니다. 확인함 ‘나중에·제외’ 탭에서 복구할 수 있습니다.'); return;}
  if('pendUndrop' in d){const [id, dn] = d.pendUndrop.split('|'), i = (db.collectDropped || []).findIndex(x => x.id === id && (x.declNo || '') === dn); if(i >= 0){ const x = db.collectDropped.splice(i, 1)[0]; delete x.droppedAt; delete x.droppedBy; db.collectPending.push(x); commit(); toast('미분류 자료로 되돌렸습니다.'); } return;}
  if('chkLater' in d){openCheckLater(d.chkLater); return;}
  if('chkUnlater' in d){if(db.checkLater) delete db.checkLater[d.chkUnlater]; commit(); return;}
  if('chkTab' in d){checkTab = d.chkTab; checkPage = 0; renderView(); return;}
  if('chkPage' in d){checkPage = Math.max(0, Number(d.chkPage)); renderView(); window.scrollTo(0, 0); return;}
  if('libCheck' in d){ libCheck(false); return; }   // 12/20 P2-2 자료실 원본 확인
  if('libEdit' in d){ openLib(d.libEdit ? (db.library || []).find(x => x.id === d.libEdit) : null); return; }   // 12/09 자료실·위임장·거래 조건·요율
  if('libCat' in d){ libCat = d.libCat; renderView(); return; }
  if('termsEdit' in d){ const c = db.clients.find(x => x.id === d.termsEdit); if(c) openClientTerms(c); return; }
  if('poaEdit' in d){ const [cid, pid] = d.poaEdit.split('|'), c = db.clients.find(x => x.id === cid); if(c) openPoa(c, pid ? (c.poa || []).find(x => x.id === pid) : null); return; }
  if('ratesEdit' in d){ if(!isAdmin()){ toast('요율은 관리자만 고칠 수 있습니다.'); return; } const c = d.ratesEdit ? db.clients.find(x => x.id === d.ratesEdit) : null;
    if(c) openRateRows(`${c.name} 수수료 요율`, c.rates || [], rows => { c.rates = rows; c.ratesAt = nowIso(); c.updatedAt = nowIso(); });
    else openRateRows('표준 수수료 요율', (db.rateTable || {}).rows || [], rows => { db.rateTable = {rows, at:nowIso(), by:me ? me.id : ''}; }); return; }
  if('mailSort' in d){ try{ localStorage.setItem('bsgc-mailsort', mailSortNew() ? 'old' : 'new'); }catch(e){} renderView(); return; }   // 12/09
  if('mailPin' in d){ const [rid, mid] = d.mailPin.split('|'), r = findRec(rid); if(r){ const on = r.pinMail !== mid; if(on) r.pinMail = mid; else delete r.pinMail; addHist(r, on ? `대표 메일 고정: ${((r.mails || []).find(m => m.id === mid) || {}).subject || ''}` : '대표 메일 고정 해제'); r.updatedAt = nowIso(); commit(); } return; }
  if('intakeRedo' in d){ const x = (db.intakeUndone || []).find(z => z.id === d.intakeRedo); if(x){ const ids = new Set(x.mails); db.mailSeen = (db.mailSeen || []).filter(id => !ids.has(id)); db.intakeUndone = db.intakeUndone.filter(z => z !== x); commit(); toast('메일을 접수 전으로 돌렸습니다. 확인함 ‘미연결 메일’에서 새로 접수하거나 다른 기록에 붙이세요(자동 접수는 다시 하지 않음).'); } return; }   // 12/09
  if('mailUnignore' in d){const t = threadsOf((mailCache || []).filter(m => (db.mailIgnored || []).includes(m.id))).find(x => x.key === d.mailUnignore); if(t){ const ids = new Set(t.ms.map(m => m.id)); db.mailIgnored = db.mailIgnored.filter(id => !ids.has(id)); db.mailSeen = (db.mailSeen || []).filter(id => !ids.has(id)); commit(); toast('메일을 다시 확인함에 올렸습니다.'); } return;}
  if('blQ' in d){blInline(d.blQ); return;}
  if('bizImport' in d){bizImport(); return;}
  if('scan' in d){scanContacts(d.scan); return;}
  if('ccDel' in d){const [cid, em] = d.ccDel.split('|'); const c = db.clients.find(x => x.id === cid); if(c && em){c.contacts = (c.contacts || []).filter(p => (p.email || p.id) !== em); commit();} return;}
  if('ccEdit' in d){ const [cid, k] = d.ccEdit.split('|'); const c = db.clients.find(x => x.id === cid); if(c) openClientContact(c, k ? (c.contacts || []).find(p => (p.email || p.id) === k) : null); return; }   // 12/09
  if('contactNew' in d){openContact(null); return;}
  if('contactEdit' in d){openContact(db.contacts.find(x => x.id === d.contactEdit)); return;}
  if('contactCat' in d){contactCat = d.contactCat; renderView(); return;}
  if('feeNew' in d){openFeeProfile(null); return;}
  if('feeEdit' in d){openFeeProfile(db.settings.feeProfiles.find(x => x.id === d.feeEdit)); return;}
  if('feeCopy' in d){const el = $('#feeOut table'); if(el && navigator.clipboard) navigator.clipboard.writeText(el.innerText).then(() => toast('복사했습니다.'), () => toast('복사하지 못했습니다.')); return;}
  if('blGo' in d){const bl = $('#blNo').value.trim().toUpperCase(); if(!bl){toast('B/L 번호를 넣어 주세요.'); return;} queryBl({bl, blType:$('#blType').value, year:$('#blYear').value}); return;}
  if('blCargo' in d){queryBl({cargMtNo: d.blCargo}); return;}
  if('acctNew' in d){openAccount(null); return;}
  if('acctEdit' in d){openAccount(accounts.find(x => x.id === d.acctEdit)); return;}
  if('letter' in d && !('go' in d)){openLetter('client' in d ? d.client : curClient); return;}
  if('autoOpen' in d) activeAutoOpen = true;
  if('go' in d){$('#q').value = ''; go(d.go, d.id); if('autoOpen' in d){ activeAutoOpen = false; const b = document.getElementById('autoDoneBox'); if(b) b.scrollIntoView({block:'center'}); } }
  else if('newRec' in d) openRecord(null, {clientId: 'client' in d ? d.client : curClient, type: curType, status: d.status || '완료'});
  else if('editRec' in d) openRecord(findRec(d.editRec));
  else if('complete' in d) openRecord(findRec(d.complete), {complete:true});
  else if('reflect' in d) openReflect(findRec(d.reflect));
  else if('newProc' in d) openProc(null, {clientId: 'client' in d ? d.client : curClient, type: curType});
  else if('editProc' in d) openProc(db.procedures.find(p => p.id === d.editProc));
  else if('startProc' in d){const p = db.procedures.find(x => x.id === d.startProc); openRecord(null, {clientId: p.clientId || curClient, type: p.type, status:'진행중', procId: p.id});}
  else if('newClient' in d) openClient(null);
  else if('clientDup' in d) openClientDup();
  else if('rdupMerge' in d || 'rdupSwap' in d){ const [k, o] = (d.rdupMerge || d.rdupSwap).split('|'), rk = findRec(k), ro = findRec(o); if(rk && ro && confirm(`‘${ro.title}’을(를) ‘${rk.title}’에 합칩니다. 메일·자료·단계·이력이 한 기록에 모입니다(확인 알림에서 되돌리기 가능).`)){ mergeRecords(k, o); commit(); toast('기록을 합쳤습니다.'); } }
  else if('rdupNo' in d){ db.settings.recNotDup = [...new Set([...(db.settings.recNotDup || []), dupPairKey(...d.rdupNo.split('|'))])]; commit(); toast('다른 건으로 표시했습니다.'); }
  else if('rdupUndo' in d){ if(confirm('기록 합치기를 되돌릴까요? 합친 기록은 합치기 직전 상태로 돌아갑니다(그 뒤 고친 내용은 없어짐).')){ if(unmergeRecords(d.rdupUndo)){ commit(); toast('되돌렸습니다.'); } else toast('되돌리지 못했습니다.'); } }
  else if('billSet' in d){ const [id, v] = d.billSet.split('|'), r = findRec(id); if(r){ const was = r.billTo ? `${billLabel(r)}(${typeof billStOf === 'function' ? ST_LAB[billStOf(r)] : ''})` : '미정'; if(typeof setBill === 'function') setBill(r, v, 'manual', null, 'sure', '직접 지정'); else { r.billTo = v; r.billBy = 'manual'; } addHist(r, `청구처: ${was} → ${billLabel(r)} (수동 확인 — 직접 지정)`); r.updatedAt = nowIso(); commit(); toast(`청구처를 ${billLabel(r)}로 정했습니다.`); } }
  else if('fwdMove' in d) openFwdMove(d.fwdMove);
  else if('clistFwd' in d){ clientListByFwd = !clientListByFwd; renderView(); }
  else if('actMore' in d){ activePage++; renderView(); }
  else if('crecMore' in d){ clientRecLimit[d.crecMore] = (clientRecLimit[d.crecMore] || REC_DONE_TOP) + 20; renderView(); }
  else if('cpanel' in d){ const [cid, k] = d.cpanel.split('|'); const on = cpanelToggle(cid, k); renderView(); if(on){ const el = document.querySelector(`.cpanel[data-cp="${k}"]`); if(el) el.scrollIntoView({block:'nearest', behavior:'smooth'}); } }   // 11/22 c
  else if('clientUnmerge' in d){ const lg = (db.clientMergeLog || []).find(x => x.id === d.clientUnmerge); if(lg && confirm(`‘${lg.gone.name}’을(를) 다시 나눌까요? 합칠 때 옮긴 기록·품목 등은 ‘${lg.gone.name}’으로 돌아가고, 합친 뒤 새로 생긴 자료는 지금 업체에 남습니다.`)){ if(unmergeClients(lg.id)){ commit(); toast(`‘${lg.gone.name}’을(를) 다시 나눴습니다.`); } else toast('되돌리지 못했습니다(이미 같은 업체가 있음).'); } }
  else if('editClient' in d) openClient(db.clients.find(c => c.id === d.editClient));
  else if('newItem' in d) openItem(null, d.client || curClient);
  else if('editItem' in d) openItem(db.items.find(i => i.id === d.editItem));
  else if('chip' in d){typeFilter = d.chip; renderView();}
  else if('month' in d){rptMonth = d.month; renderView();}
  else if('csv' in d) exportCsv(d.csv);
  else if('mailLoad' in d) loadMail(true);
  else if('mailMake' in d){const t = findThread(d.mailMake); if(t){ if(threadFlags(t).ref && typeof autoLog === 'function') autoLog('refUsed'); openRecord(null, {thread:t, status:'진행중'}); }}
  else if('mailAttach' in d){const t = findThread(d.mailAttach); if(t){ if(threadFlags(t).ref && typeof autoLog === 'function') autoLog('refUsed'); openAttachMail(t); }}
  else if('mailClient' in d){const t = findThread(d.mailClient); if(t) openMailClient(t);}
  else if('mailTo' in d){const [k, rid] = d.mailTo.split('|'); mailToRecord(k, rid);}
  else if('mailIgnore' in d){const t = findThread(d.mailIgnore); if(t){ db.mailIgnored = [...(db.mailIgnored || []), ...t.ms.map(m => m.id)].slice(-5000); t.ms.forEach(m => seeMail(m.id)); } commit(); toast('업무 아님으로 뺐습니다. 확인함 ‘나중에·제외’ 탭에서 복구할 수 있습니다.');}
  else if('mailBackfill' in d) backfillIntake();
  else if('copyCase' in d){const s = `[${d.copyCase}]`; (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(() => toast(`${s} 복사함. 메일 제목에 붙여 넣으면 이 기록에 자동 연결됩니다.`), () => toast(s));}
  else if('sug' in d){const [rid, key] = d.sug.split('|'); const r = findRec(rid); if(r) applySuggestion(r, d.sug.slice(rid.length + 1));}
  else if('sugOff' in d){const rid = d.sugOff.split('|')[0], r = findRec(rid); if(r){ r.sugOff = [...new Set([...(r.sugOff || []), d.sugOff.slice(rid.length + 1)])].slice(-50); commit(); }}
  else if('mine' in d){mineOnly = !mineOnly; renderView();}
  else if('kcCheck' in d){kcCheck(d.kcCheck);}
  else if('ppApply' in d){const pp = (db.procProposals || []).find(x => x.id === d.ppApply); if(pp && applyProposal(pp, readPick(pp.id))){ commit(); toast('절차에 반영했습니다. 개정 이력에 남았습니다.'); } else toast('고른 항목이 없습니다.');}
  else if('ppDrop' in d){const pp = (db.procProposals || []).find(x => x.id === d.ppDrop); if(pp){ pp.status = 'dropped'; commit(); }}
  else if('manDraft' in d){const [cid, ty] = d.manDraft.split('|'), dr = draftFromRecords(cid, ty); if(!dr.steps.length){ toast('완료 기록에 공통으로 나온 단계가 없습니다. 절차를 직접 추가하세요.'); openProc(null, {clientId:cid, type:ty}); } else { db.procProposals = db.procProposals || []; db.procProposals.push({id:uid(), recId:'', caseNo:`완료 ${dr.n}건 기준`, clientId:cid, type:ty, procId:null, at:nowIso(), by:me ? me.id : '', status:'pending', add:dr.steps, skip:[], docs:[], caution:''}); commit(); toast('초안을 개정 제안에 올렸습니다. 확인 후 반영하세요.'); }}
  else if('manReview' in d){const p = db.procedures.find(x => x.id === d.manReview); if(p) openManReview(p);}
  else if('manPrint' in d){const p = db.procedures.find(x => x.id === d.manPrint); if(p) printManual(p);}
  else if('mailOldClear' in d){const isRef = d.mailOldClear === 'ref', olds = mailThreadsList().filter(t => { const f = threadFlags(t); return isRef ? !f.old && f.ref : f.old; }); if(confirm(`${isRef ? '참고 메일' : '기준일 이전 대화'} ${olds.length}건을 모두 목록에서 뺄까요? 메일 색인에는 그대로 남습니다.`)){ olds.forEach(t => t.ms.forEach(m => seeMail(m.id))); commit(); toast(`${olds.length}건을 정리했습니다.`); }}
  else if('stage' in d){const [rid, k] = d.stage.split('|'), r = findRec(rid); if(r){ setStage(r, k, today(), '직접 표시'); if(k === 'accept') setLoadDue(r, r.stage.accept); if(k === 'customs') (r.deadlines || []).filter(x => x.kind === '수출물품 적재기한').forEach(x => x.done = true); const done = autoComplete(r); commit(); toast(done ? '통관·정산이 모두 확인되어 완료 처리했습니다.' : `${stageName(r, k)}로 표시했습니다.${k === 'accept' ? ' 적재기한(수리일 + 30일)을 등록했습니다.' : ''}`); }}
  else if('clientExt' in d){ const list = d.clientExt === 'all' ? db.clients : db.clients.filter(c => c.id === d.clientExt); toast('업체 정보를 확인하는 중…'); checkClientsExt(list, false); }
  else if('intakeUndo' in d){const r = findRec(d.intakeUndo); if(r && confirm(`자동 접수된 ‘${r.title}’을(를) 취소할까요? 기록을 지우고, 이 메일 대화는 다시 접수하지 않습니다.`)){ if(typeof autoLog === 'function') autoLog('undo', 1, {how:(r.history || []).some(h => /업체 추정:/.test(h.text || ''))}); db.records = db.records.filter(x => x.id !== r.id); Object.keys(db.mailThreads || {}).forEach(k => { if(db.mailThreads[k] === r.id) delete db.mailThreads[k]; }); (r.mails || []).forEach(m => seeMail(m.id)); db.intakeOff = [...(db.intakeOff || []), ...(r.mails || []).map(m => m.id)].slice(-5000); db.intakeUndone = [...(db.intakeUndone || []), {id:r.id, title:r.title || '', clientId:r.clientId || '', type:r.type || '', mails:(r.mails || []).map(m => m.id), at:nowIso(), by:me ? me.id : ''}].slice(-300); commit(); toast('자동 접수를 취소했습니다. 잘못 눌렀으면 확인함 › 나중에·제외에서 ‘접수 전으로’를 누르세요.'); }}
  else if('unstage' in d){const [rid, k] = d.unstage.split('|'), r = findRec(rid); const nm = r ? stageName(r, k) : ''; const why = r ? askReason(`‘${r.title}’의 ${nm} 표시를 취소하는${r.autoDone ? '(자동 완료도 함께 되돌림)' : ''}`) : null; if(r && why !== null){ unsetStage(r, k, why); commit(); toast(`${nm} 표시를 취소했습니다.`); }}
  else if('undoAuto' in d){const r = findRec(d.undoAuto); if(r){ undoAuto(r); commit(); toast('진행 중으로 되돌렸습니다. 이 기록은 다시 자동 완료하지 않습니다.'); }}
  else if('openData' in d) openDataMenu();
  else if('letter' in d) openLetter('client' in d ? d.client : curClient);
});
$('#clientList').addEventListener('input', e => { if(e.target.id !== 'sideQ') return; sideQ = e.target.value; const h = $('#sideHits'); if(h) h.innerHTML = sideHitsHTML(sideQ); document.querySelectorAll('#clientList .side-sub, #clientList .side-sub + ul').forEach(x => { x.hidden = !!sideQ.trim(); }); });   // 왼쪽 업체 검색 (11/14)
$('#view').addEventListener('input', e => {
  const el = e.target;
  if(el.id === 'contactQ'){ $('#contactTable').innerHTML = contactTable(); return; }
  if(el.id === 'actQ' || el.id === 'cRecQ'){                              // 진행 중·업체 기록 검색 (11/14): 잠시 뒤 다시 그리고 입력 칸에 커서 유지
    if(el.id === 'actQ'){ activeQ = el.value; activePage = 0; } else clientRecQ = {cid:el.dataset.cid || '', q:el.value};
    const id = el.id; clearTimeout(window._aq); window._aq = setTimeout(() => { renderView(); const q = $('#' + id); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 300); return;
  }
  if(el.id === 'cItemQ'){                                                   // 업체 품목 검색 (11/13 g): 다시 그리지 않고 줄만 숨김
    clientItemQ = {cid:el.dataset.cid || '', q:el.value};
    const q = el.value.trim().toLowerCase(), sec = el.closest('section'); let n = 0;
    sec.querySelectorAll('tr[data-q]').forEach(tr => { const hit = !q || tr.dataset.q.includes(q); tr.hidden = !hit; if(hit) n++; });
    const d = sec.querySelector('details[data-items-more]'); if(d && q) d.open = true;
    const lab = sec.querySelector('[data-item-n]'); if(lab) lab.textContent = q ? `${n}개 찾음` : '';
    return;
  }
  if(el.id === 'inqQ' || el.id === 'itemQ'){ const id = el.id; if(id === 'inqQ') inqQ = el.value; else itemQ = el.value; clearTimeout(window._gq); window._gq = setTimeout(() => { renderView(); const q = $('#' + id); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 300); return; }
  if(el.id === 'manQ'){ manualQ = el.value; manPage = 0; manSel = ''; clearTimeout(window._manT); window._manT = setTimeout(() => { renderView(); const q = $('#manQ'); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 300); return; }
  if(el.id === 'kcQ'){ $('#kcTable').innerHTML = kcTableHTML(kcRowsFor(el.dataset.kcClient, el.value), false, el.value.trim() ? 10 : 5); return; }
  if(el.dataset && el.dataset.fee && el.dataset.fee !== 'pid'){
    if(el.dataset.fee === 'amount'){ const n = num(el.value); el.value = n ? n.toLocaleString('ko-KR') : ''; }
    feeState[el.dataset.fee] = el.value;
    $('#feeOut').innerHTML = feeOutHTML();
  }
});
document.addEventListener('change', e => {
  if(e.target.id === 'mailWatch' && db){ if(e.target.value){ db.settings.mailWatchFrom = e.target.value; commit(); } return; }
  if(e.target.dataset && e.target.dataset.fee === 'pid' && db){ feeState.pid = e.target.value; $('[data-own]').hidden = e.target.value !== '__own'; $('#feeOut').innerHTML = feeOutHTML(); return; }
  const el = e.target;
  if(!db || el.closest('dialog')) return;
  if(el.matches('[data-ck]')){
    const [rid, kind, i] = el.dataset.ck.split('|');
    const r = db.records.find(x => x.id === rid); if(!r) return;
    const x = (kind === 'c' ? r.checklist : r.docs)[Number(i)]; if(!x) return;
    if(!el.checked && x.auto) x.autoOff = true;                         // 자동 체크를 해제하면 다시 자동 체크하지 않음
    delete x.auto;
    x.done = el.checked; x.doneAt = el.checked ? today() : null; if(el.checked) delete x.na; r.updatedAt = nowIso();
    openCk.add(rid); commit();
  } else if(el.matches('[data-dl]')){
    const [rid, did] = el.dataset.dl.split('|');
    const r = db.records.find(x => x.id === rid); const dl = r && r.deadlines.find(x => x.id === did); if(!dl) return;
    dl.done = true; dl.doneAt = today(); commit(); toast(`‘${dl.kind}’을(를) 처리 완료로 표시했습니다.`);
  } else if(el.id === 'sType'){sOpt.type = el.value; renderView();}
  else if(el.id === 'sSpecial'){sOpt.special = el.checked; renderView();}
  else if(el.id === 'rptMonth' && el.value){rptMonth = el.value; renderView();}
});
document.addEventListener('toggle', e => {
  const el = e.target;
  if(el.matches && el.matches('details[data-ck-rec]')){const id = el.dataset.ckRec; el.open ? openCk.add(id) : openCk.delete(id);}
  if(el.matches && el.matches('details[data-more-rec]')){const id = el.dataset.moreRec; el.open ? moreOpen.add(id) : moreOpen.delete(id);}
  if(el.matches && el.matches('details[data-items-more]')){const id = el.dataset.itemsMore; el.open ? itemMoreOpen.add(id) : itemMoreOpen.delete(id);}
  if(el.matches && el.matches('details[data-lazy]') && el.open){ const b = el.querySelector('.lazy-body'); if(b && !b.childElementCount) b.innerHTML = lazyHTML(el.dataset.lazy); }   // 11/15 b: 펼칠 때 그림
  if(el.matches && el.matches('details[data-sim-rec]')){const id = el.dataset.simRec; if(el.open){ simOpen.add(id); simOpen.delete('x' + id); } else { simOpen.delete(id); simOpen.add('x' + id); }}
  if(el.matches && el.matches('details[data-folder]')) folderOpen[el.dataset.folder] = el.open;
}, true);
let searchTimer;
$('#q').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const v = $('#q').value.trim();
    if(v) route = {name:'search', id:null};
    else if(route.name === 'search') route = {name:'home', id:null};
    renderSidebar(); renderView();
  }, 150);
});
document.addEventListener('keydown', e => {
  if(e.key === '/' && db && !$('#dlg').open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)){e.preventDefault(); $('#q').focus();}
});
$('#btnExport').onclick = exportEnc;
$('#btnData').onclick = openDataMenu;
$('#btnLock').onclick = () => location.reload();
$('#btnUnlock').onclick = unlock;
$('#pw').addEventListener('keydown', e => {if(e.key === 'Enter') unlock();});
$('#btnCreate').onclick = createNew;
$('#pw2').addEventListener('keydown', e => {if(e.key === 'Enter') createNew();});
$('#gateToNew').onclick = () => showGate('new');
$('#gateToUnlock').onclick = () => showGate('unlock');
$('#btnOpenFile').onclick = () => $('#gateFile').click();
$('#gateToSync').onclick = () => { const g = $('#gateSync'); g.hidden = !g.hidden; if(!g.hidden){ const c = devSync(); if(c.endpoint && !$('#gsEp').value) $('#gsEp').value = c.endpoint; ($('#gsEp').value ? $('#gsCode') : $('#gsEp')).focus(); } };
$('#gsCode').addEventListener('keydown', e => { if(e.key === 'Enter') $('#btnGateSync').click(); });
$('#btnGateSync').onclick = async () => {
  const cfg = {endpoint: $('#gsEp').value.trim(), token: $('#gsTk').value.trim()}, m = $('#gsMsg'), code = $('#gsCode').value.replace(/\D/g, '');
  if(!/^https:\/\/script\.google\.com\//.test(cfg.endpoint)){ m.textContent = '웹 앱 주소를 확인하세요. 관리자에게 받은 연결 링크로 열면 자동으로 채워집니다.'; return; }
  if(!code && !cfg.token){ m.textContent = '6자리 연결 코드를 넣으세요.'; return; }
  if(code && code.length !== 6){ m.textContent = '연결 코드는 숫자 6자리입니다.'; return; }
  try{
    if(code){                                                        // 1회용 연결 코드 → 이 PC 전용 토큰 (11/11)
      m.textContent = '연결 코드를 확인하는 중…';
      const dev = $('#gsDev').value.trim() || (/Mobi|Android|iPhone/i.test(navigator.userAgent) ? '휴대폰' : 'PC') + ' ' + today();
      const r = await syncFetch(cfg.endpoint, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:jstr({op:'redeem', code, device:dev})});
      if(!r.ok) throw new Error(r.error || '연결 코드가 맞지 않습니다');
      cfg.token = r.token; $('#gsCode').value = ''; $('#gsTk').value = '';
      setDevSync({endpoint:cfg.endpoint, token:r.token});                 // 받은 토큰은 바로 이 PC에 저장(코드는 한 번만 쓰이므로)
      if(r.sid && !$('#uid').value) $('#uid').value = r.sid;
    }
    m.textContent = 'Drive에서 Workspace를 받는 중…';
    const res = await syncGet(cfg, {load:1});
    if(!res.blob || !res.blob.ct || !Array.isArray(res.blob.accounts)) throw new Error('Drive에 Workspace 파일이 아직 없습니다. 관리자가 먼저 자동 저장을 켜야 합니다');
    serverBlob = res.blob; serverPre = {endpoint: cfg.endpoint, res};
    try{ localStorage.setItem(LS_KEY + '-sync', jstr(cfg)); }catch{}
    m.textContent = ''; $('#gateSync').hidden = true; showGate('unlock');
    $('#gateMsg').textContent = 'Drive의 Workspace를 받았습니다. 아이디와 비밀번호를 입력하세요.';
  }catch(e){ m.textContent = '연결하지 못했습니다: ' + e.message; }
};
$('#gateFile').addEventListener('change', async e => {
  const file = e.target.files[0]; if(!file) return;
  try{
    const obj = JSON.parse(await file.text());
    if(!obj.ct){showGate('unlock'); $('#gateMsg').textContent = '암호화 파일(data.enc.json)이 아닙니다.'; return;}
    remoteBlob = obj; showGate('unlock');
    $('#gateMsg').textContent = `${file.name}을(를) 불러왔습니다. 비밀번호를 입력하세요.`;
  }catch{showGate('unlock'); $('#gateMsg').textContent = '파일을 읽지 못했습니다.';}
});

boot();

/* ---------- 12/09 업체 고르기 검색: 업체 목록 선택 상자 앞에 검색 칸을 붙임 ----------
   업체를 고르는 선택 상자(옵션 대부분이 업체)를 화면·창 어디서든 찾아 검색 칸을 붙인다. 이름 일부·별칭·영문명·사업자번호·검색어로 찾고,
   ㈜·(주)·주식회사 같은 법인 표기는 무시. 치면 목록이 줄고 첫 업체가 골라짐(Enter는 창을 저장하지 않음). */
function clientPickHay(c){ return [c.name, clientKey(c.name), ...(c.aliases || []), ...(c.aliases || []).map(clientKey), c.bizNo, String(c.bizNo || '').replace(/\D/g, ''), c.keyword, (c.ext || {}).conm, clientKey((c.ext || {}).conm)].filter(Boolean).join(' ').toLowerCase(); }
function enhanceClientSelect(sel){
  if(!sel || sel.dataset.cpk || sel.multiple || typeof db === 'undefined' || !db) return;
  const byId = new Map(db.clients.map(c => [c.id, c])), vals = [...sel.options].map(o => o.value).filter(Boolean);
  if(vals.length < 6 || vals.filter(v => byId.has(v)).length < vals.length * 0.8) return;
  sel.dataset.cpk = '1';
  const all = [...sel.options].map(o => ({v:o.value, t:o.textContent, hay:byId.has(o.value) ? clientPickHay(byId.get(o.value)) : String(o.textContent).toLowerCase()}));
  const inp = document.createElement('input');
  inp.type = 'search'; inp.className = 'cpk-q'; inp.placeholder = '업체 찾기 (이름 일부·별칭·사업자번호)'; inp.setAttribute('aria-label', '업체 찾기'); inp.autocomplete = 'off';
  sel.parentNode.insertBefore(inp, sel);
  inp.addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); sel.focus(); } });
  inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase(), qk = clientKey(q), cur = sel.value;
    const keep = q ? all.filter(x => !x.v || x.hay.includes(q) || (qk && x.hay.includes(qk))) : all;
    sel.innerHTML = keep.map(x => `<option value="${esc(x.v)}">${esc(x.t)}</option>`).join('');
    const first = keep.find(x => x.v && byId.has(x.v));
    const pick = keep.some(x => x.v === cur && x.v) ? cur : first ? first.v : '';
    sel.value = pick;
    if(pick !== cur) sel.dispatchEvent(new Event('change', {bubbles:true}));
    inp.title = q ? `${keep.filter(x => x.v && byId.has(x.v)).length}곳 찾음` : '';
  });
}
function enhanceClientSelects(root){ (root || document).querySelectorAll('select:not([data-cpk])').forEach(enhanceClientSelect); }
new MutationObserver(ms => { if(typeof db === 'undefined' || !db) return; for(const m of ms) m.addedNodes.forEach(n => { if(n.nodeType !== 1) return; if(n.tagName === 'SELECT') enhanceClientSelect(n); else if(n.querySelector) enhanceClientSelects(n); }); })
  .observe(document.body, {childList:true, subtree:true});

document.addEventListener('input', e => { if(e.target && e.target.id === 'libQ'){ const t = $('#libTable'); if(t) t.innerHTML = libTable(); } });   // 12/09 자료실 검색
