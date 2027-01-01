'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const b=require('../dist/bundle.json');
const E=require('../web/engine.js')(b);
const sample=()=>structuredClone(b.sample);
const data=E.run(b.sample,true);

test('packaged script has no syntax error or mandatory external assets',()=>{
  const input=fs.readFileSync(path.join(__dirname,'../dist/AegisAI.html'),'utf8');
  assert.ok(!input.includes('<script src')&&!input.includes('<link rel="stylesheet"'));
  new Function(input.split('<script>')[1].split('</script>')[0]);
});
test('demonstration distribution',()=>{
  assert.deepEqual(['high','medium','low'].map(k=>data.filter(r=>r.risk===k).length),[4,5,3]);
  assert.deepEqual(['fix','review','noise'].map(k=>data.filter(r=>r.suggest===k).length),[6,3,3]);
});
test('BM25 ranks the intended note first for each fixture',()=>{
  for(const row of data)assert.equal(row.id,'AURORA.'+row.refs[0].id);
  assert.equal(E.retrieve('CWE-532')[0].id,'LOG');
  assert.equal(E.retrieve('zzzzzz').length,0);
});
test('trusted template isolation, even for re-imported sample',()=>{
  assert.equal(data.filter(d=>d.patch).length,6);
  assert.ok(E.run(sample(),true).every(d=>!d.patch));
  assert.ok(E.run(b.sample,false).every(d=>!d.patch));
});
test('every template passes the positive check and fails the negative control',()=>{
  for(const {patch:p} of data.filter(d=>d.patch)) {
    assert.equal(E.verify(p).passed,true);
    assert.equal(E.verify(p,p.original).passed,false);
    assert.equal(E.verify(p,{...E.apply(p),surprise:'unwanted'}).passed,false);
    assert.notEqual(p.original[p.key],p.value);
  }
});
test('multiple runs, ruleIndex, default level and artifact index',()=>{
  const r=sample(), run=r.runs[0];
  run.tool.driver.rules[0].defaultConfiguration={level:'note'};
  run.artifacts=[{location:{uri:'config/example.json?key=test'}}];
  run.results=[{ruleIndex:0,message:{text:'Unknown'},locations:[{physicalLocation:{artifactLocation:{index:0}}}]},{kind:'pass'}];
  r.runs.push(structuredClone(run));
  const t=E.run(r);
  assert.equal(t.length,2);
  assert.deepEqual([t[0].id,t[0].risk,t[0].file,t[0].suggest],['AURORA.SECURE','low','config/example.json','review']);
});
test('bounds, malformed imports and empty reports',()=>{
  for(const r of [null,{},[],{runs:[]},{version:'2.1.0',runs:[{}]},{version:'2.1.0',runs:[]}])assert.throws(()=>E.parse(r));
  const x=sample();
  x.runs[0].results=Array(501).fill({});
  assert.throws(()=>E.parse(x));
  x.runs=Array(51).fill({});assert.throws(()=>E.parse(x));
});
test('limited display redaction and unknown text',()=>{
  assert.ok(!E.clean('password=example secret:sample Bearer opaque').includes('example'));
  assert.equal(E.predict('unknown').label,'review');
  assert.equal(E.predict('').defer,true);
});
test('Python and JS agree on the confusion matrix and aggregate metrics',()=>{
  const py=require('../dist/metrics.json'),js=E.evaluate();
  for(const k of ['labels','confusion','accuracy','n','manual'])assert.deepEqual(py[k],js[k]);
  assert.ok(Math.abs(py.macroF1-js.macroF1)<1e-9);
  assert.ok(E.evaluate(.9).manual>E.evaluate(.6).manual);
});
