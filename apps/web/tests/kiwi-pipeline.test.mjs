import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createTokenizer} from '../web-runtime.js';

const texts=Array.from({length:9},(_,i)=>i+' 학교'.repeat(24));
const tokens=str=>[{str,tag:'NNG',position:0,length:str.length}];
test('Web overlaps only independent in-batch text, preserves order, and drains failed token work',async t=>{
 const messages=[];
 let closed=0;
 const original=globalThis.Worker;
 t.after(()=>{if(original===undefined)delete globalThis.Worker;else globalThis.Worker=original;});
 globalThis.Worker=class{
  postMessage({id,request}){
   if(request.action==='kiwi-init')return queueMicrotask(()=>this.onmessage({data:{id,ok:true}}));
   const rows=request.texts;
   messages.push(rows);
   queueMicrotask(()=>this.onmessage({data:{id,ok:messages.length!==2,result:rows.map(tokens)}}));
  }
  terminate(){closed++;}
 };
 const tokenizer=await createTokenizer();
 assert.equal(await tokenizer.pipeline(['a','b','c']),null);
 assert.equal(await tokenizer.pipeline([texts[0],texts[0],texts[1],texts[2]]),null);
 let local=0;
 const vars=new Map();
 const python={loadPackage:async()=>{},FS:{mkdirTree(){},writeFile(){},analyzePath(){return {exists:true};}},
  globals:vars,runPythonAsync:async code=>{
   if(!code.includes('browser_bridge.request'))return;
   const input=JSON.parse(vars.get('browser_payload'));
   const split=Number(code.match(/browser_payload, (\d+), join_tokens/)?.[1]);
   const result=[];
   for(const [i,text] of input.texts.entries()){
    if(i===split)await vars.get('join_tokens')();
    result.push(JSON.parse(context.kiwiTokens(text)));
   }
   return JSON.stringify(result);
  }};
 const source=(await readFile(new URL('../browser-worker.js',import.meta.url),'utf8'))
  .replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',"'file:///worker/'")
  .replace("import('./web-runtime.js')","Promise.resolve(runtime)");
 const context={self:{name:'kra-web-engine'},runtime:{createTokenizer:async()=>tokenizer,loadWebPython:async()=>python},
  URL,Worker:globalThis.Worker,loadPyodide:async()=>python,fetch:async()=>({json:async()=>({kiwi_version:'test',model_files:[]})}),
  KiwiBuilder:{create:async()=>({version:()=> 'test',build:async()=>({tokenize(text){local++;return tokens(text);}})})},Match:{all:0}};
 vm.runInNewContext(source,context);
 const run=async rows=>JSON.parse(JSON.stringify(await context.dispatch({action:'analyze-batch',texts:rows})));
 assert.deepEqual(await run(texts),texts.map(tokens));
 assert.equal(messages.length,2);
 assert.deepEqual(messages.flat(),texts);
 assert.equal(local,messages[1].length);
 assert.equal(closed,1);
 assert.equal(vars.size,0);
 assert.deepEqual(await run(texts.slice().reverse()),texts.slice().reverse().map(tokens));
 assert.equal(messages.length,2);
});
