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
 await ctx.setOffline(true);
 await page.goto(new URL('options.html',sw.url()).href);
 await page.selectOption('#provider','hymt');
 assert.equal(await page.inputValue('#model'),'Hy-MT2-1.8B-1.25Bit-GGUF');
 await page.click('#saveButton');
 await page.waitForFunction(async()=>{
  const {apiProfilesV1:p,activeApiProfileId:id}=await chrome.storage.local.get(null);
  return p?.[id]?.provider==='hymt';
 });
 await page.reload();
 await page.waitForFunction(()=>document.querySelector('#provider').value==='hymt');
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
