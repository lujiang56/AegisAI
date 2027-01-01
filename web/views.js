function fixes(){
  const patches=rows.filter(r=>r.patch);
  return `<section class="card padded"><h2>样例补丁 ${tag(patches.length+' 项')}</h2>
   <p>逐项审核 JSON 变更。通过后在内存副本上验证，保留原始配置。</p>
   ${patches.map(r=>`<div class="item">${chip(r.risk)}<div class="grow"><h3>${esc(r.title)}</h3><code>${esc(position(r))}</code></div>
      ${badge(status(r))}${button('patchview:'+r.index,'',edit(r).verification?'查看结果':'查看补丁','secondary')}</div>`).join('')||
       blank('导入的报告仅供人工研判','切回示例项目可体验补丁验证。')}</section>`;
}
function reportData() {
  return {project:s.project,source:s.demo?'内置合成样例':'导入的 SARIF',time:new Date().toISOString(),
      scope:'仅针对已有告警。模型分数未经校准，验证通过仅指样例策略测试通过。',
      engine:'TF-IDF + Softmax / BM25',threshold:s.threshold,
      count:rows.length,items:rows.map(r=>({
        key:displayId(r),source:r.tool,rule:r.id,risk:risks[r.risk],title:r.title,location:position(r),cwe:r.cwe,
        evidence:r.evidence,prediction:names[r.suggest],topScore:pct(r.pred.score),status:names[status(r)],
        references:r.refs.map(d=>({title:d.title,url:d.url,score:+d.score.toFixed(3)})),
        human:edit(r).note||'',advice:edit(r).advice,verification:edit(r).verification,
        approvedPatch:edit(r).verification?.passed?patchDoc(r):undefined
      }))};
}
function markdown() {
  const d=reportData();
  const md = v=>String(v??'').replace(/[\u0000-\u001f]/g,' ').replace(/[\\`*_#<>\[\]()!|~]/g,'\\$&');
  const lines=['# AegisAI 安全审计报告','',`项目：${md(d.project)} · ${d.source} · ${d.time}`,'',
    `${d.count} 条告警，${rows.filter(r=>status(r)==='passed').length} 项样例验证通过。${d.scope}`,'',
    `方法：${d.engine} · 人工复核阈值 ${d.threshold}`,''];
  for(const a of d.items) {
    lines.push(`## ${a.key} · ${md(a.title)}`,'',`- 等级：${a.risk} · ${md(a.rule)} · ${md(a.cwe)}`,
      `- 位置：${md(a.location)}`,`- 报告证据：${md(a.evidence)}`,
      `- 模型建议：${a.prediction}，最高类别分数 ${a.topScore}`,
      `- 当前状态：${a.status} · ${md(a.human||'暂无人工备注')}`);
    if(a.advice) lines.push('- 本地模型复核：'+md(a.advice.summary)+' · '+md(a.advice.citation));
    if(a.verification) {
      lines.push('- 样例回归引擎：'+a.verification.engine);
      for(const c of a.verification.checks) lines.push('  - '+(c.pass?'通过':'失败')+' · '+md(c.name));
    }
    for(const ref of a.references) lines.push(`- 参考：[OWASP · ${md(ref.title)}](${ref.url})`);
    lines.push('');
  }
  return lines.join('\n');
}
function reports(){
  return `<section class="card padded"><div class="flex"><h2>${esc(s.project)} · 审计结果</h2><div class="grow"></div>${tag(rows.length+' 条')}</div>
    <p>仅汇总当前项目已报告的告警。人工意见、预测结果与样例验证分别保存。</p>
    <div class="metrics">${[['建议修复','fix'],['待复核','review'],['疑似误报','noise'],['验证通过','passed'],['已排除','dismissed']].map(([t,k])=>
      `<div><span>${t}</span><b>${rows.filter(r=>status(r)===k).length}</b></div>`).join('')}</div>
    ${rows.map(r=>`<div class="item"><span class="mono muted">${displayId(r)}</span>
      <div class="grow"><h3>${esc(r.title)}</h3><code>${esc(position(r))}</code></div>${badge(status(r))}
      ${ib('choose:'+r.index,'expand','查看告警')}</div>`).join('')}</section>`;
}
function knowledge() {
  const docs=s.docsQuery.trim()?E.retrieve(s.docsQuery,8):DATA.docs;
  return `<section class="card padded"><div class="flex"><h2>本地规范检索</h2><div class="grow"></div>${search('docsQuery',s.docsQuery,'检索关键词或 CWE 编号')}</div>
    <p>使用 BM25 对内置摘要排序。分数反映查询匹配程度，点击来源可打开 OWASP 原文。</p>
    <div class="docgrid">${docs.map(d=>`<article>${tag(d.cwe)}<span class="mono muted">${d.score?'BM25 '+d.score.toFixed(2):d.topic}</span>
    <h3>${esc(d.title)}</h3><p>${esc(d.body)}</p><a class="ref" href="${d.url}" target="_blank" rel="noopener noreferrer">OWASP Cheat Sheet ${icon('ext',14)}</a></article>`).join('')||
    blank('未找到匹配规范','试试 Cookie、日志或缓存。')}</div></section>`;
}
function evaluation(){
  const m=E.evaluate(s.threshold);
  return `<div class="card padded"><div class="flex"><h2>本地文本分类器</h2><div class="grow"></div>${tag('TF-IDF + Softmax')}</div>
   <p>使用 ${DATA.model.count} 条自编短句训练，在另 ${m.n} 条合成短句上评估。以下结果只描述告警文本分类，不代表真实项目的漏洞发现能力。</p>
   <div class="metrics">${[['准确率',pct(m.accuracy)],['Macro F1',m.macroF1.toFixed(3)],['转人工',m.manual+' / '+m.n],['分类错误',m.cases.filter(c=>c.gold!==c.label).length+' 条']].map(([k,v])=>
   `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
   <div class="experiment"><div><h3>复核阈值 <b class="violet mono" id="cutval">${pct(s.threshold)}</b></h3>
   <input aria-label="模型复核阈值" type="range" min="0.35" max="0.95" id="cut" step="0.05" value="${s.threshold}">
   <p>最高分低于阈值或有效特征少于两个时转人工复核。调整后重算分类，已确认的人工决定保留。</p>
   ${button('default-cut','refresh','恢复 60%','secondary')}</div>
   <div><h3>混淆矩阵</h3><table><thead><tr><th>真实 / 预测</th>${types.map(k=>'<th>'+names[k]+'</th>').join('')}</tr></thead>
   <tbody>${m.confusion.map((row,i)=>`<tr><th>${names[types[i]]}</th>${row.map((n,j)=>`<td class="${i===j?'diag':n?'wrong':''}">${n}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div></div>
   <section class="card padded subcard"><div class="flex"><h2>逐条预测</h2><div class="grow"></div>
    ${button('errors','filter',s.evalFilter?'显示全部':'只看错例','secondary')}</div>
    ${m.cases.filter(c=>!s.evalFilter||c.gold!==c.label).map(c=>`<div class="item"><div class="grow">${esc(c.text)}<small class="block muted">标注为 ${names[c.gold]}</small></div>
    <span class="mono muted">${pct(c.score)}</span>${badge(c.label)}</div>`).join('')||blank('当前阈值下没有错例')}</section>`;
}
function logs(){
  return `<section class="card padded"><div class="flex"><h2>活动记录</h2><div class="grow"></div>${tag('最近 '+s.logs.length+' 条')}</div>
   <p>示例项目记录保存在当前浏览器。导入项目的操作仅保留到本次会话结束。</p>
   ${s.logs.map(l=>`<div class="item"><span class="mono muted">${esc(l.time)}</span><b>${esc(l.event)}</b><div class="grow">${esc(l.detail)}</div></div>`).join('')}</section>`;
}
function render(){
  const content={desk:workspace,alerts:()=>listView(true),fixes,reports,docs:knowledge,eval:evaluation,logs}[s.page]();
  $('#app').className=(s.expanded?'compact ':'')+(s.menu?'menu':'');
  $('#app').innerHTML=sidebar()+`<div class="scrim" data-act="collapse"></div><main>${topbar()}<div class="content">${heading()}${content}</div></main>`;
}
function dialog(title,body,footer='',wide=false){
  modal.className=wide?'wide':'';
  modal.innerHTML=`<div class="modal-h"><h2 id="dialogTitle">${esc(title)}</h2><div class="grow"></div>${ib('cancel','close','关闭')}</div>
    <div class="modal-body">${body}</div>${footer?'<div class="modal-f">'+footer+'</div>':''}`;
  if(!modal.open) modal.showModal();
}
function finish(action,label,ic='check') {
  return button('cancel','','取消','secondary')+button(action,ic,label,'primary');
}
function guide(){
  dialog('三分钟演示指南',`<div class="trace">
    <div><b>选择一条高危告警</b><p>打开 AG-001，在「执行轨迹」查看分类特征、分数和检索依据。</p></div>
    <div><b>审核补丁并运行回归</b><p>核对 secure 字段的变化，点击「批准并验证」。比较修复前后的 Cookie 输出，下载通过验证的 JSON Patch。</p></div>
    <div><b>处理证据不足的告警</b><p>选择 AG-004，补充人工意见。审计报告会保留模型的初始结论。</p></div>
    <div><b>验证模型表现</b><p>切到「模型评估」，比较不同阈值下的混淆矩阵，查看错例。样本均为人工编写的合成短句。</p></div>
    <div><b>导出或重新开始</b><p>导出报告后，可在运行设置中重置示例项目。外部 SARIF 仅作本地研判。</p></div>
  </div>`,button('cancel','check','知道了','primary'));
}
function settings() {
  dialog('运行设置',`<div class="settings">
    <div><b>运行方式</b>${tag(server?'Python 本机服务':'独立离线文件')}</div>
    <div><b>默认模型</b><code>TF-IDF + Softmax</code></div>
    <div><b>本地大模型复核</b>${tag(s.model||'未启用')}</div>
    <div><b>复核阈值</b>${button('nav:eval','flask',pct(s.threshold)+' · 调整','text-btn violet')}</div>
    <div><b>知识库</b><span>BM25 · ${DATA.docs.length} 条规范</span></div></div>
    <p>默认在浏览器内分析。源码版可通过 AEGIS_MODEL 指定已安装的 Ollama 本地模型，复核 Agent 只能查询候选规范与当前内置样例，两次推理后停止。</p>
    <p>独立版使用 JavaScript 策略检查。服务版另用 Python 复核同一份样例。</p>`,
    (s.demo?button('reset','undo','重置示例项目','secondary'):'')+button('cancel','','完成','primary'));
}
function steps(i) {
  const data=[
   ['报告解析',`共解析 ${rows.length} 条报告记录。读取 SARIF 2.1.0 常用字段，忽略通过或不适用的检查。`],
   ['上下文提取','读取规则、消息、文件位置和 CWE 标签。报告中的路径只用于展示。'],
   ['知识检索','使用 BM25 在本地规范摘要中为每条告警检索最多两条参考依据。'],
   ['模型研判',`TF-IDF 与三分类线性模型执行建议分流。低于 ${pct(s.threshold)} 或有效特征少于两个的记录交给人工。`],
   ['人工审核','审核人可补充说明并更改处置状态。审核通过前不会应用样例补丁。'],
   ['回归验证','仅在内置配置副本上比较变更前后行为、目标策略和非目标字段。不会执行导入代码。']
  ];
  const links=['alerts','desk','docs','eval','alerts','fixes'],k=links[i];
  dialog(data[i][0],'<p>'+data[i][1]+'</p>',button('nav:'+k,pages[k][0],'查看'+pages[k][1],'primary'));
}
function openImport(){
  dialog('导入 SARIF 报告',`<button class="drop" id="drop" data-act="pick">${icon('upload',30)}
    <strong>选择文件或拖放到这里</strong><span>SARIF 2.1.0 · .sarif / .json · 最大 2 MB</span></button>
    <p>支持最多 500 条记录。只读取报告字段，不访问文件路径、不执行代码。外部告警需人工处理。</p>
    <p>导入数据仅保存在当前页面内存。切换前请先导出需要保留的报告。请勿导入含密钥或个人信息的文件。</p>
    <div class="error" role="alert" id="importError"></div>`,
    button('sample','download','下载样例','secondary')+button('pick','folder','选择文件','primary'));
}
function manual(r) {
  const options=[['review','待复核'],['fix','建议修复'],['dismissed','已排除']];
  dialog('人工复核',`<h3>${esc(r.title)}</h3><p>原始建议 · ${names[r.suggest]}</p>
    <label>处置状态<select id="resolution">${options.map(([v,l])=>`<option value="${v}" ${status(r)===v?'selected':''}>${l}</option>`).join('')}</select></label>
    <label>复核依据<textarea id="note" maxlength="360" placeholder="写下决定依据或需要补充的证据">${esc(edit(r).note||'')}</textarea></label>
    <div id="noteError" class="error"></div>`, finish('decide','保存意见'));
}
function approval(r){
  if(!r.patch) return;
  dialog('审核补丁',`<div class="flex">${chip(r.risk)}<h3>${esc(r.title)}</h3></div>
     <p>${esc(r.patch.note)}</p>${diff(r,true)}<div class="note">${icon('lock',16)}
     仅对示例配置的内存副本应用变更并执行回归检查，不修改磁盘文件。</div>`,finish('verify','批准并验证','shield'),true);
}
function filterDialog(){
  const choices=(list,v)=>Object.entries(list).map(([k,label])=>`<option value="${k}" ${v===k?'selected':''}>${label}</option>`).join('');
  dialog('筛选告警',`<label>风险等级<select id="risk">${choices({'':'全部等级',...risks},s.risk)}</select></label>
    <label>研判状态<select id="verdict">${choices({'':'全部状态',...names},s.verdict)}</select></label>`,
    button('clear','','清除','secondary')+button('applyfilter','check','应用筛选','primary'));
}
