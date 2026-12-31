import {DEFAULT_BATCH_CONTEXT_TIER} from './engine-defaults.js';
import {buildBudgetPayload,buildManualPrompt,buildReviewInstructions} from './review-payload.js';
import {canProposeExperimentalOption} from './experimental-options.js';

export const normalizeBatchContextTier=value=>['32k','128k','256k','512k','1m'].includes(value)?value:DEFAULT_BATCH_CONTEXT_TIER;
// Editable planning/request limits, not a claim about a provider's real capacity.
// The API limit controls max_tokens/max_completion_tokens/max_output_tokens;
// the manual limit controls batching only (the chat UI has its own limits).
export const DEFAULT_API_OUTPUT_TOKENS=16384;
export const DEFAULT_MANUAL_OUTPUT_TOKENS=65536;
export const MAX_CONFIGURED_OUTPUT_TOKENS=1000000;
export function normalizeOutputTokenLimit(value,manual=false){
 const fallback=manual?DEFAULT_MANUAL_OUTPUT_TOKENS:DEFAULT_API_OUTPUT_TOKENS;
 if(value===undefined||value===null||value==='')return fallback;
 const n=Number(value);
 return Number.isSafeInteger(n)&&n>=1024&&n<=MAX_CONFIGURED_OUTPUT_TOKENS?n:fallback;
}
// This is a multilingual byte heuristic, not any provider's exact tokenizer.
export const estimateTokenCount=text=>Math.ceil(new TextEncoder().encode(text||'').length/3);
const limits={'32k':32000,'128k':128000,'256k':256000,'512k':512000,'1m':1000000};
// The live API request already has a serialized input. Its completion
// cap depends on the wire answers only, never on another input projection.
export function describeOutputBudget(wire,{manual=false,batchId='00000000',smartSegmentation=false,
 experimentalHanja=false,experimentalLoanword=false,manualOutputTokenLimit=DEFAULT_MANUAL_OUTPUT_TOKENS,
 apiOutputTokenLimit=DEFAULT_API_OUTPUT_TOKENS,matchManualOutputBudget=false}={}){
 // Estimate the compact {t,c} response, with a true JSON null for unchanged text.
 const reply=JSON.stringify({...(manual?{batch_id:batchId}:{}),results:wire.filter(t=>!(smartSegmentation===true&&t.scan_only===true)).map(t=>{
  const longest=t.options.filter(o=>o.type!=='keep').reduce((answer,o)=>JSON.stringify(o.choice_id).length>JSON.stringify(answer).length?o.choice_id:answer,'');
  const proposed=((experimentalHanja===true&&canProposeExperimentalOption(t,'hanja'))||(experimentalLoanword===true&&canProposeExperimentalOption(t,'loanword')))?'漢'.repeat(Math.min(24,Math.max(8,[...t.surface].length*2))):'';
  return {t:t.target_id,c:JSON.stringify(proposed).length>JSON.stringify(longest).length?proposed:(longest||null)};
 }),...(smartSegmentation?{repairs:wire.filter((t,i)=>i%4===0).slice(0,64).map(t=>({
   sentence_id:'s0',op:t.scan_only?'add':'replace',old_target_ids:t.scan_only?[]:[t.target_id],
   start:t.start,end:t.end,surface:t.surface.slice(0,24),choice_id:'漢字詞源'
  }))}:{})});
 const outputTokens=Math.ceil(estimateTokenCount(reply)*1.1)+32;
 // The API can use the manual planner's ceiling, but never claim that the
 // provider actually supports it. The explicit API ceiling remains available.
 const effectiveApiLimit=matchManualOutputBudget?manualOutputTokenLimit:apiOutputTokenLimit;
 const outputLimit=normalizeOutputTokenLimit(manual?manualOutputTokenLimit:effectiveApiLimit,manual);
 // Ask only for what the current reply is likely to require, with generous
 // completion/reasoning slack, instead of reserving the entire configured cap.
 // The request uses this same number as max(_completion/_output)_tokens.
 const requestedOutputTokens=manual?null:Math.min(outputLimit,
  Math.max(Math.min(outputLimit,DEFAULT_API_OUTPUT_TOKENS),Math.ceil(outputTokens*1.7)+4096));
 return {outputTokens,outputLimit,requestedOutputTokens};
}

export function describeBatchBudget(context,targets,{tier=DEFAULT_BATCH_CONTEXT_TIER,manual=false,wireIds=false,batchId='00000000',reviewPosFilter=true,experimentalHanja=false,experimentalLoanword=false,dictionaryFree=false,smartSegmentation=false,manualOutputTokenLimit=DEFAULT_MANUAL_OUTPUT_TOKENS,apiOutputTokenLimit=DEFAULT_API_OUTPUT_TOKENS,matchManualOutputBudget=false}={},preparedManualText){
 tier=normalizeBatchContextTier(tier);
 const wire=wireIds?targets:targets.map((t,i)=>({...t,target_id:manual?'t'+i:'b0t'+i}));
 const config={reviewPosFilter,experimentalHanja,experimentalLoanword,dictionaryFree,smartSegmentation,referenceSubtitle:wire.some(t=>!!t.reference_context)};
 const input=manual?(preparedManualText??buildManualPrompt(context,wire,batchId,config)):
  buildReviewInstructions(config)+'\n'+JSON.stringify(buildBudgetPayload(wire,config));
 const {outputTokens,outputLimit,requestedOutputTokens}=describeOutputBudget(wire,{
  manual,batchId,smartSegmentation,experimentalHanja,experimentalLoanword,
  manualOutputTokenLimit,apiOutputTokenLimit,matchManualOutputBudget
 });
 const contextTokens=limits[tier],inputTokens=estimateTokenCount(input)+(manual?0:64);
 const safetyTokens=contextTokens?Math.ceil(contextTokens*.08)+1024:0;
 const reservedOutputTokens=manual?outputTokens:requestedOutputTokens;
 const totalTokens=inputTokens+reservedOutputTokens+safetyTokens;
 return {tier,label:tier==='32k'?'32K':tier==='128k'?'128K':tier==='256k'?'256K':tier==='512k'?'512K':'1M',estimated:true,contextTokens,inputTokens,outputTokens,reservedOutputTokens,safetyTokens,outputLimit,requestedOutputTokens,matchManualOutputBudget:!manual&&matchManualOutputBudget,totalTokens,remainingTokens:contextTokens===null?null:contextTokens-totalTokens};
}

// Avoid materializing a speculative full article when just the sentence
// text, token lists or definitions are already very large. This is only a
// cost guard. An exact budget is always required to accept a batch.
function smallTail(rows,start,tier,outputLimit){
 if(rows.length-start>Math.min(4096,limits[tier]/256,outputLimit/16))return false;
 let left=limits[tier]*2;
 const seen=new Set();
 for(let i=start;i<rows.length;i++){
  const t=rows[i].target;
  if(!seen.has(t.context)){
   seen.add(t.context);
   left-=(t.context?.length||0)*3+(t.repair_context?.kiwi_tokens?.length||0)*32;
  }
  for(const option of t.options){
   left-=48;
   if(Array.isArray(option.definitions))for(const definition of option.definitions)left-=(definition?.length||0)*3;
  }
  if(left<0)return false;
 }
 return true;
}

export function contextReviewBatches(items,context='',{tier=DEFAULT_BATCH_CONTEXT_TIER,manual=false,reviewPosFilter=true,experimentalHanja=false,experimentalLoanword=false,dictionaryFree=false,smartSegmentation=false,manualOutputTokenLimit=DEFAULT_MANUAL_OUTPUT_TOKENS,apiOutputTokenLimit=DEFAULT_API_OUTPUT_TOKENS,matchManualOutputBudget=false}={}){
 tier=normalizeBatchContextTier(tier);if(tier==='current')throw Error('Explicit context capacity required');
 const rows=items.flatMap(item=>item.result.unresolved.map(target=>({item,target}))),batches=[];
 const fits=budget=>budget.totalTokens<=budget.contextTokens&&budget.outputTokens<=budget.outputLimit;
 const settings={tier,manual,reviewPosFilter,experimentalHanja,experimentalLoanword,dictionaryFree,
  smartSegmentation,manualOutputTokenLimit,apiOutputTokenLimit,matchManualOutputBudget};
 for(let start=0;start<rows.length;){
  // Keep only scalar budgets for intermediate probes. No need to join a
  // book's paragraphs, retain slices or collect owners until the cut is final.
  const memo=new Map();
  const evaluate=count=>{
   if(!memo.has(count)){
    const targets=rows.slice(start,start+count).map(r=>r.target);
    memo.set(count,describeBatchBudget('',targets,settings));
   }
   return memo.get(count);
  };
  const first=evaluate(1);
  if(!fits(first))throw Error(`单个待选词及其完整上下文/释义超出 ${first.label} 输入或答案预算；请选更大档位或缩小文本范围。`);
  const remaining=rows.length-start;
  let low=1,high=remaining;
  // Try the entire tail only for a bounded article. Otherwise keep the
  // exponential search, including its single-occurrence fit check.
  if(smallTail(rows,start,tier,first.outputLimit)&&fits(evaluate(remaining)))low=remaining;
  while(low<high){
   const count=Math.min(low*2,high);
   if(!fits(evaluate(count))){high=count-1;break;}
   low=count;
  }
  while(low<high){const middle=Math.ceil((low+high)/2);if(fits(evaluate(middle)))low=middle;else high=middle-1;}
  const group=rows.slice(start,start+low);
  const batch={rows:group,items:[...new Set(group.map(r=>r.item))],context:'',budget:evaluate(low)};
  const next=low<remaining?evaluate(low+1):null;
  batch.budget.limitReason=next?(next.outputTokens>next.outputLimit?'output':'context'):'end';
  // Page-wide context is optional; every occurrence's actual sentence is mandatory.
  if(context&&context.length<=batch.budget.contextTokens*3){
   // shared-pools-v5 serializes each target's own sentence. Changing
   // the outer context cannot change that payload or its token count.
   batch.context=context;
  }else batch.context=[...new Set(group.map(r=>r.target.context))].join('\n');
  batches.push(batch);start+=low;
 }
 return batches;
}
