// Keep the unmodified, content-addressed data outside chrome.storage and the extension directory.
export const digest='cc497fe8f033b52b3b8b00a7669e9661435432f9d4cd43f7ed24400c01507a93';
const file='Hy-MT2-1.8B-1.25Bit.gguf';
export const sources={
 GitHub:'https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/model-hymt2-1.8b-1.25bit-v1/'+file,
 ModelScope:'https://modelscope.cn/models/Tencent-Hunyuan/Hy-MT2-1.8B-1.25Bit-GGUF/resolve/master/'+file,
 HuggingFace:'https://huggingface.co/tencent/Hy-MT2-1.8B-1.25Bit-GGUF/resolve/main/'+file
};
// Store bounded ArrayBuffers rather than a large composite Blob. Only publish
// a generation after verification. A cancelled replacement keeps the old one.
const chunkSize=4*1024*1024;
async function withDB(fn){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('kra-local-models',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('weights');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>resolve(req.result);
 });
 const op=(method,key,value)=>new Promise((resolve,reject)=>{
  const tx=db.transaction('weights',method==='get'?'readonly':'readwrite');
  const store=tx.objectStore('weights');
  const req=method==='put'?store.put(value,key):store[method](key);
  tx.oncomplete=()=>resolve(req.result);
  tx.onabort=()=>reject(tx.error||Error('本地存储失败'));
 });
 try{return await fn(op);}finally{db.close();}
}
const prefix=slot=>digest+'/'+slot+'/';
const clearSlot=(op,slot)=>op('delete',IDBKeyRange.bound(prefix(slot),prefix(slot)+'~'));
export async function modelStore(action='get'){
 return navigator.locks.request(digest,()=>withDB(async op=>{
  if(action==='delete'){
   await op('delete',digest);
   for(const slot of [0,1])await clearSlot(op,slot);
   return;
  }
  const meta=await op('get',digest);
  if(!meta||action==='get')return meta;
  const weights=new Uint8Array(meta.size);
  for(let i=0;i<meta.chunks;i++){
   const part=await op('get',prefix(meta.slot)+i);
   if(!part||part.byteLength!==Math.min(chunkSize,meta.size-i*chunkSize))
    throw Error('模型文件不完整，请删除后重新下载。');
   weights.set(new Uint8Array(part),i*chunkSize);
  }
  return weights;
 }));
}
export async function readVerified(stream,size,signal,progress,hash){
 const reader=stream.getReader();
 try{
  return await navigator.locks.request(digest,{signal},()=>withDB(async op=>{
   const old=await op('get',digest);
   const slot=old?.slot===0?1:0;
   await clearSlot(op,slot);
   let received=0,chunks=0,used=0;
   const buffer=new Uint8Array(chunkSize);
   try{
    for(;;){
     signal.throwIfAborted();
     const {done,value}=await reader.read();
     if(done)break;
     received+=value.byteLength;
     if(received>size)throw Error('文件过大');
     hash.update(value);
     for(let pos=0;pos<value.length;){
      const n=Math.min(chunkSize-used,value.length-pos);
      buffer.set(value.subarray(pos,pos+n),used);
      used+=n;pos+=n;
      if(used===chunkSize){
       await op('put',prefix(slot)+chunks++,buffer.buffer);
       used=0;
      }
     }
     progress(received);
    }
    if(received!==size||hash.hex()!==digest)throw Error('模型大小或 SHA-256 校验失败');
    if(used)await op('put',prefix(slot)+chunks++,buffer.slice(0,used).buffer);
    signal.throwIfAborted();
    await op('put',digest,{size,chunks,slot});
   }catch(e){await clearSlot(op,slot);throw e;}
   if(old)await clearSlot(op,old.slot);
   return true;
  }));
 }finally{await reader.cancel().catch(()=>{});}
}
