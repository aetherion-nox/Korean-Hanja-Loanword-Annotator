import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cp, mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {basename, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const [product,oldArg,newArg]=process.argv.slice(2),oldZip=resolve(oldArg),newZip=resolve(newArg);
assert.ok(['web','epub','srt'].includes(product));
assert.notEqual(oldZip,newZip);
const work=await mkdtemp(join(tmpdir(),'kra-browser-smoke-'));
const installed=join(work,'installed'),profile=join(work,'profile');
const fixture='경제(經濟) 관련 용어를 검토합니다.';
const preferences={progressiveAnnotation:true,nameProtection:false,migrationSmokeMarker:'before-upgrade'};
const scriptErrors=[];
const capture=page=>page.on('pageerror',error=>scriptErrors.push(error.message));
async function install(zip){
 const folder=await mkdtemp(join(work,'extract-'));
 execFileSync('unzip',['-q',zip,'-d',folder]);
 const dirs=await readdir(folder,{withFileTypes:true});
 assert.equal(dirs.length,1); assert.ok(dirs[0].isDirectory());
 const path=join(folder,dirs[0].name);
 const manifest=JSON.parse(await readFile(join(path,'manifest.json'),'utf8'));
 await rm(installed,{force:true,recursive:true});
 await cp(path,installed,{recursive:true});
 return manifest;
}

let context,server;
async function launch(){
 context=await chromium.launchPersistentContext(profile,{
  channel:'chromium',headless:product!=='web',
  ...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}),
  args:[`--disable-extensions-except=${installed}`,`--load-extension=${installed}`]
 });
 const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker',{timeout:15000});
 const manifest=await worker.evaluate(()=>chrome.runtime.getManifest());
 return {worker,manifest,id:new URL(worker.url()).host};
}
try{
 const installedOld=await install(oldZip);
 const legacy=await launch();
 assert.equal(legacy.manifest.version,installedOld.version);
 assert.equal(legacy.manifest.name,installedOld.name,'The original extension must display its packaged name');
 await legacy.worker.evaluate(async prefs=>await chrome.storage.local.set(prefs),preferences);
 await context.close(); context=null;
 const expected=await install(newZip);
 const migrated=await launch();
 assert.equal(migrated.id,legacy.id,'Replacing files in the same directory must preserve extension ID');
 // Display names can change independently of the ID and saved settings.
 assert.equal(migrated.manifest.name,expected.name,'The upgraded extension must display its packaged name');
 assert.equal(migrated.manifest.version,expected.version);
 assert.deepEqual(await migrated.worker.evaluate(keys=>chrome.storage.local.get(keys),Object.keys(preferences)),preferences);
 const tab=await context.newPage();
 capture(tab);
 if(product==='web'){
  if (migrated.manifest.version !== '2.0.0') {
   const panel=await context.newPage();
   capture(panel);
   const width=async()=>await panel.evaluate(()=>({
    panel:Math.round(document.querySelector('main').getBoundingClientRect().width),
    document:document.documentElement.scrollWidth,
    viewport:window.innerWidth,
    usableWidth:document.documentElement.clientWidth,
   }));
   await panel.setViewportSize({width:1000,height:800});
   await panel.goto(`chrome-extension://${migrated.id}/popup.html`);
   assert.equal((await width()).panel,420,'Desktop outer annotation pane should be 420 CSS px');
   await panel.setViewportSize({width:320,height:640});
   for(const locale of ['zh-CN','zh-TW','en','ja','ko']){
    await panel.locator('#uiLocale').selectOption(locale);
    await panel.waitForFunction(l=>document.documentElement.lang===l,locale);
    const measured=await width();
    assert.equal(measured.panel,measured.usableWidth,`Compact layout width: ${locale}`);
    assert.ok(measured.document<=measured.viewport,`Horizontal overflow: ${locale}`);
   }
   await panel.setViewportSize({width:1000,height:800});
   await panel.locator('#uiLocale').selectOption('zh-CN');
   await panel.waitForFunction(()=>document.documentElement.lang==='zh-CN');
   await panel.bringToFront();
   await panel.evaluate(()=>chrome.action.openPopup());
   const nativeView=()=>panel.evaluate(()=>{
    const popup=chrome.extension.getViews({type:'popup'})[0];
    const main=popup?.document.querySelector('main');
    if(!main)return null;
    const title=main.querySelector('h1');
    return {
     panel:Math.round(main.getBoundingClientRect().width),
     document:popup.document.documentElement.scrollWidth,
     viewport:popup.innerWidth,
     titleLines:Math.round(title.offsetHeight/parseFloat(popup.getComputedStyle(title).lineHeight)),
     modes:['hangulDisplay','loanwordDisplay'].map(id=>popup.document.getElementById(id)?.options.length),
    };
   });
   // The host resizes asynchronously after the first layout.
   let native;
   for(let i=0;i<40;i++){
    native=await nativeView();
    if(native?.panel===360&&native.document<=native.viewport)break;
    await new Promise(resolve=>setTimeout(resolve,100));
   }
   assert.equal(native?.panel,360,JSON.stringify(native));
   assert.ok(native.document<=native.viewport,JSON.stringify(native));
   assert.equal(native.titleLines,1,JSON.stringify(native));
   assert.deepEqual(native.modes,[3,3]);
   await panel.evaluate(()=>chrome.extension.getViews({type:'popup'})[0]?.close());
   await panel.close();
   console.log('PASS native toolbar popup: 360 px, one-line Chinese title and both display controls; compact tab still fits all five languages');
  }
  server=createServer((_req,res)=>{
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
   res.end(`<!doctype html><html lang="ko"><body><article><p>${fixture}</p></article></body></html>`);
  });
  await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
  const url=`http://127.0.0.1:${server.address().port}/`;
  await tab.goto(url,{waitUntil:'load'});
  const {ping,ready}=await migrated.worker.evaluate(async u=>{
   const tab=(await chrome.tabs.query({})).find(t=>t.url===u);
   let ping;
   for(let i=0;i<25&&!ping?.ok;i++){
    try{ping=await chrome.tabs.sendMessage(tab.id,{type:'KRA_PING'});}catch{}
    if(!ping?.ok)await new Promise(resolve=>setTimeout(resolve,100));
   }
   if(!ping?.ok)throw Error('Extension content script did not start.');
   const ready=await chrome.tabs.sendMessage(tab.id,{type:'START_ANNOTATION',modes:{hanja:true,loanword:false}});
   return {ping,ready};
  },url);
  assert.equal(ping.ok,true);
  assert.equal(ready?.ok,true,JSON.stringify(ready));
  assert.equal(ready?.started,true,JSON.stringify(ready));
  const [webMajor,webMinor,webPatch]=migrated.manifest.version.split('.').map(Number);
  if(webMajor>2||(webMajor===2&&(webMinor>0||webPatch>=2))){
   const panel=await context.newPage();
   capture(panel);
   await panel.goto(`chrome-extension://${migrated.id}/popup.html`);
   const seen=panel.locator('#annotationAppearancePreview ruby[data-kra-type="loanword"] > rt');
   await panel.waitForFunction(()=>document.getElementById('annotationAppearancePreview')?.getAttribute('data-kra-loanword-display')==='always');
   assert.equal(await seen.textContent(),'coffee');
   await tab.evaluate(()=>{
    const lane=document.createElement('div');
    lane.id='loanword-display-fixture';
    lane.innerHTML='<p style="margin:0;font:22px/normal sans-serif"><ruby id="loanword-fixture" class="kra-ruby" data-kra-type="loanword"><span>컴퓨터</span><rt class="kra-annotation">computer</rt></ruby></p><p id="loanword-plain" style="margin:0;font:22px/normal sans-serif">컴퓨터</p><ruby id="hanja-fixture" class="kra-ruby" data-kra-type="hanja"><span>經濟</span><rt class="kra-annotation">경제</rt></ruby>';
    document.body.append(lane);
   });
   const modes=panel.locator('#loanwordDisplay');
   const reading=tab.locator('#loanword-fixture > rt');
   async function rootMode(mode){
    // The settings tab can be in front of the annotated page. Chromium
    // throttles requestAnimationFrame in the background, so poll by interval.
    await panel.waitForFunction(async m=>(await chrome.storage.local.get('annotationAppearance')).annotationAppearance?.loanwordDisplay===m,mode,{polling:100,timeout:10000});
    try{
     await tab.waitForFunction(m=>document.documentElement.getAttribute('data-kra-loanword-display')===m,mode,{polling:100,timeout:10000});
    }catch(error){
     const applied=await tab.locator('html').getAttribute('data-kra-loanword-display');
     throw new Error('Saved loanword mode '+mode+' did not reach the page (applied: '+applied+')',{cause:error});
    }
   }
   await modes.selectOption('never');
   await rootMode('never');
   assert.equal(await seen.isVisible(),false);
   assert.equal(await reading.isVisible(),false);
   assert.equal(await tab.locator('#hanja-fixture > rt').isVisible(),true);
   assert.equal(await tab.locator('#loanword-fixture > span').textContent(),'컴퓨터');
   const sizes=await tab.evaluate(()=>[document.querySelector('#loanword-display-fixture p').offsetHeight,document.getElementById('loanword-plain').offsetHeight]);
   assert.equal(sizes[0],sizes[1],'Hidden reading cannot add line height');
   await modes.selectOption('hover'); await rootMode('hover');
   await tab.bringToFront();
   await tab.mouse.move(950,600);
   const base=tab.locator('#loanword-fixture > span');
   const hit=await base.boundingBox();
   assert.ok(hit);
   const center={clientX:hit.x+hit.width/2,clientY:hit.y+hit.height/2};
   await tab.mouse.move(center.clientX,center.clientY);
   await reading.waitFor({state:'visible'});
   await tab.mouse.move(950,600);
   await reading.waitFor({state:'hidden'});
   await base.dispatchEvent('pointerdown',{...center,pointerType:'touch',pointerId:99,isPrimary:true,bubbles:true});
   await base.dispatchEvent('pointerup',{...center,pointerType:'touch',pointerId:99,isPrimary:true,bubbles:true});
   await reading.waitFor({state:'visible'});
   assert.equal(await reading.textContent(),'computer');
   await panel.bringToFront();
   await modes.selectOption('always'); await rootMode('always');
   assert.equal(await reading.isVisible(),true);
   assert.equal(await tab.locator('#loanword-fixture').getAttribute('data-kra-reading-tapped'),null);
   await panel.close();
   console.log('PASS independent loanword origin visibility: default, no-gap hidden, hover and touch, live update');
  }
  // Assert actual text geometry after repair, not just style mutations.
  const layout=await context.newPage();
  capture(layout);
  await layout.setViewportSize({width:390,height:640});
  await layout.setContent('<html lang="ko" data-kra-hangul-display="always" data-kra-loanword-display="never"><body></body></html>');
  await layout.addStyleTag({path:join(installed,'content.css')});
  const script=await readFile(join(installed,'content.js'),'utf8');
  const helpers=script.slice(script.indexOf('function readingBaseRects('),script.indexOf('function readingContains('));
  await layout.addScriptTag({content:"const BLOCK_TAGS='p', OWN_RUBY='ruby[kra-annotated]';"+helpers});
  const initial=await layout.evaluate(()=>{
    const row=(id,overlap,type='hanja')=>'<p style="position:relative;font:22px/1.4 sans-serif"><span>일본 部品의 國際 競爭力이</span><br>'+
      '<ruby class="kra-ruby" kra-annotated="true" data-kra-source="model-unverified" data-kra-type="'+type+'">診斷<rt id="'+id+'" class="kra-annotation"'+
      (overlap?' style="position:absolute;left:0;top:0"':'')+'>진단</rt></ruby>했다.</p>';
    document.body.innerHTML=row('normal',false)+row('overlap',true)+row('hidden',true,'loanword')+
      row('delayed',false)+'<div style="height:1200px"></div>'+row('later',true);
    window.geometry=id=>{
      const rt=document.getElementById(id),ruby=rt.parentElement;
      const rect=node=>{const r=document.createRange();r.selectNodeContents(node);return r.getBoundingClientRect()};
      const top=rect(ruby.parentElement.querySelector('span')),reading=rect(rt),base=rect(ruby.firstChild);
      return {gap:reading.top-top.bottom,baseGap:base.top-reading.bottom,width:reading.width,
        centre:Math.abs(reading.left+reading.width/2-base.left-base.width/2)};
    };
    window.before=[...document.querySelectorAll('ruby')].map(r=>r.outerHTML);
    const initial=geometry('overlap');
    window.resetCount=0;
    new MutationObserver(records=>window.resetCount+=records.length).observe(document.documentElement,
      {attributes:true,attributeFilter:['data-kra-hangul-display']});
    for(const ruby of document.querySelectorAll('ruby'))
      checkReadingLayout([{parent:ruby.parentElement,inserted:[ruby]}],false,true);
    window.streamFrame=readingCheckFrame;
    return initial;
  });
  assert.ok(initial.gap<-5,JSON.stringify(initial));
  const checkRow=async id=>{
    await layout.waitForFunction(id=>document.getElementById(id).closest('[data-kra-native-reading]'),id,{timeout:5000});
    const g=await layout.evaluate(id=>geometry(id),id);
    const normal=await layout.evaluate(()=>geometry('normal'));
    assert.ok(g.gap>=-2&&g.width>0&&g.centre<2,id+JSON.stringify(g));
    if(['overlap','delayed','later'].includes(id)){
      for(const field of ['gap','baseGap','width'])
        assert.ok(Math.abs(g[field]-normal[field])<=1,JSON.stringify({id,g,normal}));
    }
    console.log('PASS measured reading position',id,JSON.stringify(g));
  };
  await checkRow('overlap');
  assert.ok(await layout.evaluate(()=>window.streamFrame>0));
  await layout.evaluate(()=>{
    const rt=document.getElementById('delayed');
    rt.style='position:absolute;left:0;top:0';
    window.before[3]=rt.parentElement.outerHTML;
  });
  await checkRow('delayed');
  await layout.waitForFunction(()=>window.resetCount===2,null,{timeout:3000});
  // Keep the same paragraph busy without sending DONE. Verify that the
  // native reset runs during writes, is throttled and stops when idle.
  await layout.evaluate(()=>{
    window.liveWrites=0;
    const p=document.getElementById('normal').closest('p');
    const source=p.querySelector('ruby');
    window.writeLoop=setInterval(()=>{
      const ruby=source.cloneNode(true);
      ruby.querySelector('rt').removeAttribute('id');
      p.querySelector('ruby:last-of-type').after(ruby);
      if(p.querySelectorAll('ruby').length>2)source.nextElementSibling.remove();
      window.liveWrites++;
      checkReadingLayout([{parent:p,inserted:[ruby]}],false,true);
    },60);
  });
  await layout.waitForFunction(()=>window.resetCount>=4,null,{timeout:5000});
  const live=await layout.evaluate(()=>{
    clearInterval(window.writeLoop);
    const p=document.getElementById('normal').closest('p');
    p.querySelector('ruby:last-of-type').remove();
    return {writes:window.liveWrites,resets:window.resetCount};
  });
  assert.ok(live.writes>2&&live.resets===4,JSON.stringify(live));
  console.log('PASS throttled native reset while stream is still open',live);
  // Simulate the following line collapsing onto the preceding body text:
  // the centre distance is below the old 55% threshold.
  const collision=await layout.evaluate(()=>{
    const p=document.getElementById('normal').closest('p');
    const ruby=p.querySelector('ruby'),prior=p.querySelector('span');
    const r=document.createRange();r.selectNodeContents(prior);
    const line=r.getBoundingClientRect(),base=readingBaseRects(ruby)[0];
    prior.style.position='relative';
    prior.style.top=(base.top-line.top-.30*base.height)+'px';
    const hit=measureReadingCollisions(new Set([p])).has(p);
    prior.removeAttribute('style');
    return hit;
  });
  assert.ok(collision,'detect a base overlapping previous text even with a tiny baseline gap');
  console.log('PASS streaming collision repair and delayed paragraph recheck before DONE');
  await layout.locator('ruby').last().scrollIntoViewIfNeeded();
  await checkRow('later');
  await layout.setViewportSize({width:360,height:640});
  await checkRow('later');
  assert.equal(await layout.locator('[data-kra-native-reading]').count(),3);
  assert.equal(await layout.locator('#hidden').isVisible(),false);
  assert.equal(await layout.locator('html').getAttribute('data-kra-hangul-display'),'always');
  assert.equal(await layout.locator('html').getAttribute('data-kra-loanword-display'),'never');
  assert.ok(await layout.evaluate(()=>[...document.querySelectorAll('ruby')].every((r,i)=>r.outerHTML===window.before[i])));
  // Compare painted pixels with and without experimental underlining.
  // Computed text-decoration on rt alone cannot detect propagated decorations.
  const row=layout.locator('p').filter({has:layout.locator('#overlap')});
  const withDots=await row.screenshot();
  await layout.evaluate(()=>document.documentElement.setAttribute('data-kra-experimental-underline','never'));
  const withoutDots=await row.screenshot();
  const paint=await layout.evaluate(async images=>{
    const p=document.getElementById('overlap').closest('p');
    const text=document.createRange();text.selectNodeContents(p.querySelector('rt'));
    const bottom=text.getBoundingClientRect().bottom-p.getBoundingClientRect().top;
    text.selectNodeContents(p.querySelector('ruby').firstChild);
    const base=text.getBoundingClientRect();
    const split=base.top+base.height/2-p.getBoundingClientRect().top;
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const pixels=[];
    for(const image of images){
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],{type:'image/png'}));
      canvas.width=bitmap.width;canvas.height=bitmap.height;
      ctx.drawImage(bitmap,0,0);
      pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);
    }
    let above=0,below=0;
    for(let i=0;i<pixels[0].length;i+=4){
      if(Math.abs(pixels[0][i]-pixels[1][i])<10)continue;
      if(Math.floor(i/4/canvas.width)<split)above++;else below++;
    }
    return {above,below,bottom,split};
  },[withDots,withoutDots].map(image=>image.toString('base64')));
  assert.ok(paint.above===0&&paint.below>0,JSON.stringify(paint));
  console.log('PASS experimental underline only below the base',JSON.stringify(paint));
  await layout.evaluate(()=>document.documentElement.removeAttribute('data-kra-experimental-underline'));
  // Model the three adjacent collisions in a narrow, densely annotated article.
  await layout.evaluate(()=>{
    const p=document.createElement('p');
    p.style='position:relative;font:20px/1.4 sans-serif';
    const pair=(base,rt,left)=>'<ruby class="kra-ruby" kra-annotated="true" data-kra-type="hanja">'+base+
      '<rt id="'+rt+'" class="kra-annotation" style="position:absolute;left:'+left+'px;top:0">'+rt+'</rt></ruby>';
    p.innerHTML='<span>競爭力이 뿌리째 흔들리고 있다는</span><br>오랜 '+pair('競爭','경쟁',44)+' '+
      pair('關係','관계',92)+'였던 두 '+pair('企業','기업',185)+'을';
    document.body.append(p);
    window.scrollTo(0,document.documentElement.scrollHeight);
    checkReadingLayout([{inserted:p.querySelectorAll('ruby')}]);
  });
  for(const id of ['경쟁','관계','기업'])await checkRow(id);
  const scrollDelta=await layout.evaluate(async()=>{
    window.scrollTo(0,document.documentElement.scrollHeight);
    const y=window.scrollY;
    resetReadingLines();
    await new Promise(requestAnimationFrame);
    return Math.abs(window.scrollY-y);
  });
  assert.ok(scrollDelta<2,'Reading reset moved the page by '+scrollDelta+'px');
  await layout.evaluate(()=>document.documentElement.setAttribute('data-kra-hangul-display','hover'));
  assert.equal(await layout.locator('#later').isVisible(),false);
  assert.notEqual(await layout.locator('#later').evaluate(rt=>getComputedStyle(rt.parentElement).display),'inline-grid');
  await layout.close();
 }else if(product==='epub'){
  await tab.goto(`chrome-extension://${migrated.id}/epub.html`);
  await tab.locator('#historyTab').click();
  await tab.locator('#historyPanel').waitFor({state:'visible'});
  await tab.locator('#annotateTab').click();
  await tab.locator('#annotatePanel').waitFor({state:'visible'});
 }else{
  await tab.goto(`chrome-extension://${migrated.id}/srt.html`);
  await tab.locator('#subtitleFile').setInputFiles({
   name:'browser-smoke.srt',mimeType:'application/x-subrip',
   buffer:Buffer.from(`1\n00:00:00,000 --> 00:00:03,000\n${fixture}\n\n`)
  });
  await tab.waitForFunction(fixture=>document.getElementById('original')?.textContent.includes(fixture),fixture);
  assert.equal(await tab.locator('#referenceFile').count(),1,'Auxiliary subtitle input remains independently available');
 }
 assert.deepEqual(scriptErrors,[]);
 console.log(`PASS ${product}: ${basename(oldZip)} -> ${basename(newZip)}; entry point loaded and settings retained`);
}finally{
 await context?.close();
 if(server)await new Promise(resolve=>server.close(resolve));
 await rm(work,{force:true,recursive:true});
}
