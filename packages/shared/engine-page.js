import {storage} from './browser-storage.js';
import {copyPlainText} from './clipboard.js';
import {NO_DICTIONARY_IDENTITY,MASKED_DICTIONARY_IDENTITY} from './no-dictionary-analysis.js';
if(globalThis.chrome?.runtime?.getManifest?.()?.version_name?.includes('Hy-MT2')){
 await import('./hymt-host.js');
}
let worker,hydrated=false,dictionaryAvailable=false,preloaded=false,number=0;const pending=new Map();let queue=Promise.resolve();
// The offscreen page remains responsive even while synchronous WASM/Python
// is stuck. Only it can terminate the worker and release the serial queue.
const jobs=new Map();
const abortError=()=>Error('Browser engine request cancelled');
function resetWorker(reason=Error('Browser worker reset')){
 const old=worker;worker=null;hydrated=false;dictionaryAvailable=false;preloaded=false;
 if(old){old.onmessage=null;old.onerror=null;old.onmessageerror=null;old.terminate();}
 for(const pair of pending.values())pair.reject(reason);
 pending.clear();
}
function workerLimits(request){
 if(['import','import-db'].includes(request.action))return [900000,2700000];
 if(['status','warmup'].includes(request.action))return [300000,900000];
 const chars=Math.max(request.text?.length||0,...(request.texts||[]).map(t=>t.length));
 return [Math.max(120000,Math.min(240000,chars*10+30000)),900000];
}
function getWorker(){
 if(worker)return worker;hydrated=false;worker=new Worker(new URL('./browser-worker.js',import.meta.url),{type:'module'});
 const instance=worker;
 worker.onmessage=({data})=>{if(worker!==instance)return;const pair=pending.get(data.id);if(!pair)return;if(data.progress){pair.touch(data.progress);if(pair.progressId)reportProgress(pair.progressId,data.progress);return;}if(data.ok)pair.resolve(data.result);else pair.reject(Error(data.error));};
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
 if(request.action==='clear'){resetWorker();await storage('delete','dictionary');return {ready:false,dictionary_loaded:false};}
 if(request.action==='warmup'&&preloaded)return {ready:true,preloaded:true};
 const missing='当前插件没有已保存的词典。请打开插件设置，选择 ZIP 或电脑预处理的 DB 文件并导入；重新安装插件或更换扩展身份后需要再次导入。';
 if(!hydrated&&request.action!=='import'){
  const saved=await storage('get','dictionary');check();
  if(!saved){
   if(request.action==='warmup')return {ready:false,skipped:true};
   if(request.action==='status'&&request.allowNoDictionary===true)return {...(request.maskDictionarySenses===true?MASKED_DICTIONARY_IDENTITY:NO_DICTIONARY_IDENTITY)};
   if(isAnalysis&&request.modes?.allowNoDictionary===true){
    return work({...request,action:request.action==='analyze'?'analyze-no-dictionary':'analyze-batch-no-dictionary'});
   }
   if(isAnalysis)throw Error(missing+' 或开启实验性汉字词／外来语 LLM 补充选项并启用模型审核。');
  }
  if(request.progressId)reportProgress(request.progressId,{stage:'dictionary'});
  const status=await work({action:'status',database:saved,progressId:request.progressId,maskDictionarySenses:request.maskDictionarySenses===true},saved?[saved]:[]);
  dictionaryAvailable=Boolean(saved&&status.ready);hydrated=true;
  if(request.action==='status')return status;
 }
 if(request.action==='warmup'&&!dictionaryAvailable)return {ready:false,skipped:true};
 if(request.action==='status'&&!dictionaryAvailable&&request.allowNoDictionary===true)return {...(request.maskDictionarySenses===true?MASKED_DICTIONARY_IDENTITY:NO_DICTIONARY_IDENTITY)};
 if(isAnalysis&&!dictionaryAvailable){
  if(request.modes?.allowNoDictionary===true)
   return work({...request,action:request.action==='analyze'?'analyze-no-dictionary':'analyze-batch-no-dictionary'});
  throw Error(missing+' 无词典时必须开启实验性词源补全和模型审核。');
 }
 if(request.action==='import'){
  preloaded=false;
  const upload=await storage('get',request.upload);if(!upload)throw Error('Dictionary upload expired');
  try{const result=await work({action:upload.kind==='db'?'import-db':'import',filename:upload.name,bytes:upload.bytes},[upload.bytes]);await storage('put','dictionary',result.database);hydrated=true;dictionaryAvailable=true;delete result.database;return result;}catch(error){resetWorker();throw error;}
 }
 try{const result=await work(request);if(request.action==='warmup')preloaded=true;return result;}catch(error){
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
 const controller=new AbortController();
 if(requestId){if(jobs.has(requestId)){reply({ok:false,error:'Duplicate engine request ID'});return;}jobs.set(requestId,controller);}
 const queuedAt=Date.now();
 const next=queue.then(()=>{
  if(controller.signal.aborted)throw abortError();
  const queueMs=Date.now()-queuedAt;
  if(request.progressId&&queueMs>=250)
   reportProgress(request.progressId,{stage:'engine-queue',action:request.action,queueMs});
  return dispatch(request,controller.signal);
 });queue=next.catch(()=>{});
 next.then(result=>reply({ok:true,result}),error=>reply({ok:false,error:String(error.message||error)})
 ).finally(()=>{if(requestId&&jobs.get(requestId)===controller)jobs.delete(requestId);}).catch(()=>{});
 return true;
});
