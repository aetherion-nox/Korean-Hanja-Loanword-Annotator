import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanLoanword} from '../mixed-origin-alignment.js';
import {projectAnnotation} from '../local-engine.js';
import {buildReviewPayload} from '../review-payload.js';
import {createParagraphPlanFromSources} from '../paragraph-plan.js';
import {runSentencePipeline} from '../annotation-pipeline.js';

test('remove dictionary arrows and triangles only in origins, preserving symbols and source',()=>{
 for(const label of ['▼health','▲ health','▾health△','⬆️health⬇️','↑health↓','↗health↙','◀health▶','🔽health🔼','←health→']){
  assert.equal(cleanLoanword(label),'health');
  const option={type:'loanword',choice_id:'c0',entry_id:42,definitions:['▼原文'],replacement:label};
  const target={target_id:'t0',surface:'헬스',context:'▼헬스',start:1,end:3,options:[option]};
  assert.equal(projectAnnotation(target.context,{...target,...option})[0].replacement,'health');
  const c=buildReviewPayload(target.context,[target],{}).payload.candidates[0];
  assert.equal(c.replacement,'health');
  assert.equal(option.replacement,label);
 }
 assert.equal(cleanLoanword('C++ · Wi-Fi A/B & café'),'C++ · Wi-Fi A/B & café');
 assert.equal(cleanLoanword('▼️ ▲'),'');
});

test('complete mixed answers survive live, cached, split-node and manual recovery projection',async()=>{
 const text='도요타자동차',cache=new Map(),identity={engine_version:'test',dictionary_fingerprint:'dict'};
 const target={target_id:'t0',surface:text,context:text,start:0,end:6,experimental_loanword_audit:true,
  options:[{choice_id:null,type:'keep',entry_id:null,replacement:text,definitions:[]}]};
 const nodes=[{},{},{}],bounds=[0,3,4,6];
 const plan=createParagraphPlanFromSources([{text,runs:nodes.map((node,i)=>({node,start:bounds[i],end:bounds[i+1]})),
  entries:nodes.map((node,i)=>({node,id:String(i),text:text.slice(bounds[i],bounds[i+1]),selected:[{start:0,end:bounds[i+1]-bounds[i]}]}))}]);
 let calls=0;
 for(let pass=0;pass<2;pass++){
  const events=[];
  await runSentencePipeline({operationId:'test',sentences:plan.sentences,modes:{hanja:true,loanword:true},progressiveAnnotation:true},e=>events.push(e),{
   status:async()=>identity,analyze:async()=>({...identity,annotations:[],targets:[target],stats:{pending:1}}),enabled:true,cache,
   modelConfig:async()=>({model:'fixture',endpoint:'fixture://model',experimentalHanja:true,experimentalLoanword:true,hanjaReadingCheck:true,
    request:async(_,targets)=>{calls++;return {results:[{t:targets[0].target_id,c:'Toyota自動車'}]};}})});
  const final=events.filter(e=>e.type==='RESULTS'&&e.source==='model').at(-1).results[0];
  const parts=plan.projectResult(final,{source:'model'}).flatMap(r=>r.annotations);
  assert.deepEqual(parts.map(a=>a.replacement),['Toyota','自','動車']);
 }
 assert.equal(calls,1);
 const binding={...target,sentenceId:'p0',literalOrigin:{hanja:true,loanword:true}};
 const annotations=plan.projectMixedRecovery(binding,'Toyota自動車',{text},{hanja:true,loanword:true});
 assert.deepEqual(plan.projectBinding(binding,{annotations}).flatMap(r=>r.annotations.map(a=>a.replacement)),['Toyota','自','動車']);
 assert.equal(plan.projectMixedRecovery(binding,'Toyota自動車',{text},{hanja:false,loanword:true}),null);
});
