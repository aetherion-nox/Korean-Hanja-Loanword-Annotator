import {sources,modelStore,readVerified} from './hymt-store.js';

export function setupModel(activate){
 const by=id=>document.getElementById(id);
 const start=by('hyStart'),pick=by('hyPick'),file=by('hyFile'),remove=by('hyDelete');
 const source=by('hySource'),status=by('hyStatus'),bar=by('hyProgress'),stop=by('hyStop');
 let controller,ready=false;
 const say=s=>{status.textContent=s;};
 function update(){
  start.textContent=ready?'启用已下载模型':'下载并启用';
  remove.hidden=!ready;
  stop.hidden=bar.hidden=!controller;
  for(const el of [start,pick,remove,source])el.disabled=!!controller;
 }
 async function refresh(){
  if(controller)return;
  ready=!!await modelStore();
  say(ready?'已校验 · 可离线使用':'尚未下载');
  update();
 }
 async function fetchOne(name,size,signal){
  const timeout=new AbortController();
  let timer,last=0;
  const reset=()=>{clearTimeout(timer);timer=setTimeout(()=>timeout.abort(),35000);};
  const abort=()=>timeout.abort();
  signal.addEventListener('abort',abort,{once:true});
  try{
   reset();
   say('正在连接 '+name+'…');
   const response=await fetch(sources[name],{credentials:'omit',referrerPolicy:'no-referrer',signal:timeout.signal});
   if(!response.ok||!response.body)throw Error('HTTP '+response.status);
   return await readVerified(response.body,size,signal,n=>{
    if(n-last<262144&&n!==size)return;
    reset();last=n;bar.value=n;
    say(name+' · 下载并校验 '+Math.floor(100*n/size)+'%');
   },globalThis.sha256.create());
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
 }
 async function install(localFile){
  if(controller)return;
  controller=new AbortController();
  const signal=controller.signal;
  const size=Number(bar.max);
  bar.value=0;
  update();
  try{
   let blob;
   if(localFile){
    if(localFile.size!==size)throw Error('文件大小不符，请选择原版 Hy-MT2-1.8B-1.25Bit.gguf');
    say('正在校验本地文件…');
    blob=await readVerified(localFile.stream(),size,signal,n=>bar.value=n,globalThis.sha256.create());
   }else if(!await modelStore()){
    const errors=[];
    for(const name of source.value==='auto'?Object.keys(sources):[source.value]){
     signal.throwIfAborted();
     try{blob=await fetchOne(name,size,signal);break;}
     catch(e){errors.push(name+' '+e.message);}
    }
    signal.throwIfAborted();
    if(!blob)throw Error(errors.join(' / ')+'。可改用本地导入。');
   }
   signal.throwIfAborted();
   stop.hidden=true;
   if(blob){say('校验通过，正在保存…');await modelStore('put',blob);}
   ready=true;
   say(await activate()?'已启用 · 离线模型审核 · 需要词典':'已保存。请选择 Hy-MT2 后点击启用。');
  }catch(e){say(signal.aborted?'已取消':e.message);}
  finally{controller=null;update();}
 }
 start.onclick=()=>install();
 pick.onclick=()=>file.click();
 file.onchange=()=>{const selected=file.files[0];file.value='';if(selected)install(selected);};
 stop.onclick=()=>controller?.abort();
 remove.onclick=async()=>{
  if(!confirm('删除本机 Hy-MT2 模型？保留配置和词典，重新使用时需要下载。'))return;
  try{
   await modelStore('delete');
   const channel=new BroadcastChannel('kra-hymt-delete');
   channel.postMessage('delete');channel.close();
   await refresh();
  }catch(e){say(e.message);}
 };

 return {refresh,installed:async()=>!!await modelStore()};
}
