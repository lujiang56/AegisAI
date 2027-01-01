const $ = sel=>document.querySelector(sel);
const E = createEngine(DATA);
const server = document.documentElement.dataset.server==='on';
const modal=$('#modal');
const escapeMap={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const esc = x => String(x??'').replace(/[&<>"']/g,c=>escapeMap[c]);
const pct = v => (100*v).toFixed(1)+'%';
const dur = () => new Date().toLocaleTimeString('zh-CN',{hour12:false});
const pages={
  desk:['grid','审计工作台'],alerts:['alert','全部告警'],fixes:['fix','修复验证'],reports:['file','审计报告'],
  docs:['book','安全知识库'],eval:['flask','模型评估'],logs:['pulse','运行日志']
};
const risks={high:'高危',medium:'中危',low:'低危'};
const names={fix:'建议修复',review:'待复核',noise:'疑似误报',passed:'验证通过',dismissed:'已排除',failed:'验证失败'};
const types=['fix','review','noise'];
const statusIcons={fix:'fix',review:'clock',noise:'shield',passed:'tick',dismissed:'tick',failed:'alert'};
const storageKey='aegis-demo-v1.2';
function initial() {
  return {page:'desk',selected:0,tab:0,risk:'',verdict:'',query:'',offset:0,demo:true,project:'aurora-api',
    edits:{},logs:[],docsQuery:'',threshold:.60,expanded:false,menu:false,model:'',evalFilter:false};
}
let s=initial(), src=DATA.sample, rows=E.run(src,true), busy=false, toastTimer;
try {
  const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
  if(saved?.edits && Array.isArray(saved.logs)) {
    s.edits=saved.edits; s.logs=saved.logs; s.threshold=saved.threshold||.60;
    rows=E.run(src,true,s.threshold);
  }
} catch {}
function save() {
  if(s.demo) {
    try {localStorage.setItem(storageKey,JSON.stringify({edits:s.edits,logs:s.logs,threshold:s.threshold}));} catch {}
  }
}
function track(event,detail) {
  s.logs.unshift({event,detail,time:dur()});
  s.logs=s.logs.slice(0,150); save();
}
function toast(text) {
  clearTimeout(toastTimer); $('#toast').textContent=text; $('#toast').classList.add('show');
  toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3200);
}
if(!s.logs.length) track('开始审计','已读取 12 条内置 SARIF 告警，完成本地分类与规范检索。');
const edit = row=>s.edits[row.index]||{};
const status = row=>edit(row).status||row.suggest;
const displayId = row=>'AG-'+String(row.index+1).padStart(3,'0');
const position = r=>r.file+(r.line?':'+r.line:'');
const chosen = ()=>rows[s.selected]||rows[0];
const badge = v=>`<span class="label ${v}">${icon(statusIcons[v],14)}${names[v]}</span>`;
const chip = k=>`<span class="risk ${k}"><i></i>${risks[k]}</span>`;
const tag = v=>`<span class="tag">${esc(v)}</span>`;
const button=(a,ic,t,cl='',other='')=>`<button type="button" class="${cl}" data-act="${a}" ${other}>${ic?icon(ic,17):''}${t}</button>`;
const ib=(a,ic,t,cl='')=>button(a,ic,'','icon-button '+cl,`title="${t}" aria-label="${t}"`);
const blank=(msg,desc='')=>`<div class="empty">${icon('layers',29)}<strong>${msg}</strong><span>${desc}</span></div>`;
function sidebar() {
  const link=k=>button('nav:'+k,pages[k][0],`<span>${pages[k][1]}</span>${k==='alerts'?`<b>${rows.length}</b>`:''}`,
    'nav-link '+(s.page===k?'active':''),'title="'+pages[k][1]+'"');
  return `<aside><div class="brand">${logo}<strong>Aegis<span>AI</span></strong></div>
  <nav><small>工作空间</small>${['desk','alerts','fixes','reports'].map(link).join('')}
  <small>分析与研究</small>${['docs','eval','logs'].map(link).join('')}</nav>
  <div class="side-foot">
   <button class="local-card" data-act="settings" title="运行设置"><span class="server-icon">${icon('cpu',21)}</span>
   <span>本地引擎<small><i class="live"></i>${server?'Python 服务':'离线就绪'}</small></span></button>
   ${button('guide','help','<span>使用指南</span>','nav-link','title="使用指南"')}
   ${button('settings','cog','<span>运行设置</span>','nav-link','title="运行设置"')}
  </div></aside>`;
}
function topbar() {
  return `<header>${ib('collapse','panel','切换侧栏')}<i class="vline"></i><span class="crumb">项目空间</span>
    <span class="slash">/</span>${button('projects','box',`<span>${esc(s.project)}</span>${icon('down',14)}`,'text-btn project')}
    ${s.demo?`<span class="branch">${icon('branch',14)} main</span>`:''}
    <div class="grow"></div><span class="secure">${icon('lock',14)} 本地处理</span><i class="vline"></i>
    ${ib('logs','clock','查看运行日志')}<button class="avatar" data-act="profile" title="工作区信息" aria-label="工作区信息">A</button></header>`;
}
function heading() {
  const act = {
    eval:button('eval-export','download','导出评估结果','secondary'),
    docs:tag('OWASP · '+DATA.docs.length+' 条'),
    logs:button('log-export','download','导出日志','secondary'),
    reports:button('md','download','导出 Markdown','primary')+button('json','file','导出 JSON','secondary'),
    fixes:button('original','download','导出补丁集','secondary'),
  }[s.page] || button('export','download','导出报告','secondary')+button('import','upload','导入 SARIF','primary');
  return `<div class="heading"><h1>${pages[s.page][1]}</h1>${['desk','alerts','fixes','reports'].includes(s.page)?'<span class="demo">'+(s.demo?'示例项目':'本次导入')+'</span>':''}
  <div class="grow"></div><div class="actions">${act}</div></div>`;
}
function riskCard(){
  let percentage=0;
  const groups=Object.keys(risks).map(k=>[k,rows.filter(r=>r.risk===k).length]);
  const arcs=groups.map(([risk,n])=>{
    const fraction=n/rows.length*100, start=percentage, gap=Math.min(fraction*.22,1.15);
    percentage+=fraction;
    return !n?'':`<circle class="${risk}" cx="60" cy="60" r="52" pathLength="100" fill="none" stroke="currentColor"
    stroke-width="10" stroke-linecap="butt" stroke-dasharray="${fraction-gap} ${100-fraction+gap}" stroke-dashoffset="${-start-gap/2}" transform="rotate(-90 60 60)"/>`;
  }).join('');
  return `<section class="card riskCard"><div class="card-h"><h2>风险分布</h2>${ib('riskHelp','help','分级依据')}</div>
    <div class="riskBody"><div class="donut"><svg viewBox="0 0 120 120">${arcs}</svg><span><b>${rows.length}</b>条告警</span></div>
    <div class="legend">${groups.map(([k,n])=>`<button class="${k} ${s.risk===k?'lit':''}" data-act="risk:${k}">
    <i></i><span>${risks[k]}</span><b>${n}</b><small>${Math.round(100*n/rows.length)}%</small></button>`).join('')}</div></div></section>`;
}
function workflow() {
  const ntest=rows.filter(r=>edit(r).verification).length;
  const steps=[['file','报告解析'],['layers','上下文提取'],['book','知识检索'],['spark','模型研判'],['user','人工审核'],['shield','回归验证']];
  return `<section class="card pipeline"><div class="card-h"><h2>审计流程</h2>
  <span class="flowstate"><i></i>${busy?'正在研判':ntest?ntest+' 项已验证':'等待审核'}</span>
  <div class="grow"></div>${button('rerun','refresh','重新研判','text-btn rerun',busy?'disabled':'')}</div>
  <div class="flow">${steps.map(([ic,t],i)=>`<button class="step ${busy?'working':i<4?'done':i===4?'current':ntest?'done':'future'}" data-act="step:${i}">
    <span class="node">${icon(ic,23)}${!busy&&(i<4||i===5&&ntest)?'<b>'+icon('check',10)+'</b>':''}</span>
    <span>${t}</span></button>`).join('')}</div></section>`;
}
function filtered(){
  return rows.filter(r=>(!s.risk||s.risk===r.risk)&&(!s.verdict||status(r)===s.verdict)&&
    [r.id,r.title,r.file,r.evidence,r.cwe,displayId(r)].join(' ').toLowerCase().includes(s.query.trim().toLowerCase()));
}
function search(id,q,placeholder) {
  return `<div class="search">${icon('search',16)}<input id="${id}" autocomplete="off" maxlength="120" placeholder="${placeholder}" value="${esc(q)}" aria-label="${placeholder}"></div>`;
}
function table(rowsList, full=false){
  const n=full?10:6;
  const items=rowsList.slice(s.offset,s.offset+n);
  return `<div class="table ${full?'full':''}">
  <div class="listrow thead"><span>等级</span><span>告警名称 / 位置</span>${full?'<span class="rulecol">规则编号</span>':''}<span>研判状态</span><span></span></div>
  ${items.map(r=>`<button data-act="choose:${r.index}" class="listrow ${!full&&s.selected===r.index?'selected':''}">
    ${chip(r.risk)}<span class="r-title"><strong title="${esc(r.title)}">${esc(r.title)}</strong><code title="${esc(position(r))}">${esc(position(r))}</code></span>
    ${full?'<span class="rulecol mono">'+esc(r.id)+'</span>':''}
    ${badge(status(r))}${icon('next',14)}</button>`).join('')}
  ${!items.length?blank('没有符合条件的告警',button('clear','','清除筛选','text-btn violet')):''}
  <div class="pagination">共 ${rowsList.length} 条<div class="grow"></div>
    ${button('back','prev','','icon-button','aria-label="上一页" '+(!s.offset?'disabled':''))}
    <span>${Math.floor(s.offset/n)+1} / ${Math.max(1,Math.ceil(rowsList.length/n))}</span>
    ${button('forth','next','','icon-button','aria-label="下一页" '+(s.offset+n>=rowsList.length?'disabled':''))}</div>
  </div>`;
}
function listView(full=false){
  const has=!!(s.risk||s.verdict);
  const list=filtered();
  return `<section class="card listCard"><div class="list-h"><h2>告警列表</h2><b class="count">${list.length}</b>
    <div class="grow"></div>${search('query',s.query,'搜索告警') }
    ${button('filter','filter','筛选','filter '+(has?'on':''))}</div>
    ${has?`<div class="chips">${s.risk?chip(s.risk):''}${s.verdict?badge(s.verdict):''}${button('clear','close','清除','text-btn')}</div>`:''}
    ${table(list,full)}</section>`;
}
function diff(r,all=false) {
  const p=r.patch;
  if(!p) return '';
  const before=JSON.stringify(p.original,null,2).split('\n');
  const after=JSON.stringify(E.apply(p),null,2).split('\n');
  function line(text,n,k=''){
    const txt=esc(text).replace(/(&quot;[^&]*?&quot;)(: )/g,'<em>$1</em>$2');
    return `<div class="code-line ${k}"><span>${n}</span><b>${k==='minus'?'−':k==='plus'?'+':' '}</b><code>${txt}</code></div>`;
  }
  return `<div class="codebox"><div class="codebar">${icon('code',15)}<code>${esc(r.file)}</code><span>JSON</span></div>
   <div class="lines">${before.map((t,i)=>t!==after[i]?line(t,i+1,'minus')+line(after[i],i+1,'plus'):all||Math.abs(i+1-r.line)<=1?line(t,i+1):'').join('')}</div></div>`;
}
function refs(r){
  return r.refs.map(d=>`<a rel="noreferrer noopener" target="_blank" class="ref" href="${d.url}">${icon('book',15)}${esc(d.title)} ${icon('ext',13)}</a>`).join('');
}
function checks(v){
  return `<div class="checklist">${v.checks.map(c=>`<div>${icon(c.pass?'tick':'alert',16)}${esc(c.name)}</div>`).join('')}</div>
    <div class="outputs"><small>修复前</small><code>${esc(JSON.stringify(v.before))}</code><small>修复后</small><code>${esc(JSON.stringify(v.after))}</code></div>`;
}
function reasoning(r) {
  const p=r.pred, e=edit(r);
  const note = p.defer?'可识别特征不足或模型分数低于阈值，请核对原始依据。':
    {fix:'请审核建议变更，并确认与业务约束一致。',review:'现有信息不足，请补充运行环境和有效配置。',noise:'请核实适用范围，再决定是否排除。'}[p.label];
  return `<div class="verdict"><h3>${icon('spark',18)}模型研判</h3>${badge(p.label)}<div class="grow"></div>
    <span class="score" title="分类器最高类别分数，未经概率校准">模型分数 <b>${pct(p.score)}</b></span></div>
    <p class="evidence">${esc(r.evidence||'报告未提供可读的证据。')}${p.defer||!r.patch?' '+note:''}</p>
    ${e.advice?`<div class="note">本地复核 · ${esc(e.advice.model)} · ${names[e.advice.decision]}<p>${esc(e.advice.summary)}</p>依据 ${esc(e.advice.citation)}</div>`:''}
    ${e.note?`<div class="note">人工意见 · ${names[e.status]} · ${esc(e.note)}</div>`:''}
    ${!s.demo&&r.context?`<details class="context"><summary>报告附带的片段</summary><pre>${esc(r.context)}</pre><small>仅显示片段，不用于推理或导出。请留意敏感信息。</small></details>`:''}
    ${r.patch?`<h3 class="subheading">${icon('diff',16)}修复预览</h3>${diff(r)}`:
       (r.refs.length?`<h3 class="subheading">参考规范</h3><p>${esc(r.refs[0].body)}</p>${refs(r)}`:blank('暂无匹配规范','请人工核实规则与证据'))}`;
}
function trace(r) {
  const p=r.pred,e=edit(r);
  const entries=[
    ['报告解析',r.tool+' · '+r.id],
    ['上下文提取',position(r)+' · '+(r.cwe||'未提供 CWE')],
    ['BM25 检索',r.refs.map(d=>d.title+' '+d.score.toFixed(2)).join(' / ')||'未匹配到参考规范'],
    ['本地分类',types.map((k,i)=>names[k]+' '+pct(p.probs[i])).join(' · ')],
    ['分流依据',(p.defer?'触发人工复核规则':'采用模型首选类别')+' · 特征 '+(p.keywords.join('、')||'不足')],
    ...(e.advice?[['本地复核工具',e.advice.trace.join(' · ')],['复核建议',names[e.advice.decision]+' · '+e.advice.citation]]:[]),
    ['人工审核',e.status?names[e.status]+' '+(e.time||''):'等待操作'],
    ['回归验证',e.verification?(e.verification.engine+' · '+names[e.status]):'尚未执行']
  ];
  return `<div class="trace">${entries.map(([t,desc])=>`<div><b>${t}</b><p>${esc(desc)}</p></div>`).join('')}</div>`;
}
function detail(r,expanded=false) {
  if(!r) return `<section class="card detail">${blank('暂无选中告警')}</section>`;
  const e=edit(r), pass=e.verification?.passed;
  const tabs=['研判详情',pass?'验证结果':'修复方案','执行轨迹'];
  return `<section class="card detail" id="${expanded?'expandedDetail':'detail'}"><div class="detail-h">
    ${chip(r.risk)}<span class="id mono">${displayId(r)}</span>${r.cwe?tag(r.cwe):''}<div class="grow"></div>
    ${!expanded?ib('expand','expand','展开详情'):''}</div>
    <h2 class="detail-title">${esc(r.title)}</h2>
    <div class="location">${icon('file',15)}<code>${esc(position(r))}</code></div>
    <div class="tabs">${tabs.map((t,i)=>button('tab:'+i,'',t,i===s.tab?'active':'')).join('')}</div>
    <div class="detail-body">${s.tab===0?reasoning(r):s.tab===2?trace(r):e.verification?
    `<div class="verdict">${badge(status(r))} ${esc(e.verification.engine)} · 样例回归</div>${checks(e.verification)}`:
    `${r.patch?diff(r,true)+'<p>'+esc(r.patch.note)+'</p>':'<p>当前告警无内置补丁。请在原项目中核对证据和适用条件。</p>'}
    ${r.refs.length?`<h3 class="subheading">参考规范</h3><p>${esc(r.refs[0].body)}</p>${refs(r)}`:'暂无匹配规范'}`}</div>
    <div class="detail-actions">${server&&s.demo&&s.model?button('advice','spark','模型复核','secondary'):''}
    ${e.status?button('undo','undo','撤销处置','secondary'):''}<div class="grow"></div>
    ${!pass?(r.patch&&!e.status?button('manual','user','人工标记','secondary'):'')+
        (r.patch&&status(r)!=='dismissed'?button('approve','shield','审核补丁','primary'):button('manual','user','人工复核','primary')):
         button('patch','download','导出补丁','primary')}</div>
  </section>`;
}
function workspace(){
  return `<div class="overview">${riskCard()}${workflow()}</div>
   <div class="split">${listView()}${detail(filtered().find(r=>r.index===s.selected))}</div>`;
}
