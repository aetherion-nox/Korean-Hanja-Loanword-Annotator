import test from 'node:test';
import assert from 'node:assert/strict';
import {matchTranslations} from '../hymt-match.js';
const context='경제와 커피';
const target=(surface,word,type='hanja')=>({surface,context,start:context.indexOf(surface),end:context.indexOf(surface)+2,target_id:surface,options:[{choice_id:'c0',replacement:word,type}]});
const index={'경제':{p2:['c0'],p3:['c1']},'커피':{p4:['c0']}};
test('Uses only target-specific pools and one translation per context and language',async()=>{
 let calls=0;
 const run=async(text,lang)=>{calls++;return lang==='English'?'Coffee and economy':'經濟與咖啡';};
 const a=target('경제','經濟'),b=target('커피','coffee','loanword');
 const {results}=await matchTranslations([a,b,a],index,run);
 assert.deepEqual(results.map(x=>x.c),['p2','p4','p2']);
 assert.equal(calls,2);
});
test('No guesses on ambiguous matches, protected names, substrings or repeated surfaces',async()=>{
 const a=target('경제','經濟');
 a.options.push({choice_id:'c1',replacement:'經制',type:'hanja'});
 const {results}=await matchTranslations([a,{...a,protected_name_boundary:true},
 {...a,context:'경제 경제'},target('커피','coff','loanword')],index,async()=>'經濟 經制 coffee');
 assert.deepEqual(results.map(x=>x.c),[null,null,null,null]);
});
test('Cancellation stops inference',async()=>{
 await assert.rejects(matchTranslations([target('경제','經濟')],index,async()=>'經濟',AbortSignal.abort()),{name:'AbortError'});
});
test('Simplified evidence returns original traditional pool and preserves collisions',async()=>{
 const a=target('경제','經濟');
 const table={'經':'经','濟':'济'};
 const run=()=>matchTranslations([a],index,async()=>'经济',undefined,table);
 assert.equal((await run()).results[0].c,'p2');
 a.options.push({choice_id:'c1',replacement:'经济',type:'hanja'});
 assert.equal((await run()).results[0].c,null);
});
test('English gloss must be an exact word and unique within the target',async()=>{
 const a=target('경제','經濟');
 a.options[0].definitions=['economy'];
 const run=async value=>(await matchTranslations([a],index,async()=>value)).results[0].c;
 assert.equal(await run('A growing economy.'),'p2');
 assert.equal(await run('bioeconomy'),null);
 a.options.push({...a.options[0],choice_id:'c1',replacement:'經制'});
 assert.equal(await run('A growing economy.'),null);
 a.options[0].definitions=[];
 a.options[1].definitions=['the national economy'];
 assert.equal(await run('economy'),null);
});
