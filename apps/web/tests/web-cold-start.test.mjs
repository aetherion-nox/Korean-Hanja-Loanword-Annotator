import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const root=new URL('../',import.meta.url);
const program=(await readFile(new URL('engine-page.js',root),'utf8'))
 .replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',JSON.stringify(root.href));

function host(files=new Map([['dictionary',new ArrayBuffer(1)]]),version='2.0.11',rejectQuery=false){
 let receive,block;
 const calls=[],events=[],timers=[],reads=[];
 function storage(action,key,value){
  if(action==='get')reads.push(key);
  if(action==='has')return Promise.resolve(files.has(key));
  if(action==='get')return Promise.resolve(structuredClone(files.get(key)));
  if(key==='dictionary'){
   files.delete('web-query-db-v1');
   files.delete('web-query-state-v1');
   files.delete('web-startup-status');
   files.delete('web-startup-index');
  }
  if(action==='put')files.set(key,structuredClone(value));
  else files.delete(key);
  return Promise.resolve();
 }
 class Worker{
  postMessage({id,request}){
   calls.push(request);
   const finish=()=>{
    if(rejectQuery&&request.queryOnly){
     this.onmessage({data:{id,ok:false,error:'mismatched query DB'}});
     return;
    }
    let result={ready:true,engine_version:'rules',dictionary_fingerprint:'A'};
    if(request.action==='save-startup')result={database:new Uint8Array([3,4]).buffer};
    if(request.action==='import-db')result.database=new ArrayBuffer(2);
    if(request.startupBytes)result.startupRestored=true;
    this.onmessage({data:{id,result,ok:true}});
   };
   if(request.action==='prepare-runtime'&&block){block(finish);return;}
   queueMicrotask(finish);
  }
  terminate(){}
 }
 const chrome={runtime:{getManifest:()=>({version,name:'Korean Annotator: Hanja & Loanwords (Web)'}),id:'self',
  onMessage:{addListener:f=>receive=f},sendMessage:async m=>events.push(m.progress)}};
 const context={NO_DICTIONARY_IDENTITY:{dictionary_free:true},storage,Worker,chrome,URL,Map,crypto:webcrypto,ArrayBuffer,TextEncoder,
  AbortController,console,setTimeout:(f,ms)=>{
   if(ms===1500||ms===8){timers.push(f);return -1;}
   return setTimeout(f,ms);
  },clearTimeout};
 vm.runInNewContext(program,context);
 const send=(action,extra={})=>new Promise(resolve=>receive({type:'BROWSER_ENGINE_WORK',
   request:{action,requestId:webcrypto.randomUUID(),webStartup:true,...extra}},{id:'self'},resolve));
 return {calls,events,files,reads,send,hold:()=>new Promise(resolve=>block=resolve),
  flush:async()=>{await new Promise(r=>setImmediate(r));timers.shift()?.();await vm.runInNewContext('queue',context);}};
}
async function populated(){
 const h=host();
 assert.ok((await h.send('warmup')).ok);
 await h.flush();
 assert.ok(h.files.has('web-startup-index'));
 return h.files;
}

test('cached Web identity passes a held preload, live analysis still waits', {timeout:3000},async()=>{
 const h=host(await populated());
 const held=h.hold(), warm=h.send('warmup');
 const release=await held;
 const cached=await h.send('status',{progressId:'s'});
 assert.equal(cached.result.dictionary_fingerprint,'A');
 const analyze=h.send('analyze',{progressId:'a'});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(h.calls.map(r=>r.action),['prepare-runtime']);
 assert.ok(h.events.some(e=>e.stage==='startup-step'));
 release();await warm;await analyze;
 assert.ok(h.calls.find(r=>r.action==='status').startupBytes);
 assert.ok(h.events.some(e=>e.stage==='startup-cache'&&e.restored));
});
test('changed format or damaged bytes and identity fall back to ordinary hydration',async()=>{
 for(const corrupt of [false,true]){
  const files=await populated();
  if(corrupt){
   files.get('web-startup-status').value.dictionary_fingerprint='tampered';
   new Uint8Array(files.get('web-startup-index').bytes)[0]++;
  }
  if(!corrupt){
   files.get('web-startup-status').version='obsolete-format';
   files.get('web-startup-index').version='obsolete-format';
  }
  const h=host(files,corrupt?'2.0.11':'2.0.12');
  const result=await h.send('status',{progressId:'s'});
  assert.equal(result.result.dictionary_fingerprint,'A');
  assert.equal(h.calls.length,1);
  assert.ok(!h.calls[0].startupBytes);
 }
});
test('masking and pending clear never reuse ordinary identity',async()=>{
 const h=host(await populated());
 await h.send('status',{maskDictionarySenses:true,progressId:'m'});
 assert.equal(h.calls[0].maskDictionarySenses,true);
 const clear=h.send('clear');
 const after=h.send('status',{progressId:'c',allowNoDictionary:true});
 await clear;
 assert.equal((await after).result.dictionary_free,true);
 assert.ok(!h.files.has('web-startup-status'));
 assert.ok(!h.files.has('web-startup-index'));
});
test('no dictionary does not spin up a worker',async()=>{
 const h=host(new Map());
 assert.equal((await h.send('warmup')).result.skipped,true);
 assert.equal(h.calls.length,0);
});
test('first migration releases fresh identity before the first full index build finishes', {timeout:3000},async()=>{
 const h=host();
 const held=h.hold(),warm=h.send('warmup');
 const release=await held;
 const pending=h.send('status',{progressId:'initial'});
 release();
 assert.equal((await pending).result.dictionary_fingerprint,'A');
 await warm;
 assert.equal(h.calls.filter(c=>c.action==='status').length,1);
});
test('a compatible release keeps verified indexes and identity',async()=>{
 const files=await populated();
 for(const key of ['web-startup-index','web-startup-status'])files.get(key).version='v1/2.0.12';
 const h=host(files,'2.0.14');
 await h.send('status',{progressId:'upgrade'});
 assert.equal(h.calls.length,0);
 await h.send('warmup');
 assert.ok(h.calls.find(c=>c.action==='status').startupBytes);
});
test('replacing the dictionary prepares new indexes before import returns',async()=>{
 const files=await populated();
 const old=files.get('web-startup-index');
 files.set('web-query-state-v1','ready');
 files.set('web-query-db-v1',{});
 files.set('upload',{kind:'db',name:'replacement.db',bytes:new ArrayBuffer(1)});
 const h=host(files);
 const result=await h.send('import',{upload:'upload'});
 assert.equal(result.result.startupPrepared,true);
 assert.ok(files.get('web-startup-status'));
 assert.notEqual(files.get('web-startup-index'),old);
 assert.ok(!files.has('web-query-db-v1'));
 assert.ok(!files.has('web-query-state-v1'));
 assert.deepEqual(h.calls.map(c=>c.action),['import-db','warmup','save-startup']);
});
test('compact lookup skips the full database only when both derivatives validate',async()=>{
 for(const bad of ['none','query','index']){
  const files=await populated();
  files.set('web-query-state-v1','ready');
  files.set('web-query-db-v1',structuredClone(files.get('web-startup-index')));
  if(bad!=='none')new Uint8Array(files.get(bad==='query'?'web-query-db-v1':'web-startup-index').bytes)[0]++;
  const h=host(files);
  assert.ok((await h.send('warmup')).ok);
  assert.equal(h.reads.includes('dictionary'),bad!=='none');
  assert.equal(h.calls.find(c=>c.action==='status').queryOnly,bad==='none');
 }
});
test('worker rejection retries with the original DB and discards the bad query DB',async()=>{
 const files=await populated();
 files.set('web-query-state-v1','ready');
 files.set('web-query-db-v1',structuredClone(files.get('web-startup-index')));
 const h=host(files,'2.0.12',true);
 assert.ok((await h.send('warmup')).ok);
 assert.deepEqual(h.calls.filter(c=>c.action==='status').map(c=>c.queryOnly),[true,false]);
 assert.equal(h.reads.filter(k=>k==='dictionary').length,1);
 assert.equal(files.has('web-query-db-v1'),false);
 assert.equal(files.has('web-query-state-v1'),false);
 assert.ok(files.has('dictionary'));
});
test('Web settings requests without the service-worker flag also reuse the saved identity',async()=>{
 const h=host(await populated());
 const result=await h.send('status',{webStartup:undefined,progressId:'direct'});
 assert.equal(result.result.dictionary_fingerprint,'A');
 assert.equal(h.calls.length,0);
});
