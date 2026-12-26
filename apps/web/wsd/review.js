import {filterReviewTarget} from '../review-pos.js';
import {projectAnnotation} from '../local-engine.js';

// Policy version is part of both analysis and model-cache identities.
const POLICY='run6-origin-v4';
const MIN_SCORE=1;
const MIN_PROBABILITY=.80;
const ORIGIN_TYPES=new Set(['hanja','loanword','mixed']);

export function webSettings(base,backend){
 if(!['browser','cpu','cuda'].includes(backend))return base;
 // A temporary overlay. Switching off WSD restores all original API/manual settings.
 return {...base,wsd:'browser',wsdPolicy:POLICY,enableModelReview:true,manualModelReview:false,
  experimentalHanja:false,experimentalLoanword:false,smartSegmentation:false,
  maskDictionarySenses:false};
}
// Apply before local analysis, personal dictionary lookup and cache key generation.
// Keep selection review intact: the pipeline narrows reviewAll to selected spans.
export function wsdRequest(message){
 if(!message.modes?.hanja&&!message.modes?.loanword)throw Error('请至少启用一种标注。');
 return message;
}
export function wsdOutput(post,settings,message){
 // Respect the actual mode selection. Mixed candidates are projected into
 // separate Hanja/loanword fragments by the existing dictionary validator.
 const strict=message.reviewAll||settings.reviewAllCandidates||settings.reviewLocalConversions;
 const modes=message.modes||{hanja:true,loanword:true};
 return event=>{
  if(event.type!=='RESULTS')return post(event);
  const results=event.results.map(row=>({...row,annotations:row.annotations.filter(a=>
   modes[a.type]===true&&(!strict||event.source!=='local'||
      a.evidence_source==='inline_hanja_parentheses'))}));
  return post({...event,results,localScorer:true});
 };
}
export function candidates(target,config={}){
 // The tokenizer has a fixed window; the worker also checks the exact
 // tokenized length of each complete marked target without truncating it.
 if(typeof target.surface!=='string'||!/[가-힣]/u.test(target.surface)||
    Array.from(target.surface).length>80||target.scan_only||
    !Number.isInteger(target.start)||!Number.isInteger(target.end)||
    typeof target.context!=='string'||target.context.slice(target.start,target.end)!==target.surface)return [];
 // Respect both existing protection switches, never invent names or bypass
 // the upstream dictionary/word-boundary validation.
 if(config.nameProtection!==false&&(target.proper_noun||target.suspected_person_name||
    target.protected_name_boundary||target.dictionary_person_name||
    target.dictionary_name_overlap||target.dictionary_name_homograph))return [];
 if(config.filterDictionaryPeople!==false&&target.dictionary_person_name)return [];
 const options=filterReviewTarget(target,config).options;
 const unique=new Map();
 for(const option of options){
  // Native/nonconversion senses are represented by rejecting the origin,
  // not by pretending that the run6 model was trained on a literal KEEP tag.
  if(!ORIGIN_TYPES.has(option.type)||typeof option.choice_id!=='string'||
     option.entry_id==null||String(option.entry_id).startsWith('experimental:')||
     typeof option.replacement!=='string'||!option.replacement||
     Array.from(option.replacement).length>220)continue;
  let fragments;
  try{
   fragments=projectAnnotation(target.context,{...target,...option,
    start:target.start,end:target.end,surface:target.surface});
  }catch{continue;}
  if(!fragments.length||fragments.some(a=>config.modes&&config.modes[a.type]!==true))continue;
  const signature=JSON.stringify(fragments.map(a=>[a.start,a.end,a.type,a.replacement]));
  const previous=unique.get(option.replacement);
  // One spelling cannot be scored twice; if two projections differ, retain
  // neither rather than select a segmentation that the model cannot distinguish.
  if(previous&&previous.signature!==signature)unique.set(option.replacement,{signature:null,option:null});
  else if(!previous)unique.set(option.replacement,{signature,option});
 }
 const result=[...unique.values()].map(v=>v.option).filter(Boolean);
 return result.length<=64?result:[];
}
export function inputFor(target,options){
 const {context,start,end,surface}=target;
 // Browser offsets are UTF-16. Crop after locating the exact occurrence.
 const left=Array.from(context.slice(Math.max(0,start-240),start)).slice(-120).join('');
 const right=Array.from(context.slice(end,end+240)).slice(0,120).join('');
 return {left,surface,right,candidates:options.map(o=>o.replacement)};
}
export function pick(options,scores){
 if(scores===null)return null; // Complete target exceeded the tokenizer window.
 if(!options.length||!Array.isArray(scores)||scores.length!==options.length||!scores.every(Number.isFinite))
  throw Error('Hanja-WSD 模型返回了无效分数');
 const top=Math.max(...scores);
 // Softmax alone always accepts a singleton. An absolute logit gate is
 // essential when the correct dictionary sense is missing. This is a
 // conservative heuristic, not a trained KEEP probability.
 if(top<MIN_SCORE)return null;
 const probability=1/scores.reduce((sum,v)=>sum+Math.exp(v-top),0);
 return probability>=MIN_PROBABILITY?options[scores.indexOf(top)].choice_id:null;
}
async function score(backend,rows,signal){
 // The dictionary status check has already created the offscreen document.
 const id=crypto.randomUUID();
 const cancel=()=>chrome.runtime.sendMessage({type:'KRA_WSD_CANCEL',id}).catch(()=>{});
 signal?.addEventListener('abort',cancel,{once:true});
 try{
  const result=await chrome.runtime.sendMessage({type:'KRA_WSD_SCORE',id,rows,backend});
  signal?.throwIfAborted();
  if(!result?.ok)throw Error(result?.error||'浏览器 Hanja-WSD 未响应，请重新加载扩展');
  // Surface the last real scoring run without storing words or page text.
  chrome.storage.session?.set({hanjaWsdLast:{backend,device:result.device}}).catch(()=>{});
  return result;
 }finally{signal?.removeEventListener('abort',cancel);}
}
export function wsdConfig(settings,run=score){
 const backend=settings.wsd;
 // Per-operation score cache. Cache exact model inputs only, never transient
 // choice IDs. A different context/order, run or model starts fresh.
 const recent=new Map();
 const prepared=new WeakMap();
 function optionsFor(t){
  if(!prepared.has(t))prepared.set(t,candidates(t,settings));
  return prepared.get(t);
 }
 return {provider:'hanja-wsd',model:'run6',manualReview:false,reviewPosFilter:settings.reviewPosFilter,
  candidateScorer:{
   cacheId:POLICY+'-'+backend,
   eligible:target=>optionsFor(target).length>0,
   cost:target=>optionsFor(target).length,
   async choose(targets,signal,diagnostic){
    signal?.throwIfAborted();
    const choices=targets.map(optionsFor);
    if(choices.some(c=>!c.length))throw Error('Hanja-WSD 候选已变化');
    const rows=targets.map((t,i)=>inputFor(t,choices[i]));
    const started=Date.now();
    const keys=rows.map(row=>JSON.stringify(row));
    const unique=new Map();
    const resolved=new Map();
    keys.forEach((key,i)=>{
     if(recent.has(key))resolved.set(key,recent.get(key));
     else unique.set(key,rows[i]);
    });
    let device='任务内复用';
    if(unique.size){
     const response=await run(backend,[...unique.values()],signal);
     signal?.throwIfAborted();
     device=response.device;
     if(!Array.isArray(response.scores)||response.scores.length!==unique.size)
      throw Error('Hanja-WSD 返回数量不符');
     let index=0;
     for(const key of unique.keys())resolved.set(key,response.scores[index++]);
    }
    const scores=keys.map(key=>resolved.get(key));
    const results=targets.map((t,i)=>({t:t.target_id,c:pick(choices[i],scores[i])}));
    for(const key of unique.keys()){
     recent.set(key,resolved.get(key));
     if(recent.size>512)recent.delete(recent.keys().next().value);
    }
    diagnostic({stage:'hanja-wsd',level:'info',message:'Hanja-WSD Base · '+device+' · '+rows.length+' 词 / '+
      choices.reduce((n,c)=>n+c.length,0)+' 个候选 · 实算 '+unique.size+' 词 · '+(Date.now()-started)+' ms · 保留原文 '+results.filter(r=>r.c===null).length+' 词'});
    return {results};
   }
  }
 };
}
