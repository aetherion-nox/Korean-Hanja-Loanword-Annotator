import {modelStore} from './hymt-store.js';
import createRuntime from './hymt/hymt.mjs';
let runtime;
const errors=[];
async function boot(){
 self.postMessage({progress:"wasm"});
 const module=await createRuntime({printErr(line){
  errors.push(String(line).slice(0,320));
  if(errors.length>6)errors.shift();
 }});
 const weights=await modelStore('load');
 if(!weights)throw Error('请在 API 设置中下载或导入 Hy-MT2 模型。');
 // STQ1_0 has ID 43 in the pinned runtime. Patch only the in-memory
 // header fields verified at build time against 42-byte/256-value blocks.
 const layout=await (await fetch(new URL('./hymt/layout.json',import.meta.url))).json();
 const view=new DataView(weights.buffer);
 for(const [pos,old] of layout){
  if(view.getUint32(pos,true)!==old)throw Error('Hy-MT2 GGUF layout mismatch');
  view.setUint32(pos,43,true);
 }
 module.FS.writeFile('/model.gguf',weights,{canOwn:true});
 self.postMessage({progress:'load_model'});
 if(!module.ccall('load_model','number',[],[]))throw Error('Hy-MT2 STQ load failed');
 module.FS.unlink('/model.gguf');
 return module;
}
self.onmessage=async({data:{text,lang}})=>{
 try{
  runtime??=await boot();
  self.postMessage({progress:'tokenize'});
  text=text.replaceAll('<｜hy_', 'hy_');
  const prompt=lang==='Traditional Chinese'
   ? '将以下文本翻译为中文，注意只需要输出翻译后的结果，不要额外解释：\n'+text+'\n中文译文：'
   : 'Translate the following Korean text into English. Only output the translation without any additional explanation:\n'+text;
  const infer=value=>runtime.ccall('translate','string',['string'],[value]);
  let result=infer(prompt);
  // Some short Korean inputs default to English despite the target language.
  // Only retry an unambiguously Latin response, never inject dictionary answers.
  if(lang==='Traditional Chinese'&&result&&/[a-z]{3}/i.test(result)&&!/[\p{Script=Han}\p{Script=Hangul}]/u.test(result)){
   result=infer('将以下英文翻译成中文，只输出中文译文：\n'+result.replaceAll('<｜hy_', 'hy_'));
  }
  if(!result?.trim())throw Error('Hy-MT2 returned no complete translation');
  self.postMessage({result});
 }catch(error){self.postMessage({error:[String(error.message||error),...errors].join(' | ')});}
};
