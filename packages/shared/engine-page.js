import {storage} from './browser-storage.js';
import {copyPlainText} from './clipboard.js';
import {NO_DICTIONARY_IDENTITY,MASKED_DICTIONARY_IDENTITY} from './no-dictionary-analysis.js';
let worker,hydrated=false,dictionaryAvailable=false,preloaded=false,number=0;const pending=new Map();let queue=Promise.resolve();
// The offscreen page remains responsive even while synchronous WASM/Python
// is stuck. Only it can terminate the worker and release the serial queue.
const jobs=new Map();
const abortError=()=>Error('Browser engine request cancelled');
// IndexedDB invalidates derived records atomically with dictionary replacement.
// Only the Web host opts in. Never serve cached status across queued writes.
const STATUS_KEY='web-startup-status', INDEX_KEY='web-startup-index';
let writes=0, revision=0, saveTimer, savedIndexes=false;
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
// The cache key tracks the dictionary format and rules, not UI releases.
// The Python loader also checks ENGINE_VERSION and the imported fingerprint.
const FORMAT='analysis-v2', QUERY_KEY='web-query-db-v1', STATE_KEY='web-query-state-v1';
const compatible=item=>item?.version===FORMAT||item?.version==='analysis-v1'||item?.version==='v1/2.0.12'||item?.version==='v1/2.0.13';
const isWeb=request=>request.webStartup===true||chrome.runtime.getManifest?.().name?.endsWith('(Web)')===true;
const MIN_DB_SIZE=64*1024*1024;
let queryPending=false;
// Only discard the obsolete 2.0.13 copy on an explicit clear or replacement.
async function removeOldMirror(){
 try{
  const root=await navigator.storage.getDirectory();
  await root.removeEntry('web-dictionary-v1.sqlite');
 }catch{}
}
async function readQuery(){
 const entry=await storage('get',QUERY_KEY);
 if(compatible(entry)&&entry.bytes instanceof ArrayBuffer&&
    entry.digest===await digest(entry.bytes))return entry.bytes;
}
async function readDatabase(web,originalOnly=false){
 if(!web)return {db:await storage('get','dictionary')};
 const state=await storage('get',STATE_KEY).catch(()=>null);
 const useQuery=!originalOnly&&state==='ready'&&await storage('has','dictionary');
 const [indexes,bytes]=await Promise.all([readIndexes().catch(()=>null),
  useQuery?readQuery().catch(()=>null):storage('get','dictionary')]);
 if(useQuery&&indexes&&bytes)return {db:bytes,indexes,queryOnly:true};
 const db=useQuery?await storage('get','dictionary'):bytes;
 queryPending=db?.byteLength>=MIN_DB_SIZE&&state!=='skip';
 return {db,indexes};
}
async function saveQuerySlice(work){
 const {more,database}=await work({action:'build-query-db'});
 if(more)return true;
 queryPending=false;
 if(database){
  await storage('put',QUERY_KEY,{version:FORMAT,digest:await digest(database),bytes:database});
  await storage('put',STATE_KEY,'ready');
 }else await storage('put',STATE_KEY,'skip');
 return false;
}
async function prepareImport(work,identity,progressId){
 // Import already validated the schema and counted the rows.
 const {imported,log,...status}=identity;
 if(status.ready&&status.dictionary_fingerprint)
  await rememberStatus({...status,dictionary_loaded:true}).catch(()=>{});
 await work({action:'warmup',progressId});
 preloaded=true;
 while(!savedIndexes){
  const part=await work({action:'save-startup'});
  if(part.more)continue;
  if(!part.database)return false;
  const bytes=part.database;
  await storeIndexes(bytes);
  savedIndexes=true;
 }
 while(queryPending)await saveQuerySlice(work);
 return true;
}

async function digest(data){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
 return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
}
async function readStatus(){
 const item=await storage('get',STATUS_KEY);
 if(!item||!compatible(item)||!item.value?.ready||
    !item.value.dictionary_fingerprint||!item.value.engine_version)return;
 if(await digest(new TextEncoder().encode(JSON.stringify(item.value)))!==item.digest)return;
 if(await storage('has','dictionary'))return item.value;
}
async function rememberStatus(status){
 const value={...status};
 delete value.startupRestored;
 const checksum=await digest(new TextEncoder().encode(JSON.stringify(value)));
 const prior=await storage('get',STATUS_KEY).catch(()=>null);
 if(prior?.version===FORMAT&&prior.digest===checksum&&JSON.stringify(prior.value)===JSON.stringify(value))return;
 await storage('put',STATUS_KEY,{version:FORMAT,value,digest:checksum});
}
async function storeIndexes(bytes){
 const record={version:FORMAT,digest:await digest(bytes),bytes};
 try{await storage('put',INDEX_KEY,record);}
 catch(error){
  if(error?.name==='QuotaExceededError')throw error;
  await storage('put',INDEX_KEY,record);
 }
}
async function readIndexes(){
 const item=await storage('get',INDEX_KEY);
 if(compatible(item)&&item.bytes instanceof ArrayBuffer&&
    await digest(item.bytes)===item.digest)return item.bytes;
}
function scheduleIndexes(delay=1500){
 if((savedIndexes&&!queryPending)||!worker||saveTimer||writes)return;
 const owner=worker, generation=revision;
 saveTimer=setTimeout(()=>{
  saveTimer=null;
  if(worker!==owner||generation!==revision||writes)return;
  if(busy){scheduleIndexes();return;}
  const save=queue.then(async()=>{
   if(owner!==worker||generation!==revision||writes||busy)return;
   if(savedIndexes){
    if(queryPending&&await saveQuerySlice(workerWork))scheduleIndexes(8);
    return;
   }
   const {database:bytes,more,failed}=await workerWork({action:'save-startup'});
   if(more){scheduleIndexes(8);return;}
   if(failed){console.warn('[KRA] Startup index unavailable, using live dictionary.');return;}
   if(!bytes||owner!==worker||generation!==revision)return;
   await storeIndexes(bytes);
   savedIndexes=true;
   if(queryPending)scheduleIndexes(8);
  });
  queue=save.catch(()=>console.warn('[KRA] Startup index write skipped.'));
 },delay);
}

function resetWorker(reason=Error('Browser worker reset')){
 publishIdentity(null);
 clearTimeout(saveTimer);saveTimer=null;savedIndexes=false;lastStartup=null;queryPending=false;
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
 if(worker)return worker;hydrated=false;worker=new Worker(new URL('./browser-worker.js',import.meta.url),{type:'module',name:isWeb({})?'kra-web-engine':''});
 const instance=worker;
 worker.onmessage=({data})=>{if(worker!==instance)return;const pair=pending.get(data.id);if(!pair)return;if(data.progress){
 if(startupStep&&data.progress.stage==='index-warmup'&&data.progress.event==='start'){
  startupProgress(data.progress.index);
 }
 if(data.progress.stage==='index-warmup'&&data.progress.event==='checkpoint'){
  for(const id of waitingPages)reportProgress(id,data.progress);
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
 if(request.action==='clear'){resetWorker();await storage('delete','dictionary');if(isWeb(request))await removeOldMirror();return {ready:false,dictionary_loaded:false};}
 if(request.action==='warmup'&&preloaded&&isWeb(request))scheduleIndexes();
 if(request.action==='warmup'&&preloaded)return {ready:true,preloaded:true};
 const missing='当前插件没有已保存的词典。请打开插件设置，选择 ZIP 或电脑预处理的 DB 文件并导入；重新安装插件或更换扩展身份后需要再次导入。';
 if(!hydrated&&request.action!=='import'){
  const web=isWeb(request);
  const started=Date.now();
  if(web&&request.action==='warmup')startupProgress('runtime');
  const prepare=web&&(request.action==='warmup'||isAnalysis)&&await storage('has','dictionary');
  const read=async()=>{
   const result=await readDatabase(web,request.originalOnly);
   return {...result,readMs:Date.now()-started};
  };
  const [{db:saved,indexes:startupBytes,queryOnly=false,readMs},runtime]=await Promise.all([read(),prepare?work({action:'prepare-runtime'}):null]);
  check();
  if(!saved){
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
  const dbBytes=saved?.byteLength||0;
  let status;
  try{
   status=await work({action:'status',database:saved,queryOnly,startupBytes,progressId:request.progressId,maskDictionarySenses:request.maskDictionarySenses===true},[saved,startupBytes].filter(Boolean));
  }catch(error){
   if(!queryOnly||signal.aborted)throw error;
   resetWorker();
   await storage('delete',QUERY_KEY).catch(()=>{});
   await storage('delete',STATE_KEY).catch(()=>{});
   return dispatch({...request,originalOnly:true},signal);
  }
  if(web&&saved&&status.ready){
   if(!request.maskDictionarySenses&&!writes)publishIdentity(status);
   savedIndexes=status.startupRestored===true;
   lastStartup={queryOnly,dbBytes,readMs,pythonMs:runtime?.pythonMs,kiwiMs:runtime?.kiwiMs,pythonSeed:runtime?.pythonSeed,kiwiWorker:runtime?.kiwiWorker,parallelMs:loaded-started,statusMs:Date.now()-loaded,restored:savedIndexes};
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
  preloaded=false;savedIndexes=false;lastStartup=null;
  const upload=await storage('get',request.upload);if(!upload)throw Error('Dictionary upload expired');
  try{
   const result=await work({action:upload.kind==='db'?'import-db':'import',filename:upload.name,bytes:upload.bytes},[upload.bytes]);
   await storage('put','dictionary',result.database);
   queryPending=isWeb(request)&&result.database.byteLength>=MIN_DB_SIZE;
   hydrated=true;dictionaryAvailable=true;delete result.database;
   if(isWeb(request)){
    await removeOldMirror();
    try{result.startupPrepared=await prepareImport(work,result,request.progressId);}
    catch{
     // The original import has committed. A derivative must never invalidate it.
     result.startupPrepared=false;
     console.warn('[KRA] Startup preparation deferred, dictionary import successful.');
    }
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
  if(isWeb(request)&&(isAnalysis||request.action==='warmup'))scheduleIndexes();
  return result;
 }catch(error){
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
 if(request.originalOnly||request.queryOnly||['prepare-runtime','save-startup','build-query-db'].includes(request.action)){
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
 const fast=isWeb(request)&&request.action==='status'&&!writes&&!request.maskDictionarySenses&&request.progressId;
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
  if(isWeb(request)&&request.progressId){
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
  if(request.progressId&&lastStartup&&request.action!=='warmup'){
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
