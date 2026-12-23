import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function host(){
 const workers=[],timers=new Map(),replies=[];
 let receive;
 class Worker{
  constructor(url){this.gpu=url.searchParams.has('gpu');workers.push(this);}
  terminate(){this.dead=true;}
  postMessage(data){this.data=data;}
  result(ok){this.onmessage({data:{id:this.data.id,ok}});}
 }
 const runtime={id:'local',onMessage:{addListener(fn){receive=fn;}}};
 const src=readFileSync(new URL('../wsd/host.js',import.meta.url),'utf8');
 vm.runInNewContext(src.replaceAll('import.meta.url',JSON.stringify(import.meta.url)),{
  Worker,URL,chrome:{runtime},setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout:ms=>timers.delete(ms)
 });
 const score=(id,backend='browser')=>receive({type:'KRA_WSD_SCORE',id,rows:[id],backend},
  {id:'local'},result=>replies.push([id,result.ok]));
 const cancel=id=>receive({type:'KRA_WSD_CANCEL',id},{id:'local'},()=>{});
 return {score,cancel,workers,timers,replies};
}
test('GPU failure retries current item exactly once and preserves queue order',()=>{
 const {score,workers,replies,timers}=host();
 score('a');score('b');
 assert.equal(workers[0].gpu,true);
 workers[0].result(false);
 assert.equal(workers[0].dead,true);
 assert.equal(workers[1].gpu,false);
 assert.deepEqual(workers[1].data.rows,['a']);
 workers[0].result(true);
 assert.equal(replies.length,0);
 workers[1].result(true);
 assert.equal(workers[1].data.id,'b');
 workers[1].result(false);
 assert.deepEqual(replies,[['a',true],['b',false]]);
 timers.get(120000)();
 score('c');
 assert.equal(workers[2].gpu,true);
});
test('manual CPU, GPU worker reuse, cancellation and timeout are independent',()=>{
 const {score,cancel,workers,timers,replies}=host();
 score('a','cpu');
 assert.equal(workers[0].gpu,false);
 workers[0].result(true);
 score('b');score('c');score('d');
 assert.ok(workers[0].dead&&workers[1].gpu);
 workers[1].result(true);
 assert.equal(workers[1].data.id,'c');
 cancel('c');
 assert.ok(workers[1].dead&&workers[2].gpu);
 timers.get(45000)();
 assert.equal(workers[3].gpu,false);
 workers[3].result(true);
 assert.deepEqual(replies,[['a',true],['b',true],['c',false],['d',true]]);
});
