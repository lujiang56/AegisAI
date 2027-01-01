function download(filename,obj,type='application/json') {
  const blob=new Blob([typeof obj==='string'?obj:JSON.stringify(obj,null,2)],{type:type+';charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=filename;
  document.body.append(a);
  a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),8000);
  track('导出文件',filename); toast('已生成 '+filename);
}
function patchDoc(r){
  const p=r.patch;
  return [{op:'test',path:'/'+p.key,value:p.original[p.key]},
          {op:'replace',path:'/'+p.key,value:p.value}];
}
function resetFilter(){
  s.query='';s.risk='';s.verdict='';s.offset=0;
}
function syncSelection(first=false){
  const options=filtered();
  if(first||!options.some(r=>r.index===s.selected)){
    s.selected=options[s.offset]?.index??options[0]?.index??-1;
    s.tab=0;
  }
}
function navigate(page){
  modal.close();s.menu=false;
  if(page==='desk'||page==='alerts') {
    resetFilter();syncSelection();
    s.offset= Math.floor(s.selected/(page==='desk'?6:10))*(page==='desk'?6:10);
  }
  s.page=page;
  render(); window.scrollTo(0,0);
}
function selectRow(index,tab=0) {
  const returnToDesk=s.page!=='desk';
  if(returnToDesk) {s.page='desk';resetFilter();s.offset=Math.floor(index/6)*6;}
  s.selected=index; s.tab=tab;
  render();
  if(returnToDesk||window.innerWidth<=1050) $('#detail')?.scrollIntoView({block:'start',behavior:'smooth'});
}
function loadData(input,name,demo,reset=false) {
  const result=E.run(input,demo,s.threshold);
  const preserved={threshold:s.threshold,expanded:s.expanded,model:s.model};
  src=input; rows=result;
  s={...initial(),...preserved,demo,project:name};
  if(demo&&!reset) {
    try {const old=JSON.parse(localStorage.getItem(storageKey)||'{}');s.edits=old.edits||{};s.logs=old.logs||[];}catch{}
  }
  track('开始审计',`已解析 ${rows.length} 条告警，完成本地研判与知识检索。`);
  navigate('desk'); toast('已读取 '+rows.length+' 条告警');
}
async function importFile(file) {
  if(!file) return;
  try {
    if(file.size>2*1024*1024) throw Error('文件超过 2 MB。');
    const text=await file.text();
    if(!modal.open||!$('#drop'))return;
    const input=JSON.parse(text.replace(/^\uFEFF/,''));
    loadData(input,E.clean(file.name,80)||'导入项目',false);
  } catch(e) {
    const box=$('#importError');
    if(box)box.textContent=e instanceof SyntaxError?'无法解析 JSON，请检查文件内容。':e.message;
  }
}
async function post(path,obj) {
  const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj),signal:AbortSignal.timeout(50000)});
  const payload=await res.json();
  if(!res.ok) throw Error(payload.error||'本机服务未响应。');
  return payload;
}
async function verifyApproved(r) {
  if(!s.demo||!r.patch||busy)return;
  busy=true;
  dialog('运行回归验证','<p>正在对样例副本执行检查…</p>');
  try{
    const v=E.verify(r.patch);
    if(server) {
      const other=await post('verify',{index:r.index,approved:true});
      if(!other.passed||!v.passed) throw Error('两组检查未全部通过，保留原处置状态。');
      v.engine='JavaScript + Python';
      v.checks=[...v.checks.map(c=>({...c,name:'JS · '+c.name})),...other.checks.map(c=>({...c,name:'Python · '+c.name}))];
      v.before=other.before;v.after=other.after;
    }
    s.edits[r.index]={...edit(r),status:v.passed?'passed':'failed',verification:v,time:dur()};
    track('批准样例补丁',displayId(r)+' · '+v.checks.filter(c=>c.pass).length+'/'+v.checks.length+' 项通过 · '+v.engine);
    s.tab=1; if(s.verdict) s.verdict='';
    s.offset=6*Math.floor(filtered().findIndex(t=>t.index===r.index)/6);
    render();
    dialog(v.passed?'样例验证通过':'样例验证失败',`<div class="flex">${badge(status(r))}<b>${esc(r.title)}</b></div>
     <p>${v.engine} · ${v.checks.filter(c=>c.pass).length} / ${v.checks.length} 项检查通过</p>${checks(v)}`,
     (v.passed?button('patch','download','导出补丁','secondary'):'')+button('cancel','check','完成','primary'),true);
  }catch(e){
    track('验证未完成',displayId(r)+' · 请检查本机服务。');
    dialog('验证未完成','<p>'+esc(e.message)+'</p>',button('cancel','','返回','secondary'));
  }finally{busy=false;}
}
async function advice(r) {
  if(!server||!s.model||!s.demo||busy)return;
  busy=true;
  dialog('本地大模型复核','<p>正在用已检索的规范摘要进行复核。关闭窗口会忽略本次结果。</p>');
  const target=modal.firstElementChild;
  try{
    const out=await post('advice',{index:r.index,references:r.refs.map(d=>d.id)});
    if(!modal.open||modal.firstElementChild!==target||!s.demo)return;
    s.edits[r.index]={...edit(r),advice:out}; s.tab=0;
    track('本地模型复核',displayId(r)+' · '+out.model+' · '+names[out.decision]);
    modal.close();render();toast('已添加第二意见，原始建议保持不变。');
  }catch(e){if(modal.open&&modal.firstElementChild===target)dialog('模型复核未完成','<p>'+esc(e.message)+'</p>',button('cancel','','返回','secondary'));}
  finally{busy=false;}
}
function changeCut(t) {
  s.threshold=t; rows=E.run(src,s.demo,t);
  track('调整复核阈值',pct(t)+' · 已保留人工处置');
  render();
}
async function handle(act) {
  const [a,arg]=act.split(':'), n=Number(arg),r=chosen();
  if(busy&&a!=='cancel'){toast('正在处理，请稍候。');return;}
  switch(a) {
    case 'nav':return navigate(arg);
    case 'collapse':
      if(window.innerWidth<=760)s.menu=!s.menu;else s.expanded=!s.expanded;
      return render();
    case 'logs':return navigate('logs');
    case 'profile':case 'settings':return settings();
    case 'guide':return guide();
    case 'projects':return dialog('项目空间',`<p>当前项目 · ${esc(s.project)}</p><p>示例项目会保留本机处置记录。切换后，本次导入的报告和复核意见将从页面移除。</p>`,
      button('demo','box','示例项目','secondary')+button('import','upload','导入 SARIF','primary'));
    case 'riskHelp':return dialog('风险等级','<p>按报告的 level 分组。本演示将 error、warning、note / none 分别显示为高、中、低危。若记录省略等级，先读取规则默认值，再回退到 warning。此处未计算 CVSS。</p>');
    case 'demo': if(s.demo)return navigate('desk');return loadData(DATA.sample,'aurora-api',true);
    case 'reset':return dialog('重置示例项目','<p>将清除当前浏览器中的样例审核记录和日志，并恢复默认复核阈值。</p>',finish('reset-now','确认重置','undo'));
    case 'reset-now':s.threshold=.60;return loadData(DATA.sample,'aurora-api',true,true);
    case 'cancel':return modal.close();
    case 'risk':s.risk=s.risk===arg?'':arg;s.offset=0;syncSelection(true);return render();
    case 'filter':return filterDialog();
    case 'applyfilter':s.risk=$('#risk').value;s.verdict=$('#verdict').value;s.offset=0;modal.close();syncSelection(true);return render();
    case 'clear':modal.close();resetFilter();syncSelection(true);return render();
    case 'choose':return selectRow(n);
    case 'patchview':return selectRow(n,1);
    case 'back':case 'forth':s.offset+=(a==='forth'?1:-1)*(s.page==='desk'?6:10);syncSelection(true);return render();
    case 'tab':s.tab=n;render();if(modal.open)$('#expandedDetail').outerHTML=detail(r,true);return;
    case 'step':return steps(n);
    case 'rerun':
      busy=true;render();
      try {
        await new Promise(done=>setTimeout(done,360));
        rows=E.run(src,s.demo,s.threshold);track('重新研判',rows.length+' 条已更新，保留人工决定。');
        syncSelection();toast('已重新研判 '+rows.length+' 条告警');
      } finally {busy=false; render();}
      return;
    case 'expand':return dialog('告警详情',detail(r,true),'',true);
    case 'manual':return manual(r);
    case 'decide':{
      const note=$('#note').value.trim(), resolution=$('#resolution').value;
      if(!note) {$('#noteError').textContent='请填写复核依据。';return;}
      s.edits[r.index]={...edit(r),status:resolution,note:E.clean(note),time:dur()};
      track('人工复核',displayId(r)+' · '+names[resolution]);
      modal.close(); s.verdict='';s.tab=0;
      s.offset=Math.max(0,Math.floor(filtered().findIndex(x=>x.index===r.index)/6)*6);
      render();toast('复核意见已保存');return;
    }
    case 'undo':return dialog('撤销处置','<p>清除这条告警的人工意见与样例验证记录，恢复原始建议。</p>',finish('undo-now','确认撤销','undo'));
    case 'undo-now':
      delete s.edits[r.index];track('撤销处置',displayId(r));
      modal.close();s.tab=0;s.verdict='';s.offset=Math.max(0,Math.floor(filtered().findIndex(x=>x.index===r.index)/6)*6);return render();
    case 'approve':return approval(r);
    case 'verify':return verifyApproved(r);
    case 'advice':return advice(r);
    case 'patch':if(edit(r).verification?.passed)download(displayId(r)+'.patch.json',patchDoc(r));return;
    case 'original':{
      const approved=rows.filter(x=>edit(x).verification?.passed);
      if(!approved.length)return toast('请先审核补丁并通过验证。');
      return download('approved-patches.json',approved.map(x=>({file:x.file,patch:patchDoc(x)})));
    }
    case 'export':return dialog('导出审计报告',`<p>${esc(s.project)} · 共 ${rows.length} 条告警，含全部复核意见、规范来源与样例验证结果。导出前请检查是否包含敏感信息。</p>`,
          button('json','file','JSON 数据','secondary')+button('md','download','Markdown 报告','primary'));
    case 'json':modal.close();return download('AegisAI-report.json',reportData());
    case 'md':modal.close();return download('AegisAI-report.md',markdown(),'text/markdown');
    case 'log-export':return download('AegisAI-activity.json',s.logs);
    case 'eval-export':return download('AegisAI-eval.json',E.evaluate(s.threshold));
    case 'errors':s.evalFilter=!s.evalFilter;return render();
    case 'default-cut':return changeCut(.6);
    case 'import':return openImport();
    case 'pick':$('#source').value='';return $('#source').click();
    case 'sample':return download('aurora.sarif',DATA.sample);
  }
}
document.addEventListener('click',ev=>{
  const el=ev.target.closest('[data-act]');
  if(el) handle(el.dataset.act).catch(err=>{console.error(err);toast('操作未完成，请检查输入。');});
  else if(ev.target===modal) modal.close();
});
document.addEventListener('input',ev=>{
  const {id,value,selectionStart}=ev.target;
  if(id==='cut'){$('#cutval').textContent=pct(+value);return;}
  if(!['query','docsQuery'].includes(id)||ev.isComposing)return;
  s[id]=value;
  if(id==='query'){s.offset=0;syncSelection(true);}
  const y=window.scrollY;
  render();
  const el=$('#'+id);el.focus({preventScroll:true});el.setSelectionRange(selectionStart,selectionStart);window.scrollTo(0,y);
});
document.addEventListener('compositionend',ev=>{
  if(['query','docsQuery'].includes(ev.target.id))ev.target.dispatchEvent(new Event('input',{bubbles:true}));
});
document.addEventListener('change',ev=>{
  if(ev.target.id==='source')importFile(ev.target.files[0]);
  if(ev.target.id==='cut'){changeCut(+ev.target.value);$('#cut')?.focus({preventScroll:true});}
});
for(const key of ['dragover','drop'])document.addEventListener(key,ev=>{
  ev.preventDefault();
  if(key==='drop'&&ev.target.closest('#drop'))importFile(ev.dataTransfer.files[0]);
});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&s.menu&&!modal.open){s.menu=false;render();}});
render();
if(server)fetch('/api/status').then(r=>r.json()).then(data=>{s.model=data.model||'';if(s.model)render();}).catch(()=>toast('本机服务未响应，可继续浏览。'));
