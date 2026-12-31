import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('browser session and persistent bypass survive worker recreation but only persistent survives exit',async()=>{
 const src=read('service-worker.js');
 const snippet=src.slice(src.indexOf('async function cacheBypassEnabled('),src.indexOf('async function startWholePageForTab('));
 const local={},session={};
 const storage=state=>({get:async key=>({[key]:state[key]})});
 const create=()=>{const ctx={chrome:{storage:{session:storage(session),local:storage(local)}}};vm.createContext(ctx);vm.runInContext(snippet,ctx);return ctx.cacheBypassEnabled};
 assert.equal(await create()(),false);
 session.sessionForceRegenerate=true;
 assert.equal(await create()(),true);
 assert.equal(await create()(),true);
 delete session.sessionForceRegenerate;
 assert.equal(await create()(),false);
 local.persistentForceRegenerate=true;
 assert.equal(await create()(),true);
 delete local.persistentForceRegenerate;
 assert.equal(await create()(),false);
 assert.equal(await create()(true),true);
});
test('popup persistent control is conditional, disables temporary control and saves independently',()=>{
 const src=read('popup.js'),html=read('popup.html');
 assert.match(html,/id="persistentForceRow"[^>]*hidden/);
 assert.match(src,/forceRegenerate\.disabled=persistentForceRegenerate\.checked/);
 assert.match(src,/persistentForceRow\.hidden=!effectiveForceRegenerate\(\)/);
 assert.match(src,/storage\.session\.set\(\{sessionForceRegenerate:/);
 assert.match(src,/storage\.local\.set\(\{persistentForceRegenerate:/);
});
test('protected-person target generation and repair guards remain in place',()=>{
 const engine=read('python/backend/analysis.py');
 assert.match(engine,/blocked_for_local=protected_names\+conflicting_ranges\+suspect_ranges/);
 assert.match(engine,/audit_guard=_SpanIndex\(blocked_for_local\+dictionary_names\)/);
 assert.match(engine,/if audit_guard\.overlaps\(a,b\):continue/);
 assert.match(read('repair-validation-core.js'),/choice_id!==null&&protectedRange/);
});

test('repeated-name protection keeps partial names blocked without adding review targets',async()=>{
 const {protectRepeatedArticleNames}=await import('../article-name-consistency.js');
 const {literalOriginOption}=await import('../experimental-options.js');
 const {modelTargets}=await import('../choice-review.js');
 const text='민수 교수는 민수가 말했다.';
 const keep=surface=>({type:'keep',choice_id:null,replacement:surface,entry_id:null,definitions:[]});
 const first={target_id:'whole',start:0,end:2,surface:'민수',context:text,options:[keep('민수')]};
 const index=text.lastIndexOf('민수');
 const partial={target_id:'fragment',start:index,end:index+1,surface:'민',context:text,options:[keep('민'),{type:'hanja',choice_id:'c0',replacement:'民',entry_id:1,definitions:['common word']}]};
 const result=protectRepeatedArticleNames(text,{targets:[first,partial],repair_context:{kiwi_tokens:[]},stats:{}}).analysis;
 assert.equal(result.targets.length,2);
 const [whole,fragment]=modelTargets(result.targets,{experimentalHanja:true});
 assert.equal(fragment.protected_name_boundary,true);
 assert.equal(fragment.options.length,1);
 assert.equal(literalOriginOption(fragment,'民',{experimentalHanja:true}),null);
 assert.equal(literalOriginOption({...whole,suspected_person_name:true},'民洙',{experimentalHanja:true}).replacement,'民洙');
});

test('article-name index preserves exact, partial and adjacent spans after astral characters',async()=>{
 const {protectRepeatedArticleNames}=await import('../article-name-consistency.js');
 const text='😀 김민수 교수와 김민수 박사가 만났다. '.repeat(120);
 const targets=[];
 const options=[{type:'keep'},{type:'hanja',replacement:'金民秀'}];
 for(const m of text.matchAll(/김민수/gu)){
  const start=m.index;
  const add=(a,b)=>targets.push({start:a,end:b,surface:text.slice(a,b),options});
  add(start-1,start);
  add(start,start+3);
  add(start+1,start+3);
  add(start+3,start+4);
 }
 const result=protectRepeatedArticleNames(text,{targets,repair_context:{kiwi_tokens:[]}});
 assert.equal(result.protectedCount,480);
 result.analysis.targets.forEach((t,i)=>{
  if(i%4===0||i%4===3)assert.equal(t,targets[i]);
  else {
   assert.deepEqual(t.options,[options[0]]);
   assert.equal(!!t.protected_name_boundary,i%4===2);
  }
 });
});
