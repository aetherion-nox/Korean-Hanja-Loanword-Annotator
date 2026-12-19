// Keep the unmodified, content-addressed Blob outside chrome.storage and the extension directory.
export const digest='cc497fe8f033b52b3b8b00a7669e9661435432f9d4cd43f7ed24400c01507a93';
const file='Hy-MT2-1.8B-1.25Bit.gguf';
export const sources={
 GitHub:'https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/model-hymt2-1.8b-1.25bit-v1/'+file,
 ModelScope:'https://modelscope.cn/models/Tencent-Hunyuan/Hy-MT2-1.8B-1.25Bit-GGUF/resolve/master/'+file,
 HuggingFace:'https://huggingface.co/tencent/Hy-MT2-1.8B-1.25Bit-GGUF/resolve/main/'+file
};
export function modelStore(action='get',blob){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('kra-local-models',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('weights');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const db=req.result;
   try{
    const tx=db.transaction('weights',action==='get'?'readonly':'readwrite');
    const store=tx.objectStore('weights');
    const op=action==='put'?store.put(blob,digest):action==='delete'?store.delete(digest):store.get(digest);
    tx.oncomplete=()=>resolve(op.result);
    tx.onabort=()=>reject(tx.error||Error('本地存储失败'));
   }catch(e){reject(e);}finally{db.close();}
  };
 });
}
export async function readVerified(stream,size,signal,progress,hash){
 const reader=stream.getReader();
 const parts=[];
 let received=0;
 try{
  for(;;){
   signal.throwIfAborted();
   const {done,value}=await reader.read();
   if(done)break;
   received+=value.byteLength;
   if(received>size)throw Error('文件过大');
   hash.update(value);
   parts.push(new Blob([value]));
   progress(received);
  }
  signal.throwIfAborted();
  if(received!==size||hash.hex()!==digest)throw Error('模型大小或 SHA-256 校验失败');
  return new Blob(parts);
 }finally{await reader.cancel().catch(()=>{});}
}
