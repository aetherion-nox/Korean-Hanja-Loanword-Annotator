// The Web offscreen document owns one reusable, cancellable inference worker.
let worker,active,idle;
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
  idle=setTimeout(release,120000);
  return;
 }
 try{
  if(!worker){
   const w=worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
   w.onmessage=({data})=>{if(worker===w&&active?.id===data.id)finish(data,!data.ok);};
   w.onerror=e=>{if(worker===w)finish({ok:false,error:e.message||'Hanja-WSD 加载失败'},true);};
   w.onmessageerror=()=>{if(worker===w)finish({ok:false,error:'Hanja-WSD 返回异常'},true);};
  }
  active.timer=setTimeout(()=>finish({ok:false,error:'Hanja-WSD 推理超时，请缩小选区重试'},true),180000);
  worker.postMessage({id:active.id,rows:active.rows});
 }catch(e){finish({ok:false,error:e.message},true);}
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
 queue.push({id:msg.id,rows:msg.rows,reply});pump();return true;
});
