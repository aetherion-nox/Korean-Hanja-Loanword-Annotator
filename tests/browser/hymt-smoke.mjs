import {chromium} from 'playwright';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve(process.argv[2]);
const ctx=await chromium.launchPersistentContext('',{
 headless:false,args:['--disable-extensions-except='+dir,'--load-extension='+dir]
});
try{
 const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
 const page=await ctx.newPage();
 page.on('pageerror',e=>console.log(e.message));
 page.on('console',m=>console.log(m.text().slice(0,250)));
 await ctx.setOffline(true);
 await page.goto(new URL('options.html',sw.url()).href);
 await page.selectOption('#provider','hymt');
 assert.equal(await page.inputValue('#model'),'Hy-MT2-1.8B-1.25Bit-GGUF');
 await page.click('#saveButton');
 await page.waitForFunction(async()=>{
  const {apiProfilesV1:p,activeApiProfileId:id}=await chrome.storage.local.get(null);
  return p?.[id]?.provider==='hymt';
 });
 await page.reload();
 await page.waitForFunction(()=>document.querySelector('#provider').value==='hymt');
 await page.evaluate(()=>{document.querySelector('#status').textContent='';});
 const started=Date.now();
 await page.click('#testButton');
 try{
  await page.waitForFunction(()=>{
   const value=document.querySelector('#status').textContent;
   return value.includes('경제 → 經濟')||value.includes(':')||value.includes('保留原文');
  },null,{timeout:260000});
  console.log('Cold API ms',Date.now()-started);
 }finally{console.log('Offline API test:',await page.textContent('#status'));}
 const scores=await page.evaluate(async()=>{
  const {selectCandidates}=await import('./hymt-match.js');
  const worker=new Worker('./hymt-worker.js',{type:'module'});
  const choose=(text,count)=>new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Digit timeout')),240000);
   worker.onmessage=({data})=>{
    if(data.progress)return;
    clearTimeout(timer);
    if(data.error)reject(Error(data.error));else resolve(data.result);
   };
   worker.onerror=e=>reject(Error(e.message));
   worker.postMessage({text,count});
  });
  const samples=[
   ['은행에 돈을 예금했다.','은행',['銀行','銀杏'],0],
   ['가을에 노란 은행 열매가 떨어졌다.','은행',['銀行','銀杏'],1],
   ['은행에 돈을 예금했다.','은행',['銀杏','銀行'],1],
   ['가을에 노란 은행 열매가 떨어졌다.','은행',['銀杏','銀行'],0],
   ['커피를 마셨다.','커피',['coffee','copy'],0],
   ['나는 사과를 먹었다.','사과',['謝過'],null],
   ['그는 잘못을 인정하고 사과했다.','사과',['謝過'],0]
  ];
  const rows=[];
  try{
   for(const [context,surface,words,expected] of samples){
    const start=performance.now();
    const options=words.map((replacement,i)=>({choice_id:'c'+i,replacement}));
    const index={t:Object.fromEntries(options.map((o,i)=>['p'+i,[o.choice_id]]))};
    const {results}=await selectCandidates([{context,surface,start:context.indexOf(surface),target_id:'t',options}],index,choose);
    rows.push({context,words,expected,answer:results[0].c,ms:Math.round(performance.now()-start),ok:results[0].c===(expected===null?null:'p'+expected)});
   }
  }finally{worker.terminate();}
  return rows;
 });
 console.log('DIGITS',JSON.stringify(scores));
 assert.match(await page.textContent('#status'),/경제 → 經濟/);
 assert.ok(scores.filter(r=>r.ok).length>=5,'poor candidate selection');
}finally{await ctx.close();}
