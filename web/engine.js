/* Same engine in the packaged browser app and the Node regression suite. */
'use strict';
function createEngine(bundle) {
  const {model, docs, patches} = bundle;
  const labels = model.labels;
  const terms = text => (text.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]+/g) || []).flatMap(w => {
    if (!/^[\u4e00-\u9fff]/.test(w)) return [w];
    const out = [];
    for (const n of [2,3]) for(let i=0; i<=w.length-n; i++) out.push(w.slice(i,i+n));
    return out;
  });
  function predict(text, threshold=.6) {
    const counts = new Map();
    for (const k of terms(text)) {
      if (Object.hasOwn(model.idf,k)) counts.set(k, (counts.get(k)||0)+1);
    }
    const v = Array.from(counts, ([k,n]) => [k, n*model.idf[k]]);
    const norm = Math.sqrt(v.reduce((s,[,x])=>s+x*x,0)) || 1;
    const scores = model.weights.map(w=>v.reduce((s,[k,x])=>s+w[k]*x/norm,0));
    const exps = scores.map(s=>Math.exp(s-Math.max(...scores)));
    const probs = exps.map(x=>x/exps.reduce((a,b)=>a+b,0));
    const score = Math.max(...probs), winner = probs.indexOf(score);
    const keywords = v.map(([k,x])=>[k,model.weights[winner][k]*x/norm])
      .filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k])=>k);
    const defer = score < threshold || v.length < 2;
    return {raw:labels[winner], label:defer?'review':labels[winner], probs, score, keywords, defer};
  }
  // Inverted index with BM25 length normalization. Only fixed local notes are indexed.
  const posts = new Map(), lengths = [];
  docs.forEach((d,i)=>{
    const words=terms([d.id,d.title,d.cwe,d.keywords,d.topic,d.body].join(' '));
    lengths.push(words.length);
    for(const w of words) {
      if(!posts.has(w)) posts.set(w,new Map());
      const p=posts.get(w);
      p.set(i,1+(p.get(i)||0));
    }
  });
  const avgLen = lengths.reduce((x,y)=>x+y)/docs.length;
  function retrieve(q, count=2) {
    const values = new Map();
    for(const w of new Set(terms(q))) {
      const posting=posts.get(w);
      if(!posting) continue;
      const idf=Math.log(1+(docs.length-posting.size+.5)/(posting.size+.5));
      for(const [i,tf] of posting) {
        const k=1.2*(.25+.75*lengths[i]/avgLen);
        values.set(i,(values.get(i)||0)+idf*tf*2.2/(tf+k));
      }
    }
    return Array.from(values,([i,score])=>({...docs[i],score}))
        .sort((a,b)=>b.score-a.score).slice(0,count);
  }
  const clean = (s,n=360) => typeof s === 'string' ? s.slice(0,n)
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\bBearer\s+\S+/gi,'Bearer [已遮盖]')
    .replace(/((?:token|password|api[_-]?key|secret|authorization)["']?\s*[:=]\s*)["']?[^\s"',;]+["']?/gi,'$1[已遮盖]')
    .trim() : '';
  function parse(src, demo=false) {
    if(src?.version!=='2.1.0'||!Array.isArray(src.runs)) throw Error('请选择含有 runs 的 SARIF 2.1.0 文件。');
    if(src.runs.length>50) throw Error('一个文件最多支持 50 个 run。');
    const out=[];
    for(const run of src.runs) {
      const driver=run?.tool?.driver;
      if(!driver || !Array.isArray(run.results)) throw Error('缺少 tool.driver 或 results 数组。');
      if(out.length+run.results.length>500) throw Error('最多支持 500 条告警，请拆分后再导入。');
      const rules=Array.isArray(driver.rules)?driver.rules:[];
      const byId=new Map(rules.map(r=>[r?.id,r]));
      const tool=clean(driver.name,64)||'SARIF';
      for(const r of run.results) {
        if(!r||typeof r!=='object'||Array.isArray(r)) throw Error('发现无效的 result。');
        if(['pass','notApplicable'].includes(r.kind)) continue;
        const rule=byId.get(r.ruleId) || (Number.isInteger(r.ruleIndex)?rules[r.ruleIndex]:null);
        const id=clean(r.ruleId||rule?.id,90)||'未标记规则';
        const evidence=clean(r.message?.text||r.message?.markdown||rule?.fullDescription?.text);
        const title=clean(r.properties?.displayTitle||rule?.shortDescription?.text||evidence||id,110)||id;
        const loc=r.locations?.[0]?.physicalLocation, a=loc?.artifactLocation;
        const uri=a?.uri || (Number.isInteger(a?.index)?run.artifacts?.[a.index]?.location?.uri:'');
        const file=clean(uri,240).split(/[?#]/)[0]||'未指定位置';
        const line=loc?.region?.startLine;
        const snippet=loc?.region?.snippet?.text || loc?.contextRegion?.snippet?.text;
        const context=typeof snippet==='string'?snippet.slice(0,1800).split(/\r?\n/).slice(0,12)
          .map(t=>clean(t,180)).join('\n'):'';
        const sev=r.level||rule?.defaultConfiguration?.level||'warning';
        const tags=[rule?.properties?.tags,r.properties?.tags].filter(Array.isArray).flat().filter(t=>typeof t==='string');
        const cwe=(tags.join(' ')+' '+id).match(/cwe[-_: ]?0*(\d{1,5})/i)?.[1];
        const index=out.length;
        out.push({index,tool,id,title,evidence,file,context,line:Number.isSafeInteger(line)&&line>0?line:null,
          risk:sev==='error'?'high':sev==='warning'?'medium':'low',cwe:cwe?'CWE-'+cwe:'',
          patch:demo&&src===bundle.sample?patches[index]:undefined});
      }
    }
    if(!out.length) throw Error('报告中没有可处理的告警。');
    return out;
  }
  function run(src,demo=false,threshold=.6) {
    return parse(src,demo).map(row=>{
      const topics=[row.id,row.title,row.cwe,row.evidence].join(' ');
      const refs=retrieve(topics);
      const pred=predict(row.evidence, threshold);
      // A recommendation never applies a change, dismisses a finding or closes a case.
      return {...row,refs,pred,suggest:pred.label};
    });
  }
  // Only exercise a fixed, synthetic policy on an isolated object. Never execute text.
  function apply(p) { return {...p.original,[p.key]:p.value}; }
  function output(rule, cfg) {
    switch(rule) {
      case 'SECURE': case 'HTTPONLY':
        return {cookie:cfg.name+'=example; Path='+cfg.path+(cfg.secure?'; Secure':'')+
                (cfg.httpOnly?'; HttpOnly':'')+(cfg.sameSite?'; SameSite='+cfg.sameSite:'')};
      case 'LOG': return {requestId:cfg.requestId?'demo-42':'',token:cfg.maskToken?'***':'example-value'};
      case 'ERROR': return {status:cfg.status, message:'Request failed', ...(cfg.includeTrace?{trace:'fixture'}:{})};
      case 'CACHE': return {type:cfg.contentType,cache:cfg.cacheControl};
      case 'MIME': return {type:cfg.contentType,options:cfg.typeOptions};
      default: throw Error('不支持的样例类型');
    }
  }
  const contracts={
    SECURE:['会话只经安全连接传输', r=>r.cookie.split('; ').includes('Secure')],
    HTTPONLY:['会话 Cookie 启用 HttpOnly', r=>r.cookie.split('; ').includes('HttpOnly')],
    LOG:['日志使用掩码并保留请求编号', r=>r.token==='***'&&r.requestId==='demo-42'],
    ERROR:['错误响应省略内部堆栈', r=>!('trace' in r)&&r.status===500],
    CACHE:['敏感响应不写入缓存', r=>r.cache==='no-store'&&r.type==='application/json'],
    MIME:['保留类型并关闭类型嗅探', r=>r.options==='nosniff'&&r.type==='text/plain']
  };
  function verify(p, candidate=apply(p)) {
    const [name,ok]=contracts[p.rule], before=output(p.rule,p.original), after=output(p.rule,candidate);
    const checks=[
      {name:'基线能复现样例策略不符合项',pass:!ok(before)},
      {name,pass:ok(after)},
      {name:'其余配置字段保持不变',pass:Object.keys(candidate).length===Object.keys(p.original).length&&
        Object.keys(p.original).every(k=>k===p.key||candidate[k]===p.original[k])}
    ];
    return {checks,before,after,passed:checks.every(c=>c.pass),engine:'JavaScript'};
  }
  function evaluate(threshold=.6) {
    const cm=labels.map(()=>labels.map(()=>0));
    const cases=bundle.evaluation.map(([gold,text])=>{
      const result=predict(text,threshold);
      cm[labels.indexOf(gold)][labels.indexOf(result.label)]++;
      return {text,gold,...result};
    });
    const f1=labels.map((_,i)=>2*cm[i][i]/Math.max(1,cm[i].reduce((a,b)=>a+b)+cm.reduce((s,r)=>s+r[i],0)));
    return {threshold,labels,confusion:cm,n:cases.length,macroF1:f1.reduce((a,b)=>a+b)/labels.length,
      accuracy:cases.filter(c=>c.gold===c.label).length/cases.length,
      manual:cases.filter(c=>c.label==='review').length,cases};
  }
  return {run,predict,retrieve,parse,apply,verify,evaluate,clean};
}
if(typeof module!=='undefined'&&module.exports) module.exports=createEngine;
