const $=id=>document.getElementById(id);
const defaults={boundary:"always",experimental:false,size:65,opacity:78};
function settings(){return {boundary:$("boundary").value,experimental:$("experimental").checked,size:Number($("size").value),opacity:Number($("opacity").value)}}
function render(s){$("boundary").value=s.boundary;$("experimental").checked=s.experimental;$("size").value=s.size;$("opacity").value=s.opacity;updateLabels()}
function updateLabels(){$("sizeOut").value=$("size").value+"%";$("opacityOut").value=$("opacity").value+"%"}
async function tab(){const [t]=await chrome.tabs.query({active:true,currentWindow:true});if(!t?.id)throw Error("找不到当前网页");return t.id}
async function action(type){$("status").textContent="";try{
 const id=await tab();let s=settings();await chrome.storage.local.set({vaSettings:s});
 if(type==="va-run"){
  let existing=false;
  try{await chrome.tabs.sendMessage(id,{type:"va-status"});existing=true}catch{}
  if(!existing){
   await chrome.scripting.insertCSS({target:{tabId:id},files:["content.css"]});
   await chrome.scripting.executeScript({target:{tabId:id},files:["core.js","content.js"]});
  }
 }
 const result=await chrome.tabs.sendMessage(id,{type,options:s});
 $("status").textContent=result.active?"已标注 "+result.count+" 个词":"已恢复原文";
 }catch(e){$("status").textContent="无法操作当前页面："+e.message}}
for(const id of ["boundary","experimental","size","opacity"]){$(id).addEventListener("input",()=>{updateLabels();chrome.storage.local.set({vaSettings:settings()})})}
$("run").onclick=()=>action("va-run");$("stop").onclick=()=>action("va-stop");
(async()=>{const {vaSettings}=await chrome.storage.local.get("vaSettings");render({...defaults,...vaSettings});try{const r=await chrome.tabs.sendMessage(await tab(),{type:"va-status"});$("status").textContent=r.active?"已标注 "+r.count+" 个词":"尚未标注"}catch{ $("status").textContent="尚未标注"}})();