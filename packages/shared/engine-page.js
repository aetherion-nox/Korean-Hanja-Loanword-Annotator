import {storage} from './browser-storage.js';
import {copyPlainText} from './clipboard.js';
import {NO_DICTIONARY_IDENTITY,MASKED_DICTIONARY_IDENTITY} from './no-dictionary-analysis.js';
let worker,hydrated=false,dictionaryAvailable=false,preloaded=false,number=0;const pending=new Map();let queue=Promise.resolve();
// The offscreen page remains responsive even while synchronous WASM/Python
// is stuck. Only it can terminate the worker and release the serial queue.
const jobs=new Map();
const abortError=()=>Error('Browser engine request cancelled');
// IndexedDB invalidates both records atomically with dictionary replacement.
// Only the Web host opts in. Never serve cached status across queued writes.
const STATUS_KEY='web-startup-status', INDEX_KEY='web-startup-index';
let writes=0, revision=0, saveTimer, savedIndexes=false;
let pagedActive=false;
let lastStartup=null, busy=0, startupStep=null, liveIdentity=null;
const identityWaiters=new Set();
function publishIdentity(value){
 liveIdentity=value;
 for(const resolve of identityWaiters)resolve(value);
 identityWaiters.clear();
}
const waitingPages=new Set();
function startupProgress(step){
 startupStep=step;
 if(step)for(const id of waitingPages)reportProgress(id,{stage:'startup-step',step});
}
const cacheVersion=()=> 'v1/'+chrome.runtime.getManifest().version;
async function digest(data){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
 return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
}
async function readStatus(){
 const item=await storage('get',STATUS_KEY);
 if(!item||item.version!==cacheVersion()||!item.value?.ready||
    !item.value.dictionary_fingerprint||!item.value.engine_version)return;
 if(await digest(new TextEncoder().encode(JSON.stringify(item.value)))!==item.digest)return;
 if(await storage('has','dictionary'))return item.value;
}
async function rememberStatus(status){
 const value={...status};
 delete value.startupRestored;
 const checksum=await digest(new TextEncoder().encode(JSON.stringify(value)));
 await storage('put',STATUS_KEY,{version:cacheVersion(),value,digest:checksum});
}
async function readIndexes(){
 const item=await storage('get',INDEX_KEY);
 if((item?.version===cacheVersion()||item?.version==='v1/2.0.12')&&item.bytes instanceof ArrayBuffer&&
    await digest(item.bytes)===item.digest)return item.bytes;
}
const MIRROR='web-dictionary-mirror', DB_FILE='web-dictionary-v1.sqlite';
async function removeMirror(){
 try{const root=await navigator.storage.getDirectory();await root.removeEntry(DB_FILE);}catch{}
}
async function writeMirror(bytes,work){
 if(!globalThis.navigator?.storage?.getDirectory||
    !(bytes instanceof ArrayBuffer)||bytes.byteLength<64*1024*1024)return;
 let out;
 try{
  if(!(await work({action:'check-paging'})).supported)return;
  const root=await navigator.storage.getDirectory();
  const file=await root.getFileHandle(DB_FILE,{create:true});
  out=await file.createWritable();
  const chunk=4*1024*1024;
  for(let i=0;i<bytes.byteLength;i+=chunk)
   await out.write(new Uint8Array(bytes,i,Math.min(chunk,bytes.byteLength-i)));
  await out.close();out=null;
  const saved=await file.getFile();
  if(saved.size!==bytes.byteLength)throw Error('Incomplete database mirror');
  await storage('put',MIRROR,{size:saved.size,mtime:saved.lastModified});
 }catch{
  try{await out?.abort();}catch{}
  await removeMirror();
 }
}
async function loadDatabase(web,hasIndex,work){
 if(web&&hasIndex){
  const mirror=await storage('get',MIRROR).catch(()=>null);
  if(mirror?.size&&await storage('has','dictionary'))return {mirror};
 }
 const saved=await storage('get','dictionary');
 if(web&&saved&&!await storage('has',MIRROR).catch(()=>false))await writeMirror(saved,work);
 return {saved};
}
async function prepareImported(work){
 const identity=await work({action:'status'});
 if(!identity.ready)return;
 await rememberStatus(identity).catch(()=>{});
 await work({action:'warmup'});
 preloaded=true;
 for(;;){
  const part=await work({action:'save-startup'});
  if(part.more)continue;
  if(part.database){
   const bytes=part.database;
   await storage('put',INDEX_KEY,{version:cacheVersion(),digest:await digest(bytes),bytes});
   savedIndexes=true;
  }
  return;
 }
}

function scheduleIndexes(delay=1500){
 if(savedIndexes||!worker||saveTimer||writes)return;
 const owner=worker, generation=revision;
 saveTimer=setTimeout(()=>{
  saveTimer=null;
  if(worker!==owner||generation!==revision||writes)return;
  if(busy){scheduleIndexes();return;}
  const save=queue.then(async()=>{
   if(owner!==worker||generation!==revision||writes||busy)return;
   const {database:bytes,more,failed}=await workerWork({action:'save-startup'});
   if(more){scheduleIndexes(8);return;}
   if(failed){console.warn('[KRA] Startup index unavailable, using live dictionary.');return;}
   if(!bytes||owner!==worker||generation!==revision)return;
   const checksum=await digest(bytes);
   if(owner!==worker||generation!==revision)return;
   await storage('put',INDEX_KEY,{version:cacheVersion(),digest:checksum,bytes});
   savedIndexes=true;
  });
  queue=save.catch(()=>console.warn('[KRA] Startup index write skipped.'));
 },delay);
}

function resetWorker(reason=Error('Browser worker reset')){
 pagedActive=false;publishIdentity(null);
 clearTimeout(saveTimer);saveTimer=null;savedIndexes=false;lastStartup=null;
 const old=worker;worker=null;hydrated=false;dictionaryAvailable=false;preloaded=false;
 if(old){old.onmessage=null;old.onerror=null;old.onmessageerror=null;old.terminate();}
 for(const pair of pending.values())pair.reject(reason);
 pending.clear();
}
function workerLimits(request){
 if(['import','import-db'].includes(request.action))return [900000,2700000];
 if(['status','warmup','prepare-runtime'].includes(request.action))return [300000,900000];
 const chars=Math.max(request.text?.length||0,...(request.texts||[]).map(t=>t.length));
 return [Math.max(120000,Math.min(240000,chars*10+30000)),900000];
}
function getWorker(){
 if(worker)return worker;hydrated=false;worker=new Worker(new URL('./browser-worker.js',import.meta.url),{type:'module'});
 const instance=worker;
 worker.onmessage=({data})=>{if(worker!==instance)return;const pair=pending.get(data.id);if(!pair)return;if(data.progress){
 if(startupStep&&data.progress.stage==='index-warmup'&&data.progress.event==='start'){
  startupProgress(data.progress.index);
 }
 pair.touch(data.progress);if(pair.progressId)reportProgress(pair.progressId,data.progress);return;}if(data.ok)pair.resolve(data.result);else pair.reject(Error(data.error));};
 worker.onerror=event=>{if(worker===instance)resetWorker(Error('KRA_ENGINE_STALLED: '+(event.message||'Browser worker failed')));};
 worker.onmessageerror=()=>{if(worker===instance)resetWorker(Error('KRA_ENGINE_STALLED: invalid worker response'));};return worker;
}
function workerWork(request,transfer=[],signal){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(abortError());return;}
  const id=++number,[idleMs,hardMs]=workerLimits(request);
  let idleTimer,hardTimer,lastProgress='waiting for worker';
  const cleanup=()=>{clearTimeout(idleTimer);clearTimeout(hardTimer);pending.delete(id);signal?.removeEventListener('abort',abort);};
  const abort=()=>{if(pending.has(id))resetWorker(abortError());};
  const expire=kind=>{if(pending.has(id))resetWorker(Error('KRA_ENGINE_STALLED: '+request.action+' '+kind+'; last progress: '+lastProgress));};
  const touch=progress=>{if(progress)lastProgress=[progress.stage,progress.batchIndex,progress.phase,progress.substep,progress.event].filter(x=>x!=null).join('/');clearTimeout(idleTimer);idleTimer=setTimeout(()=>expire('no progress for '+idleMs+'ms'),idleMs);};
  pending.set(id,{resolve:value=>{cleanup();resolve(value);},reject:error=>{cleanup();reject(error);},progressId:request.progressId,touch});
  signal?.addEventListener('abort',abort,{once:true});
  touch();hardTimer=setTimeout(()=>expire('hard deadline exceeded'),hardMs);
  try{getWorker().postMessage({id,request},transfer);}catch(error){resetWorker(Error('KRA_ENGINE_STALLED: '+String(error.message||error)));}
 });
}
function reportProgress(progressId,progress){chrome.runtime.sendMessage({type:'BROWSER_ENGINE_PROGRESS',progressId,progress}).catch(()=>{});}
async function dispatch(request,signal){
 const check=()=>{if(signal?.aborted)throw abortError();};
 const work=(req,transfer=[])=>workerWork(req,transfer,signal);
 check();
 const isAnalysis=request.action==='analyze'||request.action==='analyze-batch';
 // Masked reviews still hydrate the imported database for native-only local protection.
 if(request.action==='clear'){resetWorker();await storage('delete','dictionary');await removeMirror();return {ready:false,dictionary_loaded:false};}
 if(request.action==='warmup'&&preloaded)return {ready:true,preloaded:true};
 const missing='当前插件没有已保存的词典。请打开插件设置，选择 ZIP 或电脑预处理的 DB 文件并导入；重新安装插件或更换扩展身份后需要再次导入。';
 if(!hydrated&&request.action!=='import'){
  const web=request.webStartup===true||chrome.runtime.getManifest?.().name?.endsWith('(Web)')===true;
  const started=Date.now();
  if(web&&request.action==='warmup')startupProgress('runtime');
  const prepare=web&&(request.action==='warmup'||isAnalysis)&&await storage('has','dictionary');
  const read=async()=>{
   const indexes=web?await readIndexes().catch(()=>null):null;
   const db=await loadDatabase(web&&!request.noMirror,!!indexes,work);
   return [db,indexes,Date.now()-started];
  };
  const [[{saved,mirror},startupBytes,readMs]]=await Promise.all([read(),prepare?work({action:'prepare-runtime'}):null]);
  check();
  if(!saved&&!mirror){
   if(request.action==='warmup')return {ready:false,skipped:true};
   if(request.action==='status'&&request.allowNoDictionary===true)return {...(request.maskDictionarySenses===true?MASKED_DICTIONARY_IDENTITY:NO_DICTIONARY_IDENTITY)};
   if(isAnalysis&&request.modes?.allowNoDictionary===true){
    return work({...request,action:request.action==='analyze'?'analyze-no-dictionary':'analyze-batch-no-dictionary'});
   }
   if(isAnalysis)throw Error(missing+' 或开启实验性汉字词／外来语 LLM 补充选项并启用模型审核。');
  }
  if(request.progressId)reportProgress(request.progressId,{stage:'dictionary'});
  const loaded=Date.now();
  if(web&&request.action==='warmup')startupProgress(startupBytes?'restore':'stats');
  let status;
  try{
   status=await work({action:'status',database:saved,mirror,startupBytes,progressId:request.progressId,maskDictionarySenses:request.maskDictionarySenses===true},[saved,startupBytes].filter(Boolean));
  }catch(error){
   if(!mirror||signal.aborted)throw error;
   resetWorker();
   await storage('delete',MIRROR).catch(()=>{});
   await removeMirror();
   return dispatch({...request,noMirror:true},signal);
  }
  pagedActive=!!mirror;
  if(web&&(saved||mirror)&&status.ready){
   if(!request.maskDictionarySenses&&!writes)publishIdentity(status);
   savedIndexes=status.startupRestored===true;
   lastStartup={paged:!!mirror,readMs,parallelMs:loaded-started,statusMs:Date.now()-loaded,restored:savedIndexes};
   if(!request.maskDictionarySenses)await rememberStatus(status).catch(()=>{});
  }
  dictionaryAvailable=Boolean(saved&&status.ready);hydrated=true;
  if(request.action==='status'){
   if(request.progressId&&lastStartup){
    reportProgress(request.progressId,{stage:'startup-cache',...lastStartup});
    lastStartup=null;
   }
   return status;
  }
 }
 if(request.action==='warmup'&&!dictionaryAvailable)return {ready:false,skipped:true};
 if(request.action==='status'&&!dictionaryAvailable&&request.allowNoDictionary===true)return {...(request.maskDictionarySenses===true?MASKED_DICTIONARY_IDENTITY:NO_DICTIONARY_IDENTITY)};
 if(isAnalysis&&!dictionaryAvailable){
  if(request.modes?.allowNoDictionary===true)
   return work({...request,action:request.action==='analyze'?'analyze-no-dictionary':'analyze-batch-no-dictionary'});
  throw Error(missing+' 无词典时必须开启实验性词源补全和模型审核。');
 }
 if(request.action==='import'){
  pagedActive=false;preloaded=false;savedIndexes=false;lastStartup=null;
  const upload=await storage('get',request.upload);if(!upload)throw Error('Dictionary upload expired');
  try{
   const result=await work({action:upload.kind==='db'?'import-db':'import',filename:upload.name,bytes:upload.bytes},[upload.bytes]);
   await storage('put','dictionary',result.database);
   await removeMirror();
   const webImport=request.webStartup===true||chrome.runtime.getManifest?.().name?.endsWith('(Web)');
   if(webImport)await writeMirror(result.database,work);
   hydrated=true;dictionaryAvailable=true;delete result.database;
   if(webImport){
    try{await prepareImported(work);}
    catch{resetWorker();console.warn('[KRA] Dictionary saved. Startup optimization deferred.');}
   }
   return result;
  }catch(error){resetWorker();throw error;}
 }
 try{
  const before=Date.now();
  if(request.webStartup&&request.action==='warmup')startupProgress(savedIndexes?'restore':'indexes');
  const result=await work(request);
  if(request.action==='warmup'){
   preloaded=true;
   if(lastStartup)lastStartup.warmupMs=Date.now()-before;
  }
  if(request.webStartup&&(isAnalysis||request.action==='warmup'))scheduleIndexes();
  return result;
 }catch(error){
  if(pagedActive&&!signal.aborted&&/OPFS|disk I.O error|database disk image is malformed|unable to open database file/i.test(String(error.message))){
   resetWorker();
   await storage('delete',MIRROR).catch(()=>{});
   await removeMirror();
   return dispatch({...request,noMirror:true},signal);
  }
  if(!['analyze','analyze-batch','warmup'].includes(request.action)||!String(error.message).includes('Dictionary database not found'))throw error;
  const saved=await storage('get','dictionary');check();resetWorker();if(!saved)throw Error(missing);
  const status=await work({action:'status',database:saved},[saved]);
  if(!status.ready)throw Error('已保存的词典无法恢复，请在插件设置重新导入词典。');
  hydrated=true;dictionaryAvailable=true;
  try{return await work(request);}catch(retryError){if(String(retryError.message).includes('Dictionary database not found'))throw Error('词典自动恢复后仍无法读取，请在插件设置重新导入词典。');throw retryError;}
 }

}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(message.type==='KRA_OFFSCREEN_COPY_TEXT'){
  if(sender.id!==chrome.runtime.id)return;
  try{copyPlainText(message.text);reply({ok:true});}catch(error){reply({ok:false,error:String(error.message||error)});}return;
 }
 if(message.type!=='BROWSER_ENGINE_WORK')return;if(sender.id!==chrome.runtime.id)return;
 const request=message.request||{},requestId=request.requestId;
 // Cancellation must bypass the queue; putting it behind a hung worker
 // would make it impossible to cancel the very operation blocking it.
 if(request.action==='cancel'){
  jobs.get(requestId)?.abort();reply({ok:true,result:{cancelled:true}});return;
 }
 if(['prepare-runtime','save-startup','check-paging'].includes(request.action)){
  reply({ok:false,error:'Internal worker operation'});return;
 }
 const controller=new AbortController();
 controller.signal.addEventListener('abort',()=>waitingPages.delete(request.progressId),{once:true});
 if(requestId){if(jobs.has(requestId)){reply({ok:false,error:'Duplicate engine request ID'});return;}jobs.set(requestId,controller);}
 const queuedAt=Date.now();
 const mutation=request.action==='import'||request.action==='clear';
 if(mutation){
  writes++;revision++;publishIdentity(null);clearTimeout(saveTimer);saveTimer=null;
 }
 busy++;
 const fast=request.webStartup&&request.action==='status'&&!writes&&!request.maskDictionarySenses&&request.progressId;
 const generation=revision;
 const cached=fast?(liveIdentity?Promise.resolve(liveIdentity):readStatus().catch(()=>null)):null;
 const ahead=queue;
 const next=(async()=>{
  if(cached){
   const value=await cached;
   if(controller.signal.aborted)throw abortError();
   if(value&&generation===revision){
    reportProgress(request.progressId,{stage:'startup-cache',identity:true,elapsedMs:Date.now()-queuedAt});
    return value;
   }
  }
  if(request.webStartup&&request.progressId){
   waitingPages.add(request.progressId);
   if(startupStep)reportProgress(request.progressId,{stage:'startup-step',step:startupStep});
  }
  let unblock;
  try{
   if(fast&&generation===revision){
    const available=new Promise(resolve=>{unblock=resolve;identityWaiters.add(resolve);});
    const value=liveIdentity||await Promise.race([available,ahead]);
    if(controller.signal.aborted)throw abortError();
    if(value&&generation===revision){
     reportProgress(request.progressId,{stage:'startup-cache',identity:true,elapsedMs:Date.now()-queuedAt});
     return value;
    }
   }
   await ahead;
  }finally{
   if(unblock)identityWaiters.delete(unblock);
   waitingPages.delete(request.progressId);
  }
  if(controller.signal.aborted)throw abortError();
  const queueMs=Date.now()-queuedAt;
  if(request.progressId&&queueMs>=250)
   reportProgress(request.progressId,{stage:'engine-queue',action:request.action,queueMs});
  if(request.progressId&&lastStartup){
   reportProgress(request.progressId,{stage:'startup-cache',...lastStartup});
   lastStartup=null;
  }
  try{return await dispatch(request,controller.signal);}
  finally{if(request.action==='warmup')startupProgress(null);}
 })();
 queue=Promise.allSettled([ahead,next]).then(()=>{});
 next.then(result=>reply({ok:true,result}),error=>reply({ok:false,error:String(error.message||error)})
 ).finally(()=>{busy--;if(mutation)writes--;if(requestId&&jobs.get(requestId)===controller)jobs.delete(requestId);}).catch(()=>{});
 return true;
});
