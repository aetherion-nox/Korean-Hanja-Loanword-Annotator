import {chromium} from 'playwright';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve('.work/web');
const ctx=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
 args:['--disable-webgpu','--disable-extensions-except='+dir,'--load-extension='+dir]});
try{
 const worker=ctx.serviceWorkers()[0]??await ctx.waitForEvent('serviceworker',{timeout:15000});
 const page=await ctx.newPage();
 const id=new URL(worker.url()).host;
 await page.goto('chrome-extension://'+id+'/popup.html');
 await page.locator('#hanjaWsdBackend').selectOption('browser');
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
  return [await run(rows),await run(rows.slice(1))];
 });
 console.log('Chromium offline smoke',JSON.stringify(result));
 for(const r of result){
  assert.ok(r.ok,r.error);
  assert.equal(r.device,'CPU · WASM INT8');
  for(const scores of r.scores)assert.ok(scores[0]>Math.max(...scores.slice(1)));
 }
 assert.equal(result[0].scores.length,2);
 assert.equal(result[1].scores.length,1);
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
  '그는 사과를 먹었다.','회사는 자동차를 생산한다.','학생들이 학교에 갔다.'];
 const evidence=await page.evaluate(async lines=>{
  const {browserAnalyzeBatch}=await import('./browser-engine.js');
  const modes={hanja:true,loanword:false,nameProtection:true,filterDictionaryPeople:true,reviewPosFilter:true};
  const data=await browserAnalyzeBatch(lines,modes);
  const result=await chrome.runtime.sendMessage({type:'ANNOTATE_BATCH',operationId:'wsd-check',
    sentences:lines.map((text,i)=>({text,id:'s'+i})),modes,forceRegenerate:true});
  return {targets:data.map(x=>x.targets.map(t=>[t.surface,t.options.map(o=>o.replacement)])),
    ok:result.ok,error:result.error,stats:result.stats,annotations:result.results?.map(r=>r.annotations.map(a=>a.replacement))};
 },lines);
 console.log('Dictionary inference:',JSON.stringify(evidence));
 assert.ok(evidence.ok,evidence.error);
 assert.ok(evidence.stats.model_accepted>0,'expected at least one ambiguous word to reach WSD');
 await page.waitForFunction(()=>document.querySelector('#hanjaWsdHelp').textContent.includes('WASM INT8'),null,{timeout:5000});
 await page.locator('#hanjaWsdBackend').selectOption('cpu');
 await page.waitForFunction(async()=> (await chrome.storage.local.get('hanjaWsdBackend')).hanjaWsdBackend==='cpu');
 const tab=await ctx.newPage();
 await tab.route('http://127.0.0.1:16999/',r=>r.fulfill({contentType:'text/html; charset=utf-8',
   body:'<!doctype html><html lang="ko"><body><article>'+lines.map(x=>'<p>'+x+'</p>').join('')+'</article></body></html>'}));
 await tab.goto('http://127.0.0.1:16999/');
 await tab.bringToFront();
 await tab.waitForTimeout(500);
 const launched=await page.evaluate(()=>chrome.runtime.sendMessage({type:'KRA_START_PAGE_FROM_POPUP',modes:{hanja:true,loanword:false},forceRegenerate:true}));
 assert.ok(launched.ok,JSON.stringify(launched));
 await tab.waitForSelector('article ruby[kra-annotated=true]',{timeout:60000});
 console.log('Real article ruby:',await tab.locator('article ruby').allTextContents());
}finally{await ctx.close();}
