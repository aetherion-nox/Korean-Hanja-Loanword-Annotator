// The Web offscreen document owns one reusable, cancellable inference worker.
let worker,active,idle,usingGPU,gpuFailed=false;
const queue=[];
function release(){
 clearTimeout(idle);
 worker?.terminate();
 worker=null;
}
function finish(result,reset=false){
 const item=active;
 if(!item)return;
 clearTimeout(item.timer);
 active=null;
 if(reset)release();
 try{item.reply(result);}finally{pump();}
}
function pump(){
 if(active)return;
 clearTimeout(idle);
 active=queue.shift();
 if(!active){
  idle=setTimeout(()=>{release();gpuFailed=false;},120000);
  return;
 }
 dispatch(active.backend!=='cpu'&&!gpuFailed);
}
function dispatch(gpu){
 if(worker&&usingGPU!==gpu)release();
 usingGPU=gpu;
 const item=active;
 function fail(error){
  if(active!==item)return;
  if(!gpu)return finish({ok:false,error},true);
  // A failed device or JSEP runtime must never poison the CPU retry.
  gpuFailed=true;
  clearTimeout(item.timer);
  release();
  dispatch(false);
 }
 try{
  if(!worker){
   const url=new URL(gpu?'./worker.js?gpu':'./worker.js',import.meta.url);
   const w=worker=new Worker(url,{type:'module'});
   w.onmessage=({data})=>{
    if(worker!==w||active?.id!==data.id)return;
    if(data.ok)finish(data);
    else active.fail(data.error);
   };
   w.onerror=e=>{if(worker===w)active?active.fail(e.message||'Hanja-WSD 加载失败'):release();};
   w.onmessageerror=()=>{if(worker===w)active?active.fail('Hanja-WSD 返回异常'):release();};
  }
  item.fail=fail;
  item.timer=setTimeout(()=>fail('Hanja-WSD 推理超时，请缩小选区重试'),gpu?45000:180000);
  worker.postMessage({id:item.id,rows:item.rows});
 }catch(e){fail(e.message);}
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.tab||!msg?.id)return;
 if(msg.type==='KRA_WSD_CANCEL'){
  const i=queue.findIndex(r=>r.id===msg.id);
  const stopped={ok:false,error:'已取消 Hanja-WSD'};
  if(i>=0)queue.splice(i,1)[0].reply(stopped);
  else if(active?.id===msg.id)finish(stopped,true);
  reply({ok:true});return;
 }
 if(msg.type!=='KRA_WSD_SCORE')return;
 queue.push({id:msg.id,rows:msg.rows,backend:msg.backend,reply});pump();return true;
});
