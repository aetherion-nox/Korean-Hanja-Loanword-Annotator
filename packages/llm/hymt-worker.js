import createRuntime from './hymt/hymt.mjs';
let runtime;
const errors=[];
async function boot(){
 const module=await createRuntime({printErr(line){
  errors.push(String(line).slice(0,320));
  if(errors.length>6)errors.shift();
 }});
 const response=await fetch(new URL('./hymt/model.gguf',import.meta.url));
 if(!response.ok)throw Error('Hy-MT2 model missing');
 const weights=new Uint8Array(await response.arrayBuffer());
 module.FS.writeFile('/model.gguf',weights,{canOwn:true});
 if(!module.ccall('load_model','number',[],[]))throw Error('Hy-MT2 STQ load failed');
 module.FS.unlink('/model.gguf');
 return module;
}
self.onmessage=async({data:{text,lang}})=>{
 try{
  runtime??=await boot();
  const prompt='Translate the following segment into '+lang+', without additional explanation：'+text;
  const result=runtime.ccall('translate','string',['string'],[prompt]);
  if(!result?.trim())throw Error('Hy-MT2 returned no complete translation');
  self.postMessage({result});
 }catch(error){self.postMessage({error:[String(error.message||error),...errors].join(' | ')});}
};
