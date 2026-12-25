import {loadPyodide} from './runtime/pyodide/pyodide.mjs';
import {KiwiBuilder,Match} from './runtime/kiwi/index.js';
import {analyzeWithoutDictionary,applyMaskedNativeProtection,maskedDictionaryIdentity} from './no-dictionary-analysis.js';
let initialization,python,kiwi,kiwiInitialization;
let currentRequestProgress=null;
globalThis.kraProgressFromPython=payload=>{
 // The Python bridge passes JSON strings, never PyProxy objects across messages.
 if(!currentRequestProgress)return;
 try{const data=JSON.parse(payload);if(data&&typeof data.stage==='string')currentRequestProgress(data);}
 catch{} // Telemetry must not fail a model-independent annotation request.
};
async function initializeKiwi(){
 if(kiwiInitialization)return kiwiInitialization;
 kiwiInitialization=(async()=>{
  const assets=await (await fetch(new URL('./runtime/assets.json',import.meta.url))).json();
  const builder=await KiwiBuilder.create(new URL('./runtime/kiwi/kiwi-wasm.wasm',import.meta.url).href);
  if(builder.version()!==assets.kiwi_version)throw Error(`Kiwi version mismatch: ${builder.version()}`);
  const models=Object.fromEntries(assets.model_files.map(name=>[name,new URL('./runtime/models/'+name,import.meta.url).href]));
  kiwi=await builder.build({modelFiles:models,modelType:'cong',integrateAllomorph:true,loadDefaultDict:true,loadTypoDict:true,loadMultiDict:true});
 })().catch(error=>{kiwiInitialization=null;throw error;});return kiwiInitialization;
}
async function initialize(){
 if(initialization)return initialization;
 initialization=(async()=>{
  globalThis.kiwiTokens=text=>{if(!kiwi)throw Error('Tokenizer not initialized');return JSON.stringify(kiwi.tokenize(text,Match.all));};
  python=await loadPyodide({indexURL:new URL('./runtime/pyodide/',import.meta.url).href});await python.loadPackage('sqlite3');
  const sources=await (await fetch(new URL('./runtime/python-sources.json',import.meta.url))).json();
  for(const [path,source]of Object.entries(sources)){python.FS.mkdirTree(path.slice(0,path.lastIndexOf('/')));python.FS.writeFile(path,source);}
  python.FS.mkdirTree('/data');
  await python.runPythonAsync("import sys\nsys.path.insert(0, '/project/browser-support')\nimport browser_bridge\nfrom js import kiwiTokens,kraProgressFromPython\nbrowser_bridge.configure(kiwiTokens, '/project', '/data/hanja_dict.db', kraProgressFromPython)");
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
  snapshotReady=true;
  return {database:bytes};
 }finally{
  if(python.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
 }
}

// A read-only MEMFS node backed by a dedicated-worker OPFS sync handle.
// Keep 32 MiB of hot blocks rather than cloning the complete SQLite file.
let activeFile;
async function mountPagedDB(info){
 const fs=python.FS,path='/data/hanja_dict.db';
 const root=await navigator.storage.getDirectory();
 const file=await root.getFileHandle('web-dictionary-v1.sqlite');
 if((await file.getFile()).lastModified!==info.mtime)throw Error('Dictionary mirror changed');
 const handle=await file.createSyncAccessHandle();
 let created=false;
 try{
  if(handle.getSize()!==info.size)throw Error('Dictionary size changed');
  const blockSize=65536,blocks=new Map();
  fs.writeFile(path,new Uint8Array(0));created=true;
  const node=fs.analyzePath(path).object;
  if(!node?.stream_ops?.read||!node.stream_ops.llseek)throw Error('Missing file operations');
  node.usedBytes=info.size;
  node.stream_ops={...node.stream_ops,mmap:undefined,write:undefined,
   read(stream,dst,offset,length,position){
    let copied=0;
    while(copied<length&&position<info.size){
     const at=Math.floor(position/blockSize)*blockSize;
     let bytes=blocks.get(at);
     if(!bytes){
      bytes=new Uint8Array(Math.min(blockSize,info.size-at));
      let n=0;
      while(n<bytes.length){
       const read=handle.read(bytes.subarray(n),{at:at+n});
       if(!read)throw Error('OPFS dictionary read failed');
       n+=read;
      }
      if(blocks.size>=512)blocks.delete(blocks.keys().next().value);
     }else blocks.delete(at);
     blocks.set(at,bytes);
     const start=position-at,count=Math.min(length-copied,bytes.length-start);
     dst.set(bytes.subarray(start,start+count),offset+copied);
     position+=count;copied+=count;
    }
    return copied;
   }};
  activeFile=handle;
 }catch(error){
  handle.close();
  if(created)fs.unlink(path);
  throw error;
 }
}

async function dispatch(request,progress=()=>{}){
 if(request.action==='check-paging'){
  return {supported:typeof globalThis.FileSystemFileHandle?.prototype?.createSyncAccessHandle==='function'};
 }
 if(request.action==='save-startup'){
  try{return takeSnapshot();}catch{
   if(python.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
   return {failed:true};
  }
 }
 if(request.action==='import'||request.action==='import-db'){
  if(activeFile){activeFile.close();activeFile=null;python.FS.unlink('/data/hanja_dict.db');}
  snapshotReady=false;
  if(python?.FS.analyzePath(snapshotPath).exists)python.FS.unlink(snapshotPath);
 }
 if(request.action==='prepare-runtime'){
  await Promise.all([initialize(),initializeKiwi()]);
  return {ready:true};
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
 if((request.database||request.mirror)&&!python.FS.analyzePath('/data/hanja_dict.db').exists){
  if(request.mirror)await mountPagedDB(request.mirror);
  else python.FS.writeFile('/data/hanja_dict.db',new Uint8Array(request.database),{canOwn:true});
  if(request.startupBytes){
   try{mountSnapshot(request.startupBytes);}catch{python.runPython('browser_bridge.set_startup()');}
  }
 }
 let payload={...request};delete payload.database;delete payload.mirror;delete payload.startupBytes;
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
 if(request.action==='import-db'){python.FS.writeFile('/data/candidate.db',new Uint8Array(request.bytes));payload={action:'import-db',path:'/data/candidate.db'};}
 if(request.action==='import'){python.FS.writeFile('/data/dictionary.zip',new Uint8Array(request.bytes));payload={action:'import',zip_path:'/data/dictionary.zip'};}
 python.globals.set('browser_payload',JSON.stringify(payload));let result;
 currentRequestProgress=progress;
 try{result=JSON.parse(await python.runPythonAsync('await browser_bridge.request(browser_payload)'));}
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
  if(request.mirror&&!snapshotReady)throw Error('Paged dictionary index mismatch');
  if(request.maskDictionarySenses===true&&result.ready)return {...maskedDictionaryIdentity(result.dictionary_fingerprint),dictionary_loaded:true,startupRestored:result.startupRestored};
  result.dictionary_loaded=result.ready;
 }
 return result;
}
let queue=Promise.resolve();self.onmessage=({data})=>{queue=queue.then(async()=>{try{const result=await dispatch(data.request,progress=>self.postMessage({id:data.id,progress}));self.postMessage({id:data.id,ok:true,result},result.database?[result.database]:[]);}catch(error){self.postMessage({id:data.id,ok:false,error:String(error.stack||error)});}});};
