import {Tokenizer} from './tokenizers.mjs';
let session,tok,ort,words,scale,pos,deviceError;
const asset=name=>new URL(name,import.meta.url).href;
const gpu=new URL(import.meta.url).searchParams.has('gpu');
async function read(name){
 const r=await fetch(asset(name));
 if(!r.ok)throw Error('缺少本地 Hanja-WSD 文件 '+name);
 return name.endsWith('.json')?r.json():r.arrayBuffer();
}
async function init(){
 if(session)return;
 if(gpu){
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  const info=adapter?.info;
  if(!adapter||adapter.isFallbackAdapter||info?.isFallbackAdapter||
     /swiftshader|llvmpipe|software/i.test([info?.architecture,info?.description].join(' ')))
   throw Error('WebGPU unavailable');
  ort=await import('./ort.webgpu.min.mjs');
  ort.env.webgpu.adapter=adapter;
 }else ort=await import('./ort.wasm.min.mjs');
 ort.env.wasm.numThreads=1;
 ort.env.wasm.wasmPaths=asset('./');
 const [vocab,config,table,scales,positions]=await Promise.all(
  ['tokenizer.json','tokenizer_config.json','words.i8','scales.f32','positions.f32'].map(read));
 tok=new Tokenizer(vocab,config);
 words=new Int8Array(table);
 scale=new Float32Array(scales);
 pos=new Float32Array(positions);
 if(words.length!==scale.length*768||pos.length!==128*768)throw Error('Hanja-WSD 词向量不完整');
 session=await ort.InferenceSession.create(asset(gpu?'gpu.onnx':'cpu.onnx'),{
  executionProviders:[gpu?'webgpu':'wasm'],graphOptimizationLevel:gpu?'basic':'all',
  externalData:[{path:'weights.bin',data:asset('weights.bin')}]
 });
 if(gpu){
  const device=await ort.env.webgpu.device;
  if(!device)throw Error('WebGPU initialization failed');
  device.lost.then(()=>{deviceError='WebGPU device lost';});
  device.addEventListener('uncapturederror',()=>{deviceError='WebGPU execution failed';});
 }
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
  if(!l.length&&!r.length)return null;
  const k=Math.max(1,Math.ceil((ids.length-budget)/2));
  if(l.length>r.length)l=l.slice(k);
  else r=r.slice(0,-k);
 }
}
// Leave the full vocabulary in host memory and expand just this batch.
async function run(batch,len){
 if(deviceError)throw Error(deviceError);
 const count=batch.length;
 const vectors=new Float32Array(count*len*768);
 const mask=new Float32Array(count*len).fill(-10000);
 for(let i=0;i<count;i++){
  const {ids}=batch[i];
  mask.fill(0,i*len,i*len+ids.length);
  for(let j=0;j<ids.length;j++){
   const id=ids[j],s=scale[id],base=(i*len+j)*768;
   for(let k=0;k<768;k++)vectors[base+k]=words[id*768+k]*s+pos[j*768+k];
  }
 }
 const {scores}=await session.run({
  vectors:new ort.Tensor('float32',vectors,[count,len,768]),
  mask:new ort.Tensor('float32',mask,[count,1,1,len])
 });
 try{
  if(deviceError)throw Error(deviceError);
  if(scores.data.length!==count||!scores.data.every(Number.isFinite))throw Error('无效模型分数');
  batch.forEach(({output,index},i)=>{output[index]=scores.data[i];});
 }finally{scores.dispose();}
}
async function predict(rows){
 await init();
 const groups=rows.map(row=>{
  const list=pairs(row);
  return list?{list,len:Math.max(...list.map(ids=>ids.length)),output:new Array(list.length)}:{list:null,output:null};
 });
 // Keep each target together where possible. Sorting reduces attention padding
 // without changing the mapping between scores, candidates and text offsets.
 let batch=[],len=0;
 const capacity=len=>Math.min(gpu?32:12,Math.floor((gpu?1536:1024)/len));
 for(const group of groups.filter(g=>g.list).sort((a,b)=>b.len-a.len)){
  const limit=capacity(len||group.len);
  if(batch.length&&(batch.length+group.list.length>limit||len>group.len*1.5)){
   await run(batch,len);
   batch=[];
  }
  for(const [index,ids] of group.list.entries()){
   if(!batch.length)len=group.len;
   batch.push({ids,index,output:group.output});
   if(batch.length>=capacity(len)){
    await run(batch,len);batch=[];
   }
  }
 }
 if(batch.length)await run(batch,len);
 return groups.map(g=>g.output);
}
self.onmessage=async({data:{id,rows}})=>{
 try{self.postMessage({id,ok:true,device:gpu?'WebGPU':'CPU · WASM INT8',scores:await predict(rows)});}
 catch(e){self.postMessage({id,ok:false,error:'Hanja-WSD: '+String(e.message||e).slice(0,350)});}
};
