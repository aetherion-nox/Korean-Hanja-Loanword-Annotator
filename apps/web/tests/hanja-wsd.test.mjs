import test from 'node:test';
import assert from 'node:assert/strict';
import {webSettings,wsdConfig,candidates,inputFor,pick} from '../wsd/review.js';
import {runSentencePipeline} from '../annotation-pipeline.js';
const text='😀 그는 의사를 분명히 밝혔다.';
const start=text.indexOf('의사');
const opts=['醫師','意思','意思','義士'].map((replacement,i)=>({type:'hanja',choice_id:'c'+i,entry_id:i+1,replacement,definitions:[]}));
const keep={type:'keep',choice_id:null,replacement:'의사',entry_id:null,definitions:[]};
const target={target_id:'t0',start,end:start+2,context:text,surface:'의사',options:[keep,...opts]};
const settings=webSettings({manualModelReview:true,maskDictionarySenses:true,smartSegmentation:true},'browser');
test('WSD is opt-in and leaves stored engine switches untouched',()=>{
 const old={manualModelReview:true,maskDictionarySenses:true};
 assert.equal(webSettings(old,'off'),old);
 assert.equal(webSettings(old,'cuda').manualModelReview,false);
 assert.equal(old.manualModelReview,true);
 assert.equal(settings.smartSegmentation,false);
 assert.equal(settings.maskDictionarySenses,false);
});
test('deduplicated candidate IDs and UTF-16 source positions survive scoring',()=>{
 const options=candidates(target,settings);
 assert.deepEqual(options.map(o=>o.choice_id),['c0','c1','c3']);
 assert.equal(inputFor(target,options).left,'😀 그는 ');
 assert.equal(pick(options,[0,9,1]),'c1');
 assert.equal(pick(options,[0,1,1]),null);
 assert.throws(()=>pick(options,[1,NaN,3]));
 assert.throws(()=>pick(options,[1]));
});
test('skip native, loanword, mixed, name and single-spelling cases',()=>{
 for(const type of ['nonconversion','loanword','mixed']){
  assert.deepEqual(candidates({...target,options:[...target.options,{...opts[0],type}]},settings),[]);
 }
 for(const field of ['proper_noun','suspected_person_name','dictionary_name_overlap','protected_name_boundary']){
  assert.deepEqual(candidates({...target,[field]:true},settings),[]);
 }
 assert.deepEqual(candidates({...target,options:[keep,opts[1],opts[2]]},settings),[]);
});
test('pipeline scores once, validates dictionary index, reuses only matching backend cache',async()=>{
 const identity={dictionary_fingerprint:'wsd-dict',engine_version:'1'};
 const cache=new Map(),calls=[];
 const run=async backend=>{
  const events=[];
  const config=wsdConfig({...settings,wsd:backend},async(mode,rows)=>{
   assert.equal(rows.length,1);calls.push(mode);
   return {scores:[[1,10,2]],device:mode};
  });
  await runSentencePipeline({operationId:'test',sentences:[{id:'s0',text}],modes:{hanja:true,loanword:true}},event=>events.push(event),
   {cache,enabled:true,modelConfig:async()=>config,status:async()=>identity,analyze:async()=>({...identity,
    stats:{local_determined:0,pending:1},targets:[target],annotations:[]})});
  const result=events.filter(e=>e.source==='model'&&e.type==='RESULTS').at(-1);
  assert.equal(result.results[0].annotations[0].replacement,'意思');
  assert.equal(result.results[0].annotations[0].start,start);
  assert.equal(events.at(-1).reviewIncomplete,false);
 };
 await run('browser');await run('browser');await run('cuda');
 assert.deepEqual(calls,['browser','cuda']);
});

import {wsdRequest,wsdOutput} from '../wsd/review.js';
test('built-in mode respects local review scope and never falls through to a desktop server',()=>{
 for(const backend of ['browser','cpu','cuda']){
  for(const key of ['reviewLocalConversions','reviewAllCandidates']){
   const source={manualModelReview:true,[key]:true,reviewPosFilter:false,nameProtection:false};
   const config=webSettings(source,backend);
   assert.equal(config.wsd,'browser');
   assert.equal(config[key],true);
   assert.equal(config.reviewPosFilter,false);
   assert.equal(config.nameProtection,false);
   assert.equal(webSettings(source,'off'),source);
  }
 }
 const msg={modes:{hanja:true,loanword:true},reviewAll:true};
 assert.deepEqual(wsdRequest(msg),{modes:{hanja:true,loanword:false},reviewAll:true});
 assert.equal(msg.modes.loanword,true);
 assert.throws(()=>wsdRequest({modes:{hanja:false,loanword:true}}),/汉字词/);
});
test('only permitted Hanja results survive local, recovered and model output',()=>{
 const input={type:'RESULTS',source:'local',results:[{annotations:[{type:'hanja'},{type:'loanword'}]}]};
 const run=(config,msg={},event=input)=>wsdOutput(x=>x,config,msg)(event).results[0].annotations;
 assert.deepEqual(run({}),[{type:'hanja'}]);
 assert.deepEqual(run({reviewLocalConversions:true}),[]);
 assert.deepEqual(run({reviewAllCandidates:true}),[]);
 assert.deepEqual(run({},{reviewAll:true}),[]);
 assert.deepEqual(run({reviewLocalConversions:true},{},{...input,source:'model'}),[{type:'hanja'}]);
 assert.equal(input.results[0].annotations.length,2);
});
test('personal candidates with one full pure Hanja segment may compete, singletons cannot',()=>{
 const personal={...opts[0],segments:[{type:'hanja',start:0,end:2,replacement:'醫師'}]};
 assert.equal(candidates({...target,options:[keep,personal]},settings).length,0);
 assert.equal(candidates({...target,options:[keep,personal,opts[1]]},settings).length,2);
});
