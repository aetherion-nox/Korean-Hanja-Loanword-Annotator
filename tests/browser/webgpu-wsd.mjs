import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {readFile,writeFile,rm} from 'node:fs/promises';
import assert from 'node:assert/strict';

// The runner has SwiftShader only. Allow that adapter in a throwaway copy
// after the production zip is sealed. Count actual WebGPU dispatches.
const dir=resolve('.work/web');
const probe=resolve(dir,'wsd/probe.js');
const src=await readFile(resolve(dir,'wsd/worker.js'),'utf8');
const instrumented=src.replace(/if\(!adapter\|\|[\s\S]*?throw Error\('WebGPU unavailable'\);/,
 "if(!adapter)throw Error('No WebGPU adapter');");
assert.notEqual(src,instrumented);
await writeFile(probe,`
 let count=0;
 const proto=GPUComputePassEncoder.prototype;
 const dispatch=proto.dispatchWorkgroups;
 proto.dispatchWorkgroups=function(...args){count++;return dispatch.apply(this,args);};
 const send=self.postMessage.bind(self);
 self.postMessage=data=>send({...data,count});
`+instrumented);
const ctx=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
 args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--enable-unsafe-webgpu',
       '--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan']});
try{
 const service=ctx.serviceWorkers()[0]??await ctx.waitForEvent('serviceworker',{timeout:15000});
 const page=await ctx.newPage();
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.text().slice(0,350));});
 await page.goto('chrome-extension://'+new URL(service.url()).host+'/popup.html');
 const output=await page.evaluate(()=>new Promise((resolve,reject)=>{
  const worker=new Worker('./wsd/probe.js?gpu',{type:'module'});
  worker.onerror=e=>reject(Error(e.message));
  worker.onmessage=e=>resolve(e.data);
  setTimeout(()=>reject(Error('WebGPU timeout')),150000);
  worker.postMessage({id:1,rows:[{left:'그녀는 아침마다 ',surface:'화장',right:'을 한다.',candidates:['化粧','火葬']},
       {left:'그는 ',surface:'의사',right:'를 분명히 밝혔다.',candidates:['醫師','意思','義士']}]});
 }));
 console.log('WebGPU smoke',JSON.stringify(output));
 assert.ok(output.ok,output.error);
 assert.ok(output.count>=72,'expected WebGPU computation across transformer layers');
 const [a,b]=output.scores;
 assert.ok(a[0]>a[1]&&b[1]>Math.max(b[0],b[2]));
}finally{await ctx.close();await rm(probe,{force:true});}
