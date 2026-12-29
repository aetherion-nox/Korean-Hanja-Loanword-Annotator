import test from 'node:test';
import assert from 'node:assert/strict';
import {literalOriginOption,explainLiteralOriginRejection} from '../experimental-options.js';
import {validateExperimentalChoices} from '../choice-review.js';
import {projectAnnotation} from '../local-engine.js';

const config={experimentalLoanword:true,experimentalHanja:true,hanjaReadingCheck:true};
const target=surface=>({target_id:'t0',context:'앞 '+surface+' 뒤',start:2,end:2+surface.length,
 surface,proper_noun:true,experimental_loanword_audit:true,options:[]});

for(const [surface,c,parts] of [
 ['도요타자동차','Toyota自動車',[['도요타','Toyota'],['자동차','自動車']]],
 ['도쿄대학','Tokyo大學',[['도쿄','Tokyo'],['대학','大學']]],
 ['니혼게이자이신문','Nihon Keizai新聞',[['니혼게이자이','Nihon Keizai'],['신문','新聞']]],
 ['요미우리신문','Yomiuri新聞',[['요미우리','Yomiuri'],['신문','新聞']]],
 ['스포츠동아','sports東亞',[['스포츠','sports'],['동아','東亞']]],
 ['게임동아','game東亞',[['게임','game'],['동아','東亞']]],
 ['우리문화센터도','우리文化center도',[['문화','文化'],['센터','center']]],
 ['게임산업과기술센터','game産業과技術center',[['게임','game'],['산업','産業'],['기술','技術'],['센터','center']]],
 ['국제게임산업','國際game産業',[['국제','國際'],['게임','game'],['산업','産業']]],
 ['카페문화가','cafe\u0301文化가',[['카페','cafe\u0301'],['문화','文化']]]
])test('direct mixed projection '+surface,()=>{
 const t=target(surface);
 const result=validateExperimentalChoices([t],{results:[{t:'t0',c}]},config);
 assert.equal(result.unresolved.length,0);
 const {option}=result.accepted[0];
 assert.equal(option.type,'mixed');
 const spans=projectAnnotation(t.context,{...t,...option});
 assert.deepEqual(spans.map(s=>[s.surface,s.replacement]),parts);
 for(const s of spans){
  assert.equal(s.origin_source,'model-unverified');
  assert.equal(t.context.slice(s.start,s.end),s.surface);
 }
});
test('mixed literals keep all permission and reading checks',()=>{
 const t=target('게임문화');
 for(const flag of ['experimentalHanja','experimentalLoanword'])
  assert.equal(literalOriginOption(t,'game文化',{...config,[flag]:false}),null);
 assert.equal(literalOriginOption({...t,protected_name_boundary:true},'game文化',config),null);
 assert.equal(literalOriginOption(t,'game新聞',config),null);
 assert.equal(explainLiteralOriginRejection(t,'game新聞',config),'hanja_reading_conflict');
 assert.ok(literalOriginOption(t,'game文化',{...config,hanjaReadingCheck:false}));
});
test('reject ambiguous, empty, invalid and misanchored spans',()=>{
 for(const [s,c] of [['게임문화센터','game文化center'],['문화','game文化'],
  ['게임문화','game_文化'],['게임문화가','game文化도'],['게임문화','game文!化'],
  ['가'.repeat(100),'X가'.repeat(15)+'Y나']])
  assert.equal(literalOriginOption(target(s),c,config),null);
});

import {buildManualPrompt,buildReviewInstructions} from '../review-payload.js';
test('original experimental guidance is shared by API, manual and retry prompts',()=>{
 const t=target('도요타자동차');
 const rule='MIXED ORIGINS: c may combine an enabled Hanja/Latin original';
 for(const mode of [config,{experimentalLoanword:true},{experimentalHanja:true}]){
  for(const extra of [{},{dictionaryFree:true},{dictionaryCorrectionOnly:true},{smartSegmentation:true}]){
   const settings={...mode,...extra};
   for(const prompt of [buildReviewInstructions(settings),buildManualPrompt(t.context,[t],'test',settings)]){
    assert.equal(prompt.split(rule).length,2);
    assert.match(prompt,/터부도→taboo도, 금기도→禁忌도, 재확인도→재確認도/);
    assert.equal(prompt.includes("도쿄대학→Tokyo大學"),!!(mode.experimentalHanja&&mode.experimentalLoanword));
    assert.doesNotMatch(prompt,/Never use one part|Osaka城|New York市|Nihon Keizai|Yomiuri/);
   }
  }
 }
 assert.equal(buildReviewInstructions({}).includes(rule),false);
});
test('keep exact Hangul for unconverted parts and preserve the null fallback',()=>{
 const t=target('도요타자동차');
 for(const [c,settings,expected] of [
  ['Toyota자동차',{experimentalLoanword:true},[['도요타','Toyota']]],
  ['도요타自動車',{experimentalHanja:true},[['자동차','自動車']]],
  ['Toyota',config,[['도요타자동차','Toyota']]]
 ]){
  const option=literalOriginOption(t,c,settings);
  assert.ok(option);
  assert.deepEqual(projectAnnotation(t.context,{...t,...option}).map(a=>[a.surface,a.replacement]),expected);
 }
 const keep={choice_id:null,type:'keep',replacement:t.surface,entry_id:null,definitions:[]};
 const result=validateExperimentalChoices([{...t,options:[keep]}],{results:[{t:t.target_id,c:null}]},config);
 assert.equal(result.accepted[0].option.type,'keep');
});

import {projectMixedRecovery} from '../mixed-origin-alignment.js';
test('foreign phonetic components keep Latin word spacing in recovery without changing source boundaries',()=>{
 const t=target('니혼게이자이신문');
 const binding={...t,literalOrigin:{hanja:true,loanword:true}};
 const recover=c=>projectMixedRecovery(binding,c,{text:t.context},{hanja:true,loanword:true});
 assert.deepEqual(recover('Nihon Keizai新聞').map(a=>[a.start,a.end,a.replacement]),[[2,8,'Nihon Keizai'],[8,10,'新聞']]);
 for(const c of ['日本經濟新聞','Nihon  Keizai新聞','Nihon Keizai 新聞','Nihon\tKeizai新聞',' Nihon Keizai新聞']){
  assert.equal(literalOriginOption(t,c,config),null);
  assert.equal(recover(c),null);
 }
 assert.ok(literalOriginOption(t,'Nihon Keizai신문',{experimentalLoanword:true}));
 assert.ok(literalOriginOption(t,'니혼게이자이新聞',{experimentalHanja:true}));
 assert.equal(literalOriginOption(t,'Nihon Keizai新聞',{experimentalLoanword:true}),null);
 assert.equal(literalOriginOption(t,'Nihon Keizai新聞',{experimentalHanja:true}),null);
 assert.equal(literalOriginOption(target('요미우리신문'),'讀賣新聞',config),null);
 assert.equal(literalOriginOption(target('니혼 게이자이신문'),'Nihon Keizai新聞',config),null);
 assert.ok(literalOriginOption(target('일본경제신문'),'日本經濟新聞',config));
});

import {reviewTargets} from '../choice-review.js';
import {createManualReviewSession} from '../manual-review.js';
import {experimentalChoicePreviewParser} from '../model-stream.js';

const word=(surface,id,extra={})=>({...target(surface),target_id:id,proper_noun:false,
 options:[{choice_id:null,type:'keep',replacement:surface,entry_id:null,definitions:[]}],...extra});
const cases=[
 [word('라이칭더','a',{proper_noun:true}),'賴清德'],
 [word('자동차','b'),'自動'],
 [word('원잠','c'),'原子潛水艇'],
 [word('가','d'),'韓'],
 [word('선생님','e',{morphology:[{start:4,end:5,form:'님',tag:'XSN'}]}),'先生'],
 [word('라이칭더','f'),'Lai Ching-te'],
 [word('도요타자동차','g'),'Toyota自動車'],
 [word('한국','h'),'韓國']
];
const expected=['keep','keep','keep','keep','hanja','loanword','mixed','hanja'];
const reply=wire=>({results:wire.map((t,i)=>({t:t.target_id,c:cases[i][1]}))});

test('live review resolves unalignable pure Hanja once, independent of name flags',async()=>{
 for(const epubBookSession of [false,true]){
  const history=new Map(),events=[];
  let calls=0;
  const result=await reviewTargets({...config,enableModelReview:true,epubBookSession,
   retryHistoryFeedback:true,rejectedChoiceHistory:history,discardInvalidReviewResults:false,
   onDiagnostic:e=>events.push(e),
   request:async(_,wire)=>{calls++;return reply(wire);}
  },cases.map(([t])=>t));
  assert.equal(calls,1);
  assert.equal(history.size,0);
  assert.deepEqual(result.unresolved,[]);
  assert.deepEqual(result.accepted.map(a=>a.option.type),expected);
  assert.ok(result.accepted.slice(0,4).every(a=>a.discardedInvalid&&a.option.choice_id===null));
  assert.equal(result.accepted[4].option.replacement,'先生님');
  assert.ok(events.some(e=>e.stage==='experimental'&&e.message.includes('按 null 保留原文 4 项')));
 }
});

test('manual and streaming paths keep the same unalignable words without a resubmission',async()=>{
 const words=cases.map(([t])=>t),events=[],previews=[];
 const session=createManualReviewSession({operationId:'one',post:e=>events.push(e)});
 const done=session.request(config,words);
 const requestId=events[0].requestId;
 const answer=reply(words.map((_,i)=>({target_id:'t'+i})));
 assert.equal(session.submit({operationId:'one',requestId,text:JSON.stringify(answer)}),true);
 assert.deepEqual((await done).results.slice(0,4),words.slice(0,4).map(t=>({t:t.target_id,c:null})));
 const preview=experimentalChoicePreviewParser(words,config,rows=>previews.push(rows));
 preview(JSON.stringify(reply(words)));
 assert.deepEqual(previews.at(-1).map(a=>a.option.type),expected);
});

test('first-pass keep does not bypass permissions, source checks, or mixed-origin validation',async()=>{
 for(const [t,c,settings] of [
  [word('게임문화','t'),'game新聞',config],
  [word('한국','t',{protected_name_boundary:true}),'韓',config],
  [word('한국','t',{context:'틀린 문맥'}),'韓',config],
  [word('한국','t'),'韓',{experimentalLoanword:true}],
  [word('한국','t'),'p999',config]
 ]){
  const result=await reviewTargets({...settings,enableModelReview:true,firstPassOnly:true,
   request:async()=>({results:[{t:'t',c}]})},[t]);
  assert.equal(result.unresolved.length,1,c);
 }
 const result=await reviewTargets({enableModelReview:true,experimentalHanja:true,hanjaReadingCheck:false,
  firstPassOnly:true,request:async()=>({results:[{t:'a',c:'韓'},{t:'b',c:'𠀀'}]})},
  [word('가','a'),word('한국','b')]);
 assert.deepEqual(result.accepted.map(a=>a.option.type),['hanja','keep']);
});

test('foreign phonetic spellings follow the enabled modes on all prompt paths',()=>{
 for(const settings of [config,{experimentalHanja:true},{experimentalLoanword:true},{}]){
  for(const extra of [{},{dictionaryFree:true},{dictionaryCorrectionOnly:true},{smartSegmentation:true}]){
   const mode={...settings,...extra};
   for(const prompt of [buildReviewInstructions(mode),buildManualPrompt('한국',[word('한국','t')],'batch',mode)]){
    assert.equal(prompt.includes('even if the original uses Han characters'),!!(mode.experimentalHanja||mode.experimentalLoanword));
    assert.equal(prompt.includes('아베신조→Abe Shinzo, 시진핑→Xi Jinping, 라이칭더→Lai Ching-te'),!!mode.experimentalLoanword);
    if(mode.experimentalLoanword)assert.match(prompt,/use the established Latin spelling/);
    else assert.doesNotMatch(prompt,/use the established Latin spelling/);
   }
  }
 }
});

test('only unrelated errors are retried, and a manual keep stays out of the cache',async()=>{
 const words=[word('자동차','short'),word('한국','other')],calls=[];
 const answer={results:[{t:'short',c:'自動'},{t:'other',c:'p999'}]};
 const result=await reviewTargets({...config,enableModelReview:true,request:async(_,wire)=>{
  calls.push(wire.map(t=>t.target_id));
  return calls.length===1?answer:{results:[{t:'other',c:'韓國'}]};
 }},words);
 assert.deepEqual(calls,[['short','other'],['other']]);
 assert.deepEqual(result.accepted.map(a=>a.option.type),['keep','hanja']);
 const events=[],session=createManualReviewSession({operationId:'retry',post:e=>events.push(e)});
 const pending=reviewTargets({...config,enableModelReview:true,manualReview:true,
  request:session.request},words);
 const submit=results=>session.submit({operationId:'retry',requestId:events[0].requestId,
  text:JSON.stringify({results})});
 assert.equal(submit([{t:'t0',c:'自動'},{t:'t1',c:'p999'}]),false);
 assert.deepEqual(events.at(-1).invalidTargetIds,['t1']);
 assert.equal(submit([{t:'t1',c:'韓國'}]),true);
 const manual=await pending;
 assert.deepEqual(manual.accepted.map(a=>a.option.type),['keep','hanja']);
 assert.equal(manual.accepted[0].discardedInvalid,true);
});
