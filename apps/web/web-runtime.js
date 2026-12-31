// Only the Web engine imports this module. Cache a pristine interpreter before
// loading sqlite, extension code, JS callbacks, dictionaries or page data.
import {storage} from './browser-storage.js';
const KEY='web-python-seed';
const BUILD='pyodide-0.29.3-browser-v1';
const checksum=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
export async function loadWebPython(load,options,report){
 let seed=await storage('get',KEY).catch(()=>null);
 if(seed){
  try{
   if(seed.build===BUILD&&seed.bytes instanceof Uint8Array&&seed.bytes.length<=64*1024*1024&&
      await checksum(seed.bytes)===seed.digest){
    const py=await load({...options,_loadSnapshot:seed.bytes.byteOffset?seed.bytes.slice():seed.bytes});
    if(py.runPython('6 * 7')!==42)throw Error('Python restore check failed');
    report('restored');
    return py;
   }
  }catch{/* A different browser/runtime can reject the private memory format. */}
  await storage('delete',KEY).catch(()=>{});
  seed=null;
 }
 let py;
 try{py=await load({...options,_makeSnapshot:true});}
 catch{report('fallback');return load(options);}
 try{
  const bytes=py.makeMemorySnapshot();
  await storage('put',KEY,{build:BUILD,bytes,digest:await checksum(bytes)});
  report('created');
 }catch{report('fallback');}
 return py;
}

// Calls are serialized by the parent engine. Only a bounded batch of token
// results lives in the parent while Python is making synchronous callbacks.
export async function createTokenizer(){
 const worker=new Worker(new URL('./browser-worker.js',import.meta.url),{type:'module',name:'kra-web-tokenizer'});
 let number=0;
 function call(action,texts){
  return new Promise((resolve,reject)=>{
   const id=++number;
   const finish=(fn,value)=>{
    clearTimeout(timer);worker.onmessage=worker.onerror=worker.onmessageerror=null;
    fn(value);
   };
   const fail=()=>finish(reject,Error('Kiwi worker unavailable'));
   const timer=setTimeout(fail,action==='kiwi-init'?45000:30000);
   worker.onmessage=({data})=>{
    if(data.id!==id)return;
    if(!data.ok)fail();else finish(resolve,data.result);
   };
   worker.onerror=event=>{event.preventDefault();fail();};
   worker.onmessageerror=fail;
   try{worker.postMessage({id,request:{action,texts}});}catch{fail();}
  });
 }
 try{await call('kiwi-init');}catch(error){worker.terminate();throw error;}
 return {
  async batch(texts){
   const unique=Array.from(new Set(texts));
   const rows=await call('kiwi-batch',unique);
   if(!Array.isArray(rows)||rows.length!==unique.length||!rows.every(Array.isArray))throw Error('Incomplete token batch');
   const byText=new Map(unique.map((t,i)=>[t,rows[i]]));
   return {tokenize(text){
    if(!byText.has(text))throw Error('Unexpected Kiwi input');
    return byText.get(text);
   }};
  },
  async pipeline(texts){
   // Overlap the tail's Kiwi work with dictionary analysis of the head.
   // Never send speculative text from a future request or duplicate work.
   const chars=texts.reduce((n,text)=>n+text.length,0);
   if(texts.length<3||chars<240||new Set(texts).size!==texts.length)return null;
   let split=0,head=0;
   while(head<chars/3)head+=texts[split++].length;
   if(split===texts.length||head>chars*0.8)return null;
   const first=await this.batch(texts.slice(0,split));
   // Convert rejection immediately, even if the main worker is still busy
   // inside synchronous WASM. A failed tail uses the same local fallback.
   const rest=this.batch(texts.slice(split)).catch(()=>null);
   return {first,split,rest};
  },
  close(){worker.terminate();}
 };
}

// Keep each transaction small. A part is usable only with this dictionary,
// these analysis rules and a verified digest. Storage errors never abort analysis.
export async function phraseCheckpoint(offset,identity,data){
 const key='phrase-v1/'+offset;
 if(data==null){
  const entry=await storage('get',key);
  if(entry?.identity===identity&&entry.bytes instanceof Uint8Array&&
     await checksum(entry.bytes)===entry.digest)return entry.bytes;
  return null;
 }
 const bytes=new Uint8Array(data);
 const record={identity,bytes,digest:await checksum(bytes)};
 try{await storage('put',key,record);}
 catch(error){
  if(error?.name==='QuotaExceededError')throw error;
  await storage('put',key,record);
 }
}
