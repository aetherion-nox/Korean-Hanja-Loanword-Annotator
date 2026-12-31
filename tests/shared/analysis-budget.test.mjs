import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBudgetPayload,buildReviewPayload,buildManualPrompt} from '../review-payload.js';
import {prepareManualRequest} from '../manual-review.js';
import {contextReviewBatches,describeBatchBudget,describeOutputBudget} from '../batch-budget.js';

const target=i=>({
 target_id:'t'+i,surface:'눈',context:'😀 눈이 와요.',start:3,end:4,
 reference_context:'It snows.',repair_sentence_key:'line'+(i%3),
 repair_context:{kiwi_tokens:[{form:'눈',tag:'NNG',start:3,end:4}],protected_ranges:[]},
 morphology:[{form:'눈',tag:'NNG',start:3,end:4}],
 options:[{choice_id:null,type:'keep',replacement:'눈',definitions:[]},
  {choice_id:'c0',type:'hanja',entry_id:i,replacement:'雪',part_of_speech:'명사',definitions:['snow '+i]},
  {choice_id:'c1',type:'hanja',entry_id:i+1,replacement:'雪',part_of_speech:'동사',definitions:['filtered']}]
});
test('budget-only pooling preserves the actual wire payload, request text and recovery index',()=>{
 const rows=Array.from({length:10},(_,i)=>target(i));
 for(const smartSegmentation of [false,true])for(const reviewPosFilter of [false,true]){
  const config={smartSegmentation,reviewPosFilter,experimentalHanja:true,experimentalLoanword:true,context:'unrelated'};
  const full=buildReviewPayload('',rows,config);
  assert.deepEqual(buildBudgetPayload(rows,config),full.payload);
  const prepared=prepareManualRequest(config,rows);
  assert.deepEqual(prepared.choiceIndex,full.choiceIndex);
  assert.equal(prepared.text,buildManualPrompt('',rows,prepared.requestId,config));
  const exact=describeBatchBudget('',rows,{...config,manual:true,wireIds:true,batchId:prepared.requestId});
  assert.deepEqual(prepared.budget,{...exact,limitReason:undefined});
  const api=describeBatchBudget('',rows,{...config,wireIds:true});
  const cap=describeOutputBudget(rows,config);
  for(const k of Object.keys(cap))assert.equal(cap[k],api[k]);
 }
});
test('batch planner keeps IDs and exact limits for one and multiple requests',()=>{
 const rows=Array.from({length:200},(_,i)=>target(i));
 for(const manual of [true,false])for(const tier of ['32k','1m']){
  const config={manual,tier,smartSegmentation:true,experimentalHanja:true,apiOutputTokenLimit:4096};
  const batches=contextReviewBatches([{result:{unresolved:rows}}],'entire page',config);
  assert.deepEqual(batches.flatMap(b=>b.rows.map(r=>r.target.target_id)),rows.map(t=>t.target_id));
  for(const b of batches){
   const exact=describeBatchBudget(b.context,b.rows.map(r=>r.target),config);
   assert.deepEqual(b.budget,{...exact,limitReason:b.budget.limitReason});
   assert.ok(exact.remainingTokens>=0&&exact.outputTokens<=exact.outputLimit);
  }
 }
});
