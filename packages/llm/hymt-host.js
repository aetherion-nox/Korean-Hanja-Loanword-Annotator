// One worker per offscreen document. Serialize calls to the WASM context.
let worker,tail=Promise.resolve(),idle;
const jobs=new Map();
const deletion=new BroadcastChannel('kra-hymt-delete');
deletion.onmessage=()=>{
 for(const job of jobs.values())job.abort();
 release();
};
function release(){worker?.terminate();worker=null;}
function run(message,signal){
 signal.throwIfAborted();
 clearTimeout(idle);
 worker??=new Worker(new URL('./hymt-worker.js',import.meta.url),{type:'module'});
 return new Promise((resolve,reject)=>{
  const stop=()=>finish({error:'Hy-MT2 cancelled'});
  let progress='worker startup';
  const timer=setTimeout(()=>finish({error:'Hy-MT2 inference timeout: '+progress}),240000);
  function finish(reply){
   clearTimeout(timer);
   signal.removeEventListener('abort',stop);
   if(reply.error){release();reject(Error(reply.error));}
   else{idle=setTimeout(release,120000);resolve(reply);}
  }
  signal.addEventListener('abort',stop,{once:true});
  worker.onerror=e=>finish({error:e.message||'Hy-MT2 worker failed'});
  worker.onmessage=e=>{if(e.data.progress)progress=e.data.progress;else finish(e.data);};
  worker.postMessage(message);
 });
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.tab||message.type!=='KRA_HYMT')return;
 const {id,text,count,cancel}=message;
 if(cancel){jobs.get(id)?.abort();reply({});return;}
 const controller=new AbortController();
 jobs.set(id,controller);
 const task=tail.then(()=>run({text,count},controller.signal));
 tail=task.catch(()=>{});
 task.then(reply,error=>reply({error:error.message})).finally(()=>jobs.delete(id));
 return true;
});
