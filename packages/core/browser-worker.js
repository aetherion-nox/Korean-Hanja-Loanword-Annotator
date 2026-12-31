import {loadPyodide} from './runtime/pyodide/pyodide.mjs';
import {KiwiBuilder,Match} from './runtime/kiwi/index.js';
import {analyzeWithoutDictionary,applyMaskedNativeProtection,maskedDictionaryIdentity} from './no-dictionary-analysis.js';
let initialization,python,kiwi,kiwiInitialization;
let currentRequestProgress=null;
let tokenizerWorker=null,pythonSeed='off';
const webRuntime=self.name==='kra-web-engine'?import('./web-runtime.js').catch(()=>null):null;
globalThis.kraProgressFromPython=payload=>{
 // The Python bridge passes JSON strings, never PyProxy objects across messages.
 if(!currentRequestProgress)return;
 try{const data=JSON.parse(payload);if(data&&typeof data.stage==='string')currentRequestProgress(data);}
 catch{} // Telemetry must not fail a model-independent annotation request.
};
async function initializeKiwi(){
 if(kiwiInitialization)return kiwiInitialization;
 kiwiInitialization=(async()=>{
  const runtime=await webRuntime;
  if(runtime&&typeof Worker==='function'){
   try{tokenizerWorker=await runtime.createTokenizer();return;}
   catch{/* Some mobile browsers disallow workers inside extension workers. */}
  }
  await loadLocalKiwi();
 })().catch(error=>{kiwiInitialization=null;throw error;});return kiwiInitialization;
}
async function loadLocalKiwi(){
  const assets=await (await fetch(new URL('./runtime/assets.json',import.meta.url))).json();
  const builder=await KiwiBuilder.create(new URL('./runtime/kiwi/kiwi-wasm.wasm',import.meta.url).href);
  if(builder.version()!==assets.kiwi_version)throw Error(`Kiwi version mismatch: ${builder.version()}`);
  const models=Object.fromEntries(assets.model_files.map(name=>[name,new URL('./runtime/models/'+name,import.meta.url).href]));
  kiwi=await builder.build({modelFiles:models,modelType:'cong',integrateAllomorph:true,loadDefaultDict:true,loadTypoDict:true,loadMultiDict:true});
}
// Neither Python nor the dictionary-free engine consumes scores, line
// numbers or other Kiwi metadata. Trim before structured clone and JSON.
function tokenRows(text){
 return kiwi.tokenize(text,Match.all).map(({str,tag,position,length})=>({str,tag,position,length}));
}
async function initialize(){
 if(initialization)return initialization;
 initialization=(async()=>{
  globalThis.kiwiTokens=text=>{if(!kiwi)throw Error('Tokenizer not initialized');return JSON.stringify(tokenizerWorker?kiwi.tokenize(text):tokenRows(text));};
  const options={indexURL:new URL('./runtime/pyodide/',import.meta.url).href};
  const runtime=await webRuntime;
  python=runtime?await runtime.loadWebPython(loadPyodide,options,state=>{pythonSeed=state;}):await loadPyodide(options);
  await python.loadPackage('sqlite3');
  const sources=await (await fetch(new URL('./runtime/python-sources.json',import.meta.url))).json();
  for(const [path,source]of Object.entries(sources)){python.FS.mkdirTree(path.slice(0,path.lastIndexOf('/')));python.FS.writeFile(path,source);}
  python.FS.mkdirTree('/data');
  await python.runPythonAsync("import sys\nsys.path.insert(0, '/project/browser-support')\nimport browser_bridge\nfrom js import kiwiTokens,kraProgressFromPython\nbrowser_bridge.configure(kiwiTokens, '/project', '/data/hanja_dict.db', kraProgressFromPython)");
  if(runtime?.phraseCheckpoint)python.globals.set('phrase_cache_callback',runtime.phraseCheckpoint);
  if(runtime?.phraseCheckpoint)python.runPython('browser_bridge._phrase_cache = phrase_cache_callback');
 })().catch(error=>{initialization=null;throw error;});return initialization;
}
// A worker owns the transferred buffers. MEMFS may keep them without a
// second dictionary-sized allocation. Only use this for a consumed transfer.
const snapshotPath='/data/startup-v1.bin';
let snapshotReady=false;
function mountSnapshot(bytes){
 if(!bytes)return;
 python.FS.writeFile(snapshotPath,new Uint8Array(bytes),{canOwn:true});
 python.runPython("browser_bridge.set_startup('/data/startup-v1.bin')");
}
function takeSnapshot(){
 if(snapshotReady)return {};
 const state=python.runPython('browser_bridge.export_slice()');
 if(state==='more')return {more:true};
 try{
  if(state!=='ready')return {};
  const bytes=python.FS.readFile(snapshotPath).buffer;
  // Only the host can mark a newly exported snapshot durable.
  return {database:bytes};
 }finally{
  if(python.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
 }
}

async function fallbackKiwi(){
 tokenizerWorker.close();tokenizerWorker=null;
 kiwiInitialization=loadLocalKiwi().catch(error=>{kiwiInitialization=null;throw error;});
 await kiwiInitialization;
}
async function dispatch(request,progress=()=>{}){
 if(self.name==='kra-web-tokenizer'){
  if(request.action==='kiwi-init'){await initializeKiwi();return true;}
  if(request.action==='kiwi-batch')return request.texts.map(tokenRows);
  throw Error('Unexpected tokenizer request');
 }
 let pipeline;
 const action=request.action;
 const single=action==='analyze'||action==='analyze-no-dictionary';
 const batch=action==='analyze-batch'||action==='analyze-batch-no-dictionary';
 if(webRuntime&&(single||batch)){
  const texts=single?[request.text]:request.texts;
  if(!Array.isArray(texts)||!texts.length||texts.length>12||texts.some(t=>typeof t!=='string'||t.length>40000)||texts.reduce((n,t)=>n+t.length,0)>96000)throw Error('Invalid token batch');
  if(!kiwiInitialization)progress({stage:'tokenizer'});
  await initializeKiwi();
  if(tokenizerWorker){
   try{
    if(action==='analyze-batch'&&request.modes?.maskDictionarySenses!==true)
     pipeline=await tokenizerWorker.pipeline(texts);
    kiwi=pipeline?pipeline.first:await tokenizerWorker.batch(texts);
   }catch{await fallbackKiwi();}
  }
 }
 try{return await runRequest(request,progress,pipeline);}
 finally{
  // Drain any outstanding token request even when Python rejects the head.
  // The next serialized request must never inherit this batch's worker.
  if(pipeline)await pipeline.rest;
  if(tokenizerWorker)kiwi=null;
 }
}
async function runRequest(request,progress,pipeline){
 if(request.action==='build-query-db'){
  const path='/data/annotation-query.db';
  let more=false;
  try{
   const size=python.runPython('browser_bridge.query_slice()');
   if(!size){more=true;return {more};}
   if(size<0)return {skip:true};
   return {database:python.FS.readFile(path).buffer};
  }finally{
   if(!more&&python.FS.analyzePath(path).exists)python.FS.unlink(path);
  }
 }
 if(request.action==='save-startup'){
  try{return takeSnapshot();}catch{
   if(python.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
   return {failed:true};
  }
 }
 if(request.action==='import'||request.action==='import-db'){
  snapshotReady=false;
  if(python?.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
 }
 if(request.action==='prepare-runtime'){
  const start=Date.now();
  const [pythonMs,kiwiMs]=await Promise.all([
   initialize().then(()=>Date.now()-start),
   initializeKiwi().then(()=>Date.now()-start)
  ]);
  return {ready:true,pythonMs,kiwiMs,pythonSeed,kiwiWorker:Boolean(tokenizerWorker)};
 }
 if(request.action==='analyze-no-dictionary'||request.action==='analyze-batch-no-dictionary'){
  if(!kiwiInitialization)progress({stage:'tokenizer'});
  await initializeKiwi();progress({stage:'analysis'});
  const analyzeOne=(text,index,total)=>{
   progress({stage:'analysis-paragraph',event:'start',batchIndex:index,batchTotal:total,sentenceCharacters:text.length});
   const result=analyzeWithoutDictionary(text,kiwi.tokenize(text,Match.all),request.modes);
   progress({stage:'analysis-paragraph',event:'done',batchIndex:index,batchTotal:total,sentenceCharacters:text.length,batchDoneUnique:index});
   return result;
  };
  if(request.action==='analyze-batch-no-dictionary')return request.texts.map((text,i)=>analyzeOne(text,i+1,request.texts.length));
  return analyzeOne(request.text,1,1);
 }
 if(!initialization)progress({stage:'dictionary'});
 await initialize();
 if(['analyze','analyze-batch','warmup'].includes(request.action)){if(!kiwiInitialization)progress({stage:'tokenizer'});await initializeKiwi();if(request.action==='analyze'||request.action==='analyze-batch')progress({stage:'analysis'});}
 if(request.database&&!python.FS.analyzePath('/data/hanja_dict.db').exists){python.FS.writeFile('/data/hanja_dict.db',new Uint8Array(request.database),{canOwn:true});
  if(request.startupBytes){
   try{mountSnapshot(request.startupBytes);}catch{python.runPython('browser_bridge.set_startup()');}
  }
 }
 let payload={...request};delete payload.database;delete payload.startupBytes;
 let maskedAnalyses=null;
 if((request.action==='analyze'||request.action==='analyze-batch')&&request.modes?.maskDictionarySenses===true){
  const texts=request.action==='analyze'?[request.text]:request.texts;
  if(!Array.isArray(texts)||!texts.length||texts.length>12||texts.some(t=>typeof t!=='string'||t.length>20000)||texts.reduce((sum,t)=>sum+t.length,0)>48000)throw Error('Invalid bounded masked paragraph batch');
  maskedAnalyses=texts.map((text,i)=>{
   progress({stage:'analysis-paragraph',event:'start',batchIndex:i+1,batchTotal:texts.length,sentenceCharacters:text.length});
   return analyzeWithoutDictionary(text,kiwi.tokenize(text,Match.all),request.modes);
  });
  payload={action:'masked-native-check',targets:maskedAnalyses.map(a=>a.targets.map(t=>({start:t.start,end:t.end,surface:t.surface,morphology:t.morphology}))),modes:request.modes};
 }
 if(request.action==='import-db'){python.FS.writeFile('/data/candidate.db',new Uint8Array(request.bytes),{canOwn:true});payload={action:'import-db',path:'/data/candidate.db'};}
 if(request.action==='import'){python.FS.writeFile('/data/dictionary.zip',new Uint8Array(request.bytes),{canOwn:true});payload={action:'import',zip_path:'/data/dictionary.zip'};}
 python.globals.set('browser_payload',JSON.stringify(payload));let result;
 currentRequestProgress=progress;
 try{
  if(pipeline){
   python.globals.set('join_tokens',async()=>{
    const tail=await pipeline.rest;
    if(tail)kiwi=tail;
    else await fallbackKiwi();
   });
   try{
    result=JSON.parse(await python.runPythonAsync(
     'await browser_bridge.request(browser_payload, '+pipeline.split+', join_tokens)'));
   }finally{python.globals.delete('join_tokens');}
  }else result=JSON.parse(await python.runPythonAsync('await browser_bridge.request(browser_payload)'));
 }
 finally{currentRequestProgress=null;if(request.action==='import'&&python.FS.analyzePath('/data/dictionary.zip').exists)python.FS.unlink('/data/dictionary.zip');if(request.action==='import-db'&&python.FS.analyzePath('/data/candidate.db').exists)python.FS.unlink('/data/candidate.db');python.globals.delete('browser_payload');}
 if(['import','import-db'].includes(request.action))result.database=python.FS.readFile('/data/hanja_dict.db').buffer;
 if(maskedAnalyses){
  const analyses=maskedAnalyses.map((a,i)=>{
   const guarded=applyMaskedNativeProtection(a,result.ranges[i],result.fingerprint);
   progress({stage:'analysis-paragraph',event:'done',batchIndex:i+1,batchTotal:maskedAnalyses.length,batchDoneUnique:i+1});
   return guarded;
  });
  return request.action==='analyze'?analyses[0]:analyses;
 }
 if(request.action==='status'){
  if(request.startupBytes){
   snapshotReady=python.runPython('browser_bridge._startup_maps is not None');
   if(python.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
   result.startupRestored=snapshotReady;
  }
  if(request.queryOnly&&!snapshotReady)throw Error('Query database requires matching import statistics and indexes');
  if(request.maskDictionarySenses===true&&result.ready)return {...maskedDictionaryIdentity(result.dictionary_fingerprint),dictionary_loaded:true,startupRestored:result.startupRestored};
  result.dictionary_loaded=result.ready;
 }
 return result;
}
let queue=Promise.resolve();self.onmessage=({data})=>{queue=queue.then(async()=>{try{const result=await dispatch(data.request,progress=>self.postMessage({id:data.id,progress}));self.postMessage({id:data.id,ok:true,result},result.database?[result.database]:[]);}catch(error){self.postMessage({id:data.id,ok:false,error:String(error.stack||error)});}});};
