/* Unit tests of source rendering functions and state transitions, with in-memory IO.
   These tests do not launch a browser and make no claims about pixel rendering. */
'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const source=['engine','icons','workbench','views','app']
  .map(file=>fs.readFileSync(path.join(__dirname,'../web',file+'.js'),'utf8')).join('\n');
const bundle=require('../dist/bundle.json');
function harness(svc=false) {
  const els={};
  const element=key=>els[key]??=( {
    innerHTML:'',open:false,value:'',classList:{add(){},remove(){}},
    showModal(){this.open=true;},close(){this.open=false;},scrollIntoView(){}
  });
  const stub={querySelector:element,documentElement:{dataset:{server:svc?'on':'off'}},addEventListener(){}};
  const store=new Map();
  const storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  const fakeWindow={innerWidth:1280,scrollTo(){}};
  const fakeApi=async (p,args)=>({ok:true,json:async()=>{
    if(p==='/api/status')return {model:''};
    if(p==='/api/verify'&&JSON.parse(args.body).approved) return {passed:true,checks:Array(3).fill({name:'stub',pass:true}),before:{},after:{}};
    throw Error('Unexpected request');
  }});
  const app=new Function('DATA','document','window','localStorage','setTimeout','fetch',
    source+'\nreturn {handle,markdown,reportData,loadData,render,filtered,changeCut,patchDoc,selectRow,chosen,state:()=>s};');
  return {ui:app(bundle,stub,fakeWindow,storage,()=>{},fakeApi),el:element,
    content:()=>element('#app').innerHTML,dialog:()=>element('#modal').innerHTML,store};
}

test('all seven views produce populated markup',async()=>{
  const {ui,content}=harness();
  assert.match(content(),/AG-001/);
  assert.match(content(),/secure/);
  for(const [page,expected] of Object.entries({desk:'风险分布',alerts:'告警列表',fixes:'样例补丁',reports:'审计结果',docs:'本地规范检索',eval:'混淆矩阵',logs:'活动记录'})){
    await ui.handle('nav:'+page);
    assert.ok(content().includes(expected),page);
    assert.doesNotMatch(content(),/undefined|NaN/);
  }
});
test('every entry and both lists can be reviewed',async()=>{
  const {ui,content}=harness();
  await ui.handle('forth');
  assert.match(content(),/AG-007/);
  await ui.handle('back');
  assert.match(content(),/AG-001/);
  for(let i=0;i<12;i++){
    ui.selectRow(i);
    for(const n of [0,1,2]){
      await ui.handle('tab:'+n);
      assert.doesNotMatch(content(),/undefined|NaN/);
      if(n===2)assert.match(content(),/BM25/);
    }
  }
  await ui.handle('risk:high');
  assert.equal(ui.filtered().length,4);
  await ui.handle('clear');
  assert.equal(ui.filtered().length,12);
});
test('approval, verified report export, threshold change and undo',async()=>{
  const {ui,dialog}=harness();
  await ui.handle('approve');
  assert.match(dialog(),/批准并验证/);
  assert.equal(ui.reportData().items[0].approvedPatch,undefined);
  await ui.handle('verify');
  assert.match(dialog(),/样例验证通过/);
  assert.match(ui.markdown(),/样例回归引擎：JavaScript/);
  const item=ui.reportData().items[0];
  assert.equal(item.approvedPatch[1].op,'replace');
  assert.equal(item.verification.checks.length,3);
  assert.equal(item.status,'验证通过');
  await ui.handle('cancel');
  ui.changeCut(.95);
  assert.equal(ui.reportData().items[0].status,'验证通过');
  await ui.handle('undo-now');
  assert.equal(ui.reportData().items[0].status,'待复核');
  assert.equal(ui.reportData().items[0].approvedPatch,undefined);
});
test('service mode merges independent checks',async()=>{
  const {ui}=harness(true);
  await ui.handle('approve');await ui.handle('verify');
  assert.equal(ui.reportData().items[0].verification.checks.length,6);
});
test('manual decisions preserve model history',async()=>{
  const {ui,el}=harness();
  ui.selectRow(3);await ui.handle('manual');
  el('#note').value='测试中已核对。';el('#resolution').value='dismissed';
  await ui.handle('decide');
  const a=ui.reportData().items[3];
  assert.equal(a.prediction,'待复核');
  assert.equal(a.status,'已排除');
  assert.match(ui.markdown(),/已核对/);
});
test('imported data remains escaped and does not enter demo storage',async()=>{
  const {ui,content,store}=harness();
  const before=JSON.stringify([...store]);
  const other=structuredClone(bundle.sample);
  other.runs[0].results[0].properties.displayTitle='<b>not markup</b>';
  ui.loadData(other,'demo.sarif',false);
  assert.match(content(),/&lt;b&gt;not markup/);
  assert.doesNotMatch(content(),/<b>not markup/);
  assert.ok(!ui.chosen().patch);
  assert.equal(JSON.stringify([...store]),before);
  assert.throws(()=>ui.loadData({},'broken',false));
  assert.equal(ui.state().project,'demo.sarif');
  await ui.handle('demo');
  assert.ok(ui.chosen().patch);
});
test('dialogs, guide, actions and metrics render without undefined text',async()=>{
  const {ui,dialog}=harness();
  for(const action of ['import','settings','guide','filter','projects','riskHelp','manual','expand','export','reset','step:0','step:4']){
    await ui.handle(action);
    assert.ok(dialog().length>140);
    assert.doesNotMatch(dialog(),/undefined|NaN/);
    await ui.handle('cancel');
  }
});
test('snippets are bounded display-only data',()=>{
  const {ui,content}=harness();
  const copy=structuredClone(bundle.sample);
  const region=copy.runs[0].results[0].locations[0].physicalLocation.region;
  region.snippet.text='<b>EXAMPLE_FRAGMENT</b>\ntoken=exampleval';
  ui.loadData(copy,'input.sarif',false);
  assert.match(content(),/&lt;b&gt;EXAMPLE_FRAGMENT/);
  assert.doesNotMatch(content(),/exampleval/);
  assert.doesNotMatch(JSON.stringify(ui.reportData()),/EXAMPLE_FRAGMENT/);
  assert.doesNotMatch(ui.markdown(),/EXAMPLE_FRAGMENT/);
});
