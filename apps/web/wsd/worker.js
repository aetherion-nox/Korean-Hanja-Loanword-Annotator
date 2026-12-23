import * as ort from './ort.wasm.min.mjs';
import {Tokenizer} from './tokenizers.mjs';
let session,tok;
const asset=name=>new URL(name,import.meta.url).href;
async function init(){
 if(session)return;
 ort.env.wasm.numThreads=1;
 ort.env.wasm.wasmPaths=asset('./');
 const read=async name=>{
  const r=await fetch(asset(name));
  if(!r.ok)throw Error('缺少本地 Hanja-WSD 文件 '+name);
  return r.json();
 };
 tok=new Tokenizer(await read('tokenizer.json'),await read('tokenizer_config.json'));
 session=await ort.InferenceSession.create(asset('run6.onnx'),{executionProviders:['wasm']});
}
const encode=s=>tok.encode(s,{add_special_tokens:false}).ids;
function pairs({left,surface,right,candidates}){
 const suffixes=candidates.map(encode);
 const budget=124-Math.max(...suffixes.map(c=>c.length));
 let l=Array.from(left),r=Array.from(right);
 // Retokenize a shrinking whole marked span, never independently tokenize
 // the particle on the right. No prefix truncation can remove the target.
 for(;;){
  const ids=encode(l.join('')+'【'+surface+'】'+r.join(''));
  if(ids.length<=budget)return suffixes.map(c=>[0,...ids,2,2,...c,2]);
  if(!l.length&&!r.length)throw Error('Hanja-WSD 目标超出窗口');
  const k=Math.max(1,Math.ceil((ids.length-budget)/2));
  if(l.length>r.length)l=l.slice(k);
  else r=r.slice(0,-k);
 }
}
async function predict(rows){
 await init();
 const grouped=rows.map(pairs);
 const list=grouped.flat();
 const logits=[];
 for(let i=0;i<list.length;i+=12){
  const batch=list.slice(i,i+12);
  const len=Math.max(...batch.map(x=>x.length));
  const dims=[batch.length,len];
  const ids=new BigInt64Array(len*batch.length).fill(1n);
  const mask=new BigInt64Array(ids.length);
  for(const [j,x] of batch.entries()){
   ids.set(x.map(BigInt),j*len);
   mask.fill(1n,j*len,j*len+x.length);
  }
  const {scores}=await session.run({input_ids:new ort.Tensor('int64',ids,dims),
    attention_mask:new ort.Tensor('int64',mask,dims)});
  logits.push(...scores.data);
  scores.dispose();
 }
 return grouped.map(g=>logits.splice(0,g.length));
}
self.onmessage=async({data:{id,rows}})=>{
 try{self.postMessage({id,ok:true,device:'WASM INT8',scores:await predict(rows)});}
 catch(e){self.postMessage({id,ok:false,error:'Hanja-WSD: '+String(e.message||e).slice(0,350)});}
};
