import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';

const app=resolve('.work/web'),profile=await mkdtemp(join(tmpdir(),'web-seed-'));
async function run(mode){
 const context=await chromium.launchPersistentContext(profile,{
  channel:'chromium',headless:true,args:[`--disable-extensions-except=${app}`,`--load-extension=${app}`]
 });
 try{
  const sw=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker',{timeout:15000});
  const page=await context.newPage();
  page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,500));});
  await page.goto(new URL('engine-page.html',sw.url()).href);
  await page.evaluate(()=>{const input=document.createElement('input');input.type='file';document.body.append(input);});
  await page.locator('input[type=file]').first().setInputFiles(resolve('.work/hanja_dict.db'));
  const result=await page.evaluate(async mode=>{
   if(mode==='damaged'){
    const {storage}=await import('./browser-storage.js');
    const record=await storage('get','web-python-seed');
    record.bytes[0]^=1;
    await storage('put','web-python-seed',record);
   }
   const w=new Worker('./browser-worker.js',{type:'module',name:mode==='reference'?'':'kra-web-engine'});
   let next=0,checkpoint;
   const call=(action,args={},transfer=[])=>new Promise((resolve,reject)=>{
    const id=++next;
    const timeout=setTimeout(()=>reject(Error('worker timeout '+action)),120000);
    w.onmessage=({data})=>{
     if(data.id!==id)return;
     if(data.progress){
      if(data.progress.index==='phrase'&&data.progress.event==='checkpoint')checkpoint=data.progress;
      return;
     }
     clearTimeout(timeout);
     if(!data.ok)reject(Error(data.error));else resolve(data.result);
    };
    w.onerror=e=>{clearTimeout(timeout);reject(Error(e.message));};
    w.postMessage({id,request:{action,...args}},transfer);
   });
   try{
    const runtime=await call('prepare-runtime');
    const database=await document.querySelector('input[type=file]').files[0].arrayBuffer();
    const status=await call('status',{database},[database]);
    await call('warmup');
    const texts=['학교에서 한국어를 공부한다.','😀 경제 뉴스와 컴퓨터','학교에서 한국어를 공부한다.'];
    const modes={hanja:true,loanword:true};
    const normal=await call('analyze-batch',{texts,modes});
    const masked=await call('analyze-batch',{texts,modes:{...modes,maskDictionarySenses:true,allowNoDictionary:true,experimentalHanja:true}});
    const standalone=await call('analyze-no-dictionary',{text:texts[1],modes:{...modes,allowNoDictionary:true,experimentalHanja:true}});
    for(const item of [...normal,...masked,standalone])if(item.stats)delete item.stats.timings_ms;
    return {runtime,checkpoint,ready:status.ready,results:{normal,masked,standalone}};
   }finally{w.terminate();}
  },mode);
  console.log(mode,result.runtime,result.checkpoint);
  assert.ok(result.ready);
  if(mode!=='reference'){
   assert.equal(result.runtime.kiwiWorker,true);
   assert.ok(result.checkpoint?.total>0);
   assert.equal(result.checkpoint.processed,result.checkpoint.total);
   assert.equal(result.checkpoint.reused,mode==='first'?0:result.checkpoint.total);
   assert.equal(result.runtime.pythonSeed,mode==='restart'?'restored':'created');
  }
  return result.results;
 }finally{await context.close();}
}
try{
 const reference=await run('reference');
 for(const mode of ['first','restart','damaged'])assert.deepEqual(await run(mode),reference);
 console.log('PASS fresh Chromium processes, persisted seed, damaged cache fallback and Kiwi parity');
}finally{await rm(profile,{recursive:true,force:true});}
