import {chromium} from 'playwright';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve('.work/web');
const ctx=await chromium.launchPersistentContext('',{channel:'chromium',executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||undefined,headless:true,
 args:['--disable-webgpu','--disable-extensions-except='+dir,'--load-extension='+dir]});
try{
 const worker=ctx.serviceWorkers()[0]??await ctx.waitForEvent('serviceworker',{timeout:15000});
 const page=await ctx.newPage();
 const id=new URL(worker.url()).host;
 await page.goto('chrome-extension://'+id+'/popup.html');
 const toggle=page.locator('#hanjaWsdEnabled');
 await page.waitForSelector('#hanjaWsdEnabled:enabled');
 assert.equal(await toggle.isChecked(),false);
 const options=await ctx.newPage();
 await options.goto('chrome-extension://'+id+'/options.html');
 const engine=options.locator('#hanjaWsdEnabled');
 await options.waitForSelector('#hanjaWsdEnabled:enabled');
 assert.equal(await engine.isChecked(),false);
 assert.ok(await options.locator('#provider').isVisible());
 await engine.check();
 await page.waitForSelector('#hanjaWsdEnabled:checked');
 assert.equal(await page.locator('#loanwordMode').isVisible(),true);
 assert.equal(await options.locator('#modelSelect').isVisible(),false);
 assert.equal(await options.locator('#profileSelect').isVisible(),false);
 assert.ok(await options.locator('#reviewLocalConversions').isVisible());
 await toggle.uncheck();
 await options.waitForSelector('#provider');
 assert.equal(await engine.isChecked(),false);
 await toggle.check();
 await options.waitForSelector('#hanjaWsdEnabled:checked');
 await options.close();
 await page.waitForFunction(async()=> (await chrome.storage.local.get('hanjaWsdBackend')).hanjaWsdBackend==='browser');
 const result=await worker.evaluate(async()=>{
  if(!await chrome.offscreen.hasDocument())await chrome.offscreen.createDocument({url:'engine-page.html',reasons:['WORKERS'],justification:'Test packaged Korean candidate model'});
  const rows=[{left:'그녀는 아침마다 ',surface:'화장',right:'을 한다.',candidates:['化粧','火葬']},
    {left:'그는 ',surface:'의사',right:'를 분명히 밝혔다.',candidates:['意思','醫師','義士']}];
  const run=async rows=>{
   const start=Date.now();
   const r=await chrome.runtime.sendMessage({type:'KRA_WSD_SCORE',id:crypto.randomUUID(),rows});
   return {...r,ms:Date.now()-start};
  };
  const extra=[
    {left:'아이돌 ',surface:'팬',right:'이 콘서트에 갔다.',candidates:['fan','pan']},
    {left:'바지의 허리 ',surface:'치수',right:'를 측정했다.',candidates:['치數','治水']},
    {left:'유족은 시신을 ',surface:'화장',right:'했다.',candidates:['化粧']},
    {left:'그녀는 얼굴에 ',surface:'화장',right:'을 했다.',candidates:['化粧']},
    {left:'아이가 새 ',surface:'신',right:'을 신고 뛰었다.',candidates:['神']},
    {left:'그 아이는 ',surface:'키',right:'가 부쩍 자랐다.',candidates:['key']},
    {left:'',surface:'가나'.repeat(300),right:'',candidates:['漢字']},
   ];
   return [await run(rows),await run(rows.slice(1)),await run(extra)];
 });
 console.log('Chromium offline smoke',JSON.stringify(result));
 for(const r of result.slice(0,2)){
  assert.ok(r.ok,r.error);
  assert.equal(r.device,'CPU · WASM INT8');
  for(const scores of r.scores)assert.ok(scores[0]>Math.max(...scores.slice(1)));
 }
 assert.equal(result[0].scores.length,2);
 assert.equal(result[1].scores.length,1);
 const extra=result[2];
 assert.ok(extra.ok,extra.error);
 const decisions=await page.evaluate(async scores=>{
  const {pick}=await import('./wsd/review.js');
  return scores.map(row=>pick((row||[0]).map((_,i)=>({choice_id:'c'+i})),row));
 },extra.scores);
 assert.deepEqual(decisions,['c0','c0',null,'c0',null,null,null]);
 // Load the verified dictionary binary into the same extension storage as a normal import.
 await page.evaluate(()=>{
  const input=document.createElement('input');input.type='file';input.id='testDB';
  document.body.append(input);
 });
 await page.locator('#testDB').setInputFiles(resolve('.work/hanja_dict.db'));
 await page.evaluate(async()=>{
  const {storage}=await import('./browser-storage.js');
  const bytes=await document.querySelector('#testDB').files[0].arrayBuffer();
  await storage('put','dictionary',bytes);
 });
 const lines=['그는 의사를 분명히 밝혔다.','그녀는 아침마다 화장을 한다.','경제 발전을 위해 노력한다.',
  '정부는 발전소 건설과 경제 발전을 위해 공사를 시작했다.','부인은 그 사실을 부인했다.',
  '장례식이 끝난 뒤 시신을 화장했다.','교통사고로 다친 환자는 병원에서 의사를 만났다.',
  '그는 사과를 먹었다.','회사는 자동차를 생산한다.','학생들이 학교에 갔다.','아이돌 팬이 콘서트에 갔다.','통신 장애 때문에 인터넷망이 끊겼다.','컴퓨터로 인터넷을 사용하고 커피를 마셨다.'];
 const evidence=await page.evaluate(async lines=>{
  const {browserAnalyzeBatch}=await import('./browser-engine.js');
  const modes={hanja:true,loanword:true,nameProtection:true,filterDictionaryPeople:true,reviewPosFilter:true};
  const data=[];
  // The underlying browser bridge accepts at most 12 paragraphs per request.
  for(let i=0;i<lines.length;i+=12)data.push(...await browserAnalyzeBatch(lines.slice(i,i+12),modes));
  const result=await chrome.runtime.sendMessage({type:'ANNOTATE_BATCH',operationId:'wsd-check',
    sentences:lines.map((text,i)=>({text,id:'s'+i})),modes,forceRegenerate:true});
  return {targets:data.map(x=>x.targets.map(t=>[t.surface,t.options.map(o=>o.replacement)])),
    ok:result.ok,error:result.error,stats:result.stats,types:result.results?.flatMap(r=>r.annotations.map(a=>a.type)),annotations:result.results?.map(r=>r.annotations.map(a=>a.replacement))};
 },lines);
 console.log('Dictionary inference:',JSON.stringify(evidence));
 assert.ok(evidence.ok,evidence.error);
 assert.ok(evidence.stats.model_accepted>0,'expected at least one ambiguous word to reach WSD');
 await page.waitForFunction(()=>document.querySelector('#hanjaWsdHelp').textContent.includes('WASM INT8'),null,{timeout:5000});
 assert.ok(evidence.types.includes('loanword'));
 assert.ok(evidence.types.every(t=>['hanja','loanword'].includes(t)));
 assert.equal(evidence.stats.local_determined,0);
 const direct=await page.evaluate(async lines=>{
  await chrome.storage.local.set({reviewLocalConversions:false,reviewAllCandidates:false});
  const run=()=>chrome.runtime.sendMessage({type:'ANNOTATE_BATCH',operationId:crypto.randomUUID(),
   sentences:lines.map((text,i)=>({text,id:'s'+i})),modes:{hanja:true,loanword:true}});
  const local=await run();
  await chrome.storage.local.set({reviewAllCandidates:true});
  const strict=await run();
  await chrome.storage.local.set({reviewLocalConversions:true,reviewAllCandidates:false});
  return [local,strict].map(r=>({ok:r.ok,error:r.error,count:r.stats?.local_determined,
   types:r.results?.flatMap(row=>row.annotations.map(a=>a.type))}));
 },lines.slice(-3));
 console.log('Review scopes',JSON.stringify(direct));
 for(const r of direct){assert.ok(r.ok,r.error);assert.ok(r.types.every(t=>['hanja','loanword'].includes(t)));}
 assert.ok(direct[0].count>0);
 assert.equal(direct[1].count,0);
 // An aggregate request must contain each annotated span exactly once,
 // even though the local model streams cumulative paragraph snapshots.
 const long=await page.evaluate(async text=>{
  const r=await chrome.runtime.sendMessage({type:'ANNOTATE_BATCH',operationId:crypto.randomUUID(),
   sentences:[{id:'long',text}],modes:{hanja:true,loanword:true},forceRegenerate:true});
  return {ok:r.ok,error:r.error,accepted:r.stats?.model_accepted,
   spans:r.results?.[0].annotations.map(a=>[a.start,a.end])};
 },Array(12).fill(lines[3]).join(' '));
 assert.ok(long.ok,long.error);
 assert.ok(long.accepted>16&&long.spans.length>0,JSON.stringify(long));
 assert.equal(new Set(long.spans.map(String)).size,long.spans.length);
 await page.evaluate(()=>chrome.storage.local.set({progressiveAnnotation:true}));
 const tab=await ctx.newPage();
 await tab.route('http://127.0.0.1:16999/',r=>r.fulfill({contentType:'text/html; charset=utf-8',
   body:'<!doctype html><html lang="ko"><body><article>'+lines.map(x=>'<p>'+x+'</p>').join('')+'</article></body></html>'}));
 await tab.goto('http://127.0.0.1:16999/');
 await tab.bringToFront();
 await tab.waitForTimeout(500);
 const launched=await page.evaluate(()=>chrome.runtime.sendMessage({type:'KRA_START_PAGE_FROM_POPUP',modes:{hanja:true,loanword:true},forceRegenerate:true}));
 assert.ok(launched.ok,JSON.stringify(launched));
 await tab.waitForSelector('article ruby[kra-annotated=true]',{timeout:60000});
 console.log('Real article ruby:',await tab.locator('article ruby').allTextContents());
}finally{await ctx.close();}
