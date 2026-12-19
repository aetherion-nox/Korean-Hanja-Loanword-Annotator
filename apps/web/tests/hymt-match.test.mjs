import test from 'node:test';
import assert from 'node:assert/strict';
import {selectCandidates} from '../hymt-match.js';
const target={target_id:'t',surface:'은행',context:'은행 앞 은행',start:5,options:['銀行','銀杏'].map((replacement,i)=>({replacement,choice_id:'c'+i}))};
const index={t:{p7:['c0'],p3:['c1']}};
test('Repeated words use exact occurrence and target-local pool',async()=>{
 const answer=await selectCandidates([target],index,(prompt,n)=>{
  assert.match(prompt,/은행 앞 【은행】/);assert.equal(n,2);return 2;
 });
 assert.deepEqual(answer.results,[{t:'t',c:'p3'}]);
});
test('Zero is keep and invalid IDs never escape',async()=>{
 assert.equal((await selectCandidates([target],index,()=>0)).results[0].c,null);
 for(const invalid of [3,'1',-1,null])await assert.rejects(selectCandidates([target],index,()=>invalid));
});
test('All candidates get a chance past nine and no cross-target leakage',async()=>{
 const options=Array.from({length:12},(_,i)=>({replacement:'詞'+i,choice_id:'c'+i}));
 const ids=Object.fromEntries(options.map((o,i)=>['p'+i,[o.choice_id]]));
 const calls=[];
 const result=await selectCandidates([{...target,options}],{t:ids},(_,n)=>{calls.push(n);return n;});
 assert.deepEqual(calls,[9,3,2]);assert.equal(result.results[0].c,'p11');
});
test('No inference on protected or empty targets, abort respected',async()=>{
 for(const t of [{...target,protected_name_boundary:true},{...target,options:[]}])
  assert.equal((await selectCandidates([t],index,()=>assert.fail())).results[0].c,null);
 await assert.rejects(selectCandidates([target],index,()=>1,AbortSignal.abort()),{name:'AbortError'});
});
