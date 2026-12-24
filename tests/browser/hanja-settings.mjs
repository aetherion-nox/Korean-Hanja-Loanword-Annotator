import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir=resolve('.work/web');
const ctx=await chromium.launchPersistentContext('',{channel:'chromium',executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||undefined,headless:true,
 viewport:{width:400,height:820},deviceScaleFactor:2,locale:'zh-CN',
 args:['--disable-extensions-except='+dir,'--load-extension='+dir]});
try{
 const service=ctx.serviceWorkers()[0]??await ctx.waitForEvent('serviceworker',{timeout:15000});
 const root='chrome-extension://'+new URL(service.url()).host+'/';
 const popup=await ctx.newPage(),engine=await ctx.newPage();
 await mkdir('.work/screens',{recursive:true});
 async function capture(page,name,top,bottom){
  await page.evaluate(()=>document.fonts.ready);
  const clip=await page.evaluate(([a,b])=>{
   const box=s=>document.querySelector(s).getBoundingClientRect();
   const y=a?Math.max(0,Math.floor(box(a).top+scrollY-12)):0;
   return {x:0,y,width:innerWidth,height:Math.ceil(box(b).bottom+scrollY+12-y)};
  },[top,bottom]);
  await page.screenshot({path:'.work/screens/'+name+'.png',clip,fullPage:true});
 }
 for(const [page,name] of [[popup,'popup'],[engine,'options']]){
  await page.goto(root+name+'.html');
  await page.waitForSelector('#hanjaWsdEnabled:enabled');
 }
 await engine.waitForSelector('#provider option',{state:'attached'});
 await engine.waitForSelector('#profileHeading');
 await capture(engine,'Hanja-Engine-Off','#hanjaWsdPanel','section[aria-labelledby=profileHeading]');
 await popup.check('#hanjaWsdEnabled');
 await engine.waitForSelector('#hanjaWsdEnabled:checked');
 assert.ok(await popup.isVisible('#loanwordMode'));
 assert.ok(await engine.isVisible('#reviewLocalConversions'));
 for(const id of ['experimentalHanja','experimentalLoanword','smartSegmentation','maskDictionarySenses']){
  assert.equal(await engine.isVisible('#'+id),false);
 }
 await capture(popup,'Hanja-Popup',null,'#hanjaWsdPanel');
 await capture(engine,'Hanja-Engine-On','#hanjaWsdPanel','#hanjaWsdPanel');
 await capture(popup,'Hanja-Buttons','.buttons','#optionsButton');
 await capture(engine,'Hanja-Review','.engine-switch-panel','.engine-switch-panel');
 await engine.uncheck('#hanjaWsdEnabled');
 await popup.waitForSelector('#loanwordMode');
 assert.ok(await popup.isChecked('#loanwordMode'));
 assert.ok(await engine.isVisible('#provider'));
}finally{await ctx.close();}
