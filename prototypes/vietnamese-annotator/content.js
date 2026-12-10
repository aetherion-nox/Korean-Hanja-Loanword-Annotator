(()=>{
if(globalThis.VAController)return;
const defaults={boundary:"always",experimental:false,size:65,opacity:78};
let options={...defaults},active=false,observer=null,queued=false;
const excluded="script,style,noscript,textarea,input,select,option,button,code,pre,ruby,rt,svg,math,[contenteditable]:not([contenteditable=false]),[hidden]";
function restore(){
 const parents=new Set();
 document.querySelectorAll("ruby.va-word").forEach(r=>{
  const base=r.querySelector(":scope > .va-base");
  if(base){parents.add(r.parentNode);r.replaceWith(document.createTextNode(base.textContent))}
 });
 parents.forEach(p=>p?.normalize());
}
function apply(root=document.body){
 if(!active||!root||!root.isConnected)return;
 const accept=n=>n.parentElement&&!n.parentElement.closest(excluded)&&n.data.trim();
 const nodes=[];
 if(root.nodeType===Node.TEXT_NODE){if(accept(root))nodes.push(root)}
 else{
  if(root.nodeType===Node.ELEMENT_NODE&&root.closest(excluded))return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>accept(n)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT});
  while(walker.nextNode())nodes.push(walker.currentNode);
 }
 for(const node of nodes){
  if(!node.isConnected)continue;
  const text=node.data,matches=VAEngine.segment(text,options.experimental);
  if(!matches.length)continue;
  const frag=document.createDocumentFragment();let pos=0;
  for(const m of matches){
   frag.append(document.createTextNode(text.slice(pos,m.start)));
   const ruby=document.createElement("ruby");
   ruby.className="va-word"+(m.status==="experimental"?" va-experimental":"");
   ruby.dataset.vaKind=m.kind; ruby.tabIndex=0;
   const base=document.createElement("span");base.className="va-base";base.textContent=text.slice(m.start,m.end);
   const rt=document.createElement("rt");rt.textContent=m.annotation;
   ruby.append(base,rt);frag.append(ruby);pos=m.end;
  }
  frag.append(document.createTextNode(text.slice(pos)));node.replaceWith(frag);
 }
}
const pending=new Set();
function observe(){
 observer?.disconnect();pending.clear();
 observer=new MutationObserver(records=>{
  if(!active)return;
  for(const r of records){
   if(r.type==="characterData")pending.add(r.target);
   else for(const n of r.addedNodes)pending.add(n);
  }
  if(queued||!pending.size)return;
  queued=true;requestAnimationFrame(()=>{
   queued=false;if(!active)return;
   const batch=[...pending];pending.clear();
   observer.disconnect();try{batch.forEach(n=>apply(n))}finally{if(document.body)observer.observe(document.body,{subtree:true,childList:true,characterData:true})}
  });
 });
 if(document.body)observer.observe(document.body,{subtree:true,childList:true,characterData:true});
}
function setStyle(){
 const root=document.documentElement;
 root.dataset.vaBoundary=options.boundary;
 root.style.setProperty("--va-size",options.size+"%");
 root.style.setProperty("--va-opacity",options.opacity/100);
}
function run(next){
 observer?.disconnect();restore();options={...defaults,...next};
 active=true;setStyle();apply();observe();
 return {active,count:document.querySelectorAll("ruby.va-word").length};
}
function stop(){
 active=false;observer?.disconnect();pending.clear();restore();
 delete document.documentElement.dataset.vaBoundary;
 document.documentElement.style.removeProperty("--va-size");
 document.documentElement.style.removeProperty("--va-opacity");
 return {active,count:0};
}
document.addEventListener("click",e=>{
 const target=e.target instanceof Element?e.target.closest("ruby.va-word"):null;
 const was=target?.classList.contains("va-selected");
 document.querySelectorAll("ruby.va-selected").forEach(r=>r.classList.remove("va-selected"));
 if(target&&!was&&options.boundary==="hover")target.classList.add("va-selected");
});
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(msg?.type==="va-run")reply(run(msg.options));
 else if(msg?.type==="va-stop")reply(stop());
 else if(msg?.type==="va-status")reply({active,count:document.querySelectorAll("ruby.va-word").length});
});
globalThis.VAController={run,stop};
})();