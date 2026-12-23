import {filterReviewTarget} from '../review-pos.js';

export function webSettings(base,backend){
 if(!['browser','cpu','cuda'].includes(backend))return base;
 // A temporary overlay. Switching off WSD restores all original API/manual settings.
 return {...base,wsd:'browser',enableModelReview:true,manualModelReview:false,
  experimentalHanja:false,experimentalLoanword:false,smartSegmentation:false,
  maskDictionarySenses:false};
}
// Apply before local analysis, personal dictionary lookup and cache key generation.
// Keep selection review intact: the pipeline narrows reviewAll to selected spans.
export function wsdRequest(message){
 if(message.modes?.hanja===false)throw Error('内置汉字词消歧需要先勾选「汉字词」。');
 return {...message,modes:{...message.modes,hanja:true,loanword:false}};
}
export function wsdOutput(post,settings,message){
 // Final guard for direct annotations added after the engine (e.g. inline
 // spellings), restored entries and custom dictionary fragments.
 const strict=message.reviewAll||settings.reviewAllCandidates||settings.reviewLocalConversions;
 return event=>{
  if(event.type!=='RESULTS')return post(event);
  const results=event.results.map(row=>({...row,annotations:
   strict&&event.source==='local'?[]:row.annotations.filter(a=>a.type==='hanja')}));
  return post({...event,results});
 };
}
export function candidates(target,config){
 if(!/^[가-힣]{2,8}$/u.test(target.surface)||target.scan_only||target.proper_noun||
    target.suspected_person_name||target.protected_name_boundary||target.dictionary_person_name||
    target.dictionary_name_overlap||target.dictionary_name_homograph||
    target.context?.slice(target.start,target.end)!==target.surface)return [];
 const options=filterReviewTarget(target,config).options;
 const unique=new Map();
 for(const option of options){
  if(option.type==='keep')continue;
  // Run6 cannot decide between a native sense, a loanword and Hanja.
  // A personal dictionary also represents a single pure origin as one segment.
  const parts=option.segments;
  if(parts?.length&&(parts.length!==1||parts[0].type!=='hanja'||parts[0].start!==0||
     parts[0].end!==target.surface.length||parts[0].replacement!==option.replacement))return [];
  if(option.type!=='hanja'||!/^\p{Script=Han}+$/u.test(option.replacement)||
     [...option.replacement].length!==target.surface.length)return [];
  if(!unique.has(option.replacement))unique.set(option.replacement,option);
 }
 return unique.size>=2&&unique.size<=64?[...unique.values()]:[];
}
export function inputFor(target,options){
 const {context,start,end,surface}=target;
 // Browser offsets are UTF-16. Crop after locating the exact occurrence.
 const left=Array.from(context.slice(Math.max(0,start-240),start)).slice(-120).join('');
 const right=Array.from(context.slice(end,end+240)).slice(0,120).join('');
 return {left,surface,right,candidates:options.map(o=>o.replacement)};
}
export function pick(options,scores){
 if(!Array.isArray(scores)||scores.length!==options.length||!scores.every(Number.isFinite))
  throw Error('Hanja-WSD 模型返回了无效分数');
 const top=Math.max(...scores);
 const probability=1/scores.reduce((sum,v)=>sum+Math.exp(v-top),0);
 return probability>=0.80?options[scores.indexOf(top)].choice_id:null;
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
 return {provider:'hanja-wsd',model:'run6',manualReview:false,reviewPosFilter:settings.reviewPosFilter,
  candidateScorer:{
   cacheId:'run6-v3-80-'+backend,
   eligible:(target)=>candidates(target,settings).length>1,
   async choose(targets,signal,diagnostic){
    signal?.throwIfAborted();
    const choices=targets.map(t=>candidates(t,settings));
    if(choices.some(c=>c.length<2))throw Error('Hanja-WSD 候选已变化');
    const rows=targets.map((t,i)=>inputFor(t,choices[i]));
    const started=Date.now();
    const {scores,device}=await run(backend,rows,signal);
    signal?.throwIfAborted();
    if(!Array.isArray(scores)||scores.length!==rows.length)throw Error('Hanja-WSD 返回数量不符');
    const results=targets.map((t,i)=>({t:t.target_id,c:pick(choices[i],scores[i])}));
    diagnostic({stage:'hanja-wsd',level:'info',message:'Hanja-WSD Base · '+device+' · '+rows.length+' 词 / '+
      choices.reduce((n,c)=>n+c.length,0)+' 个候选 · '+(Date.now()-started)+' ms · 保留原文 '+results.filter(r=>r.c===null).length+' 词'});
    return {results};
   }
  }
 };
}
