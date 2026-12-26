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
test('compound coverage applies to experimental prompts, including manual and retry',()=>{
 const t=target('도요타자동차');
 const rule='Never use one part for the whole';
 for(const mode of [config,{experimentalLoanword:true},{experimentalHanja:true}]){
  for(const extra of [{},{dictionaryFree:true},{dictionaryCorrectionOnly:true},{smartSegmentation:true}]){
   const settings={...mode,...extra};
   for(const prompt of [buildReviewInstructions(settings),buildManualPrompt(t.context,[t],'test',settings)]){
    assert.equal(prompt.split(rule).length,2);
    assert.doesNotMatch(prompt,/니혼게이자이|요미우리|Nihon Keizai|Yomiuri/);
    assert.equal(prompt.includes('phonetically transcribed foreign names'),!!mode.experimentalLoanword);
    assert.match(prompt,/anywhere \(not only suffixes\)/);
    for(const [sample,enabled] of [
     ['터부도→taboo도',mode.experimentalLoanword],
     ['금기도→禁忌도',mode.experimentalHanja],
     ['재확인도→재確認도',mode.experimentalHanja],
     ['게임산업→game産業',mode.experimentalLoanword&&mode.experimentalHanja],
     ['오사카성→Osaka城',mode.experimentalLoanword&&mode.experimentalHanja],
     ['뉴욕시→New York市',mode.experimentalLoanword&&mode.experimentalHanja],
     ['문화센터→文化center',mode.experimentalLoanword&&mode.experimentalHanja]
    ]){
     assert.equal(prompt.includes(sample),!!enabled,sample);
     if(enabled){
      const [surface,c]=sample.split('→');
      assert.ok(literalOriginOption(target(surface),c,mode),sample);
     }
    }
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
