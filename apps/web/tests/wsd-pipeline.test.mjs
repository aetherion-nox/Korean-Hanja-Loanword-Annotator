import test from 'node:test';
import assert from 'node:assert/strict';
import {runSentencePipeline} from '../annotation-pipeline.js';
import {wsdConfig} from '../wsd/review.js';

const identity={engine_version:'fixture',dictionary_fingerprint:'d'};
const modes={hanja:true,loanword:true};
function analyze(text){
 const targets=Array.from(text.matchAll(/의사/g),({index:start})=>({
  target_id:'t'+start,start,end:start+2,surface:'의사',context:text,
  options:[{type:'keep',choice_id:null,replacement:'의사',entry_id:null,definitions:[]},
   ...['意思','醫師'].map((replacement,i)=>({choice_id:'c'+i,type:'hanja',entry_id:i+1,replacement,definitions:[]}))]
 }));
 return {...identity,annotations:[],targets,stats:{pending:targets.length,local_determined:0}};
}
const lines=['그는 의사를 밝혔다.','병원 의사다.','의사 세 명'];
function run(texts,score,opts={},post=()=>{},overrides={}){
 const localReview=wsdConfig({wsd:'browser',modes},score);
 return runSentencePipeline({operationId:'test',sentences:texts.map((text,i)=>({id:'p'+i,text})),
  progressiveAnnotation:true,modes,...overrides},post,{enabled:true,status:async()=>identity,analyze,
  modelConfig:()=>{throw Error('Unexpected API');},localReview,...opts});
}
const output=rows=>({device:'mock',scores:rows.map(r=>r.left.includes('그는')?[9,0]:[0,9])});
test('first model commit arrives while the second Kiwi request is blocked', {timeout:3000},async()=>{
 const started=Promise.withResolvers(),painted=Promise.withResolvers(),events=[];
 const stats=await run(lines,async(_,rows)=>{
  await started.promise;
  return output(rows);
 },{analyzeBatch:async()=>assert.fail('must not wait for a page batch'),
  analyze:async text=>{
   if(text===lines[1]){started.resolve();await painted.promise;}
   return analyze(text);
  }},event=>{
   events.push(event);
   if(event.source==='model'&&event.results[0].id==='p0')painted.resolve();
  });
 const first=events.find(e=>e.source==='model');
 assert.equal(first.completedSentences,1);
 assert.equal(first.results[0].annotations[0].replacement,'意思');
 assert.equal(stats.model_resolved,3);
 assert.equal(events.at(-1).type,'DONE');
 assert.equal(events.filter(e=>e.type==='DONE').length,1);
});
test('same paragraph keys, warm hits skip inference, duplicate inputs keep independent owners',async()=>{
 const cache=new Map(),calls=[],events=[],texts=[...lines,lines[0],lines[0]];
 const score=async(_,rows)=>{calls.push(...rows);return output(rows);};
 await run(texts,score,{cache},e=>events.push(e));
 assert.equal(calls.length,3);
 assert.deepEqual(events.filter(e=>e.source==='model').map(e=>e.results[0].id),['p0','p1','p2','p3','p4']);
 const next=await run(texts,score,{cache});
 assert.equal(next.modelCacheHits,5);
 assert.equal(calls.length,3);
 const old=await run(texts,score,{cache,localReview:null,modelConfig:()=>wsdConfig({wsd:'browser',modes},score)});
 assert.equal(old.modelCacheHits,5);
 assert.equal(calls.length,3);
});
test('bounded scoring, repeated IDs, null decisions and long paragraph cumulative results',async()=>{
 const calls=[],events=[];
 const texts=['의사 '.repeat(100),...Array.from({length:70},(_,i)=>'의사 '+i)];
 const stats=await run(texts,async(_,rows)=>{
  calls.push(rows.length);
  await new Promise(r=>setTimeout(r,1));
  return {device:'mock',scores:rows.map(r=>r.right===' 3'?[0,0]:[0,10])};
 },{},e=>events.push(e));
 assert.ok(calls.length>1&&calls.every(x=>x<=32));
 assert.equal(stats.model_keep,1);
 assert.equal(stats.model_resolved,169);
 assert.equal(events.filter(e=>e.source==='model'&&e.results[0].id==='p0').at(-1).results[0].annotations.length,100);
 assert.equal(events.at(-1).reviewIncomplete,false);
});
test('failure, cancellation and a late worker reply cannot publish stale results or cache them',async()=>{
 const cache=new Map(),events=[];
 await assert.rejects(run(lines,async()=>{throw Error('device lost');},{cache},e=>events.push(e)),/device lost/);
 const controller=new AbortController();
 await assert.rejects(run(lines,async(_,rows)=>{controller.abort();return output(rows);},
  {cache,signal:controller.signal},e=>events.push(e)),{name:'AbortError'});
 assert.ok(!events.some(e=>e.source==='model'||e.type==='DONE'));
 assert.ok(![...cache.keys()].some(k=>k.includes('paragraph-review-v1')));
});
