import {chromium} from 'playwright';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve(process.argv[2]);
const ctx=await chromium.launchPersistentContext('',{
 headless:false,args:['--disable-extensions-except='+dir,'--load-extension='+dir]
});
try{
 const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
 const page=await ctx.newPage();
 page.on('pageerror',e=>console.log(e.message));
 page.on('console',m=>console.log(m.text().slice(0,250)));

 await page.goto(new URL('options.html',sw.url()).href);
 await page.selectOption('#provider','hymt');
 assert.equal(await page.inputValue('#model'),'Hy-MT2-1.8B-1.25Bit-GGUF');
 const before=await page.evaluate(async()=>chrome.storage.local.get('apiProfilesV1'));
 const waitStatus=async value=>{
  try{await page.waitForFunction(v=>document.querySelector('#hyStatus').textContent.includes(v),value,{timeout:240000});}
  finally{console.log('Model manager:',await page.textContent('#hyStatus'));}
 };
 await waitStatus('尚未下载');
 await page.setInputFiles('#hyFile',{name:'bad.gguf',mimeType:'application/octet-stream',buffer:Buffer.from('bad')});
 await waitStatus('文件大小不符');
 const route='https://**/*.gguf';
 const tried=[];
 await page.route(route,async r=>{tried.push(new URL(r.request().url()).hostname);await r.abort();});
 await page.click('#hyStart');
 await waitStatus('可改用本地导入');
 assert.deepEqual(tried,['github.com','modelscope.cn','huggingface.co']);
 await page.unroute(route);
 await page.click('#hyStart');
 await waitStatus('已启用');
 const state=await page.evaluate(async()=>chrome.storage.local.get(['apiProfilesV1','enableModelReview','manualModelReview','maskDictionarySenses']));
 assert.equal(state.enableModelReview,true);
 assert.equal(state.manualModelReview,false);
 assert.equal(state.maskDictionarySenses,false);
 for(const [id,profile] of Object.entries(before.apiProfilesV1||{}))assert.deepEqual(state.apiProfilesV1[id],profile);
 await ctx.setOffline(true);
 await page.waitForFunction(async()=>{
  const {apiProfilesV1:p,activeApiProfileId:id}=await chrome.storage.local.get(null);
  return p?.[id]?.provider==='hymt';
 });
 await page.reload();
 await page.waitForFunction(()=>document.querySelector('#provider').value==='hymt');
 await waitStatus('可离线使用');
 page.on('dialog',d=>d.accept());
 await page.click('#hyDelete');
 await waitStatus('尚未下载');
 await page.setInputFiles('#hyFile',process.argv[3]);
 await waitStatus('已启用');
 await page.reload();
 await waitStatus('可离线使用');
 await page.evaluate(()=>{document.querySelector('#status').textContent='';});
 await page.click('#testButton');
 try{
  await page.waitForFunction(()=>{
   const value=document.querySelector('#status').textContent;
   return value.includes('경제 → 經濟')||value.includes(':')||value.includes('未匹配');
  },null,{timeout:260000});
  assert.match(await page.textContent('#status'),/경제 → 經濟/);
 }finally{console.log('Offline API test:',await page.textContent('#status'));}
}finally{await ctx.close();}
