import {chromium} from 'playwright';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve('.work/web');
const ctx=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
 args:['--disable-extensions-except='+dir,'--load-extension='+dir]});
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
  for(const scores of r.scores)assert.ok(scores[0]>Math.max(...scores.slice(1)));
 }
 assert.equal(result[0].scores.length,2);
 assert.equal(result[1].scores.length,1);
}finally{await ctx.close();}
