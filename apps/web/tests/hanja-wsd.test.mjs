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
test('respect native, names and single-spelling cases',()=>{
 const native={...opts[0],type:'nonconversion',replacement:'의사'};
 assert.deepEqual(candidates({...target,options:[native,keep]},settings),[]);
 for(const field of ['proper_noun','suspected_person_name','dictionary_name_overlap','protected_name_boundary']){
  assert.deepEqual(candidates({...target,[field]:true},settings),[]);
 }
 assert.deepEqual(candidates({...target,options:[keep,opts[1],opts[2]]},settings).map(o=>o.choice_id),['c1']);
 assert.equal(pick([opts[1]],[2]),'c1');
 assert.equal(pick([opts[1]],[.9]),null);
 assert.equal(pick([opts[1]],null),null);
 assert.equal(pick(opts.slice(0,2),[-5,-10]),null);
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
 assert.deepEqual(wsdRequest(msg),{modes:{hanja:true,loanword:true},reviewAll:true});
 assert.equal(msg.modes.loanword,true);
 assert.deepEqual(wsdRequest({modes:{hanja:false,loanword:true}}),{modes:{hanja:false,loanword:true}});
 assert.throws(()=>wsdRequest({modes:{hanja:false,loanword:false}}),/启用/);
});
test('only enabled origin modes survive local, recovered and model output',()=>{
 const input={type:'RESULTS',source:'local',results:[{annotations:[{type:'hanja'},{type:'loanword'}]}]};
 const run=(config,msg={},event=input)=>wsdOutput(x=>x,config,msg)(event).results[0].annotations;
 assert.deepEqual(run({}),[{type:'hanja'},{type:'loanword'}]);
 assert.deepEqual(run({},{modes:{loanword:true}}),[{type:'loanword'}]);
 assert.deepEqual(run({reviewLocalConversions:true}),[]);
 assert.deepEqual(run({reviewAllCandidates:true}),[]);
 assert.deepEqual(run({},{reviewAll:true}),[]);
 assert.deepEqual(run({reviewLocalConversions:true},{},{...input,source:'model'}),[{type:'hanja'},{type:'loanword'}]);
 assert.equal(input.results[0].annotations.length,2);
});
test('personal candidates with a valid segment may compete, including singletons',()=>{
 const personal={...opts[0],segments:[{type:'hanja',start:0,end:2,surface:'의사',replacement:'醫師'}]};
 assert.equal(candidates({...target,options:[keep,personal]},settings).length,1);
 assert.equal(candidates({...target,options:[keep,personal,opts[1]]},settings).length,2);
});

test('loanwords and mixed candidates retain IDs and obey enabled types',()=>{
 const text='인터넷망을 설치했다.';
 const mixed={surface:'인터넷망',start:0,end:4,context:text,options:[
  {type:'mixed',choice_id:'m',entry_id:4,replacement:'internet網',definitions:[],segments:[
   {type:'loanword',surface:'인터넷',start:0,end:3,replacement:'internet'},
   {type:'hanja',surface:'망',start:3,end:4,replacement:'網'}]}]};
 assert.equal(candidates(mixed,{modes:{hanja:true,loanword:true}}).length,1);
 assert.equal(candidates(mixed,{modes:{hanja:true,loanword:false}}).length,0);
 const fan={surface:'팬',start:0,end:1,context:'팬이 왔다.',options:[
  {type:'loanword',choice_id:'f',entry_id:1,replacement:'fan',definitions:[]},
  {type:'loanword',choice_id:'p',entry_id:2,replacement:'pan',definitions:[]}]};
 const options=candidates(fan,{modes:{loanword:true}});
 assert.deepEqual(options.map(o=>o.choice_id),['f','p']);
 assert.equal(pick(options,[5,0]),'f');
 assert.equal(candidates(fan,{modes:{hanja:true}}).length,0);
 assert.equal(candidates({...fan,proper_noun:true},{nameProtection:false}).length,2);
 assert.equal(candidates({...fan,options:[{...fan.options[0],entry_id:'experimental:loanword'}]}).length,0);
});

test('pipeline applies a valid single loanword or mixed dictionary entry and preserves rejected native text',async()=>{
 const identity={dictionary_fingerprint:'origin-dict',engine_version:'1'};
 const sentences=[
  {id:'loan',text:'팬이 왔다.'},
  {id:'native',text:'아이가 새 신을 신고 뛰었다.'},
  {id:'mixed',text:'인터넷망을 설치했다.'}];
 const targets=[
  {surface:'팬',option:{type:'loanword',replacement:'fan'}},
  {surface:'신',option:{type:'hanja',replacement:'神'}},
  {surface:'인터넷망',option:{type:'mixed',replacement:'internet網',segments:[
    {type:'loanword',surface:'인터넷',start:0,end:3,replacement:'internet'},
    {type:'hanja',surface:'망',start:3,end:4,replacement:'網'}]}}];
 const events=[];
 const config=wsdConfig({...settings,wsd:'browser',modes:{hanja:true,loanword:true}},async(_,rows)=>({
  device:'mock',scores:rows.map(row=>[row.surface==='신'?-2:5])}));
 await runSentencePipeline({operationId:'origin',sentences,modes:{hanja:true,loanword:true}},e=>events.push(e),{
  cache:new Map(),enabled:true,modelConfig:async()=>config,status:async()=>identity,
  analyze:async text=>{
   const index=sentences.findIndex(s=>s.text===text);
   const {surface,option}=targets[index],start=text.indexOf(surface);
   return {...identity,stats:{local_determined:0,pending:1},annotations:[],targets:[
    {target_id:'t'+index,context:text,surface,start,end:start+surface.length,options:[
     {type:'keep',choice_id:null,replacement:surface,entry_id:null,definitions:[]},
     {...option,choice_id:'a'+index,entry_id:index+1,definitions:[]}]}]};
  }});
 const final=events.filter(e=>e.type==='RESULTS'&&e.source==='model').flatMap(e=>e.results);
 assert.ok(final.some(r=>r.annotations.some(a=>a.replacement==='fan')));
 assert.ok(final.some(r=>r.annotations.some(a=>a.replacement==='internet')&&r.annotations.some(a=>a.replacement==='網')));
 assert.ok(!final.some(r=>r.annotations.some(a=>a.replacement==='神')));
 assert.equal(events.at(-1).reviewIncomplete,false);
});
