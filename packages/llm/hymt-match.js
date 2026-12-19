// Local digits 1..9 refer only to the current target's filtered pool.
// 0 always preserves the original. Reduce larger sets in bounded rounds.
export async function selectCandidates(targets,index,choose,signal){
 const results=[],cache=new Map();
 for(const target of targets){
  signal?.throwIfAborted();
  const {target_id:t,surface,options}=target;
  const sentence=target.context||surface;
  let pos=target.start;
  if(!Number.isInteger(pos)||pos<0||sentence.slice(pos,pos+surface.length)!==surface){
   pos=sentence.indexOf(surface);
   if(pos!==sentence.lastIndexOf(surface))pos=-1;
  }
  if(pos<0||target.scan_only||target.protected_name_boundary||!surface||surface.length>48){
   results.push({t,c:null});continue;
  }
  const clean=s=>s.replace(/[【】\r\n]/gu,' ');
  const context=clean(sentence.slice(Math.max(0,pos-32),pos))+'【'+clean(surface)+'】'+clean(sentence.slice(pos+surface.length,pos+surface.length+32));
  let pool=[];
  for(const [id,keys] of Object.entries(index[t]||{})){
   const o=options.find(x=>keys.includes(x.choice_id));
   if(!o||o.type==='keep'||!o.replacement)continue;
   const gloss=o.definitions?.find?.(v=>typeof v==='string'&&v.trim());
   pool.push({id,label:clean(o.replacement.slice(0,32)),gloss:gloss?clean(gloss.slice(0,12)):''});
  }
  let winner=null;
  while(pool.length){
   const next=[];
   for(let i=0;i<pool.length;i+=9){
    signal?.throwIfAborted();
    const group=pool.slice(i,i+9);
    const rows=group.map(({label,gloss},j)=>(j+1)+'. '+label+(gloss&&label.length+gloss.length<=20?' '+gloss:''));
    const prompt='根据韩语语境，选择【】中词的正确汉字或外来语原词。只输出编号。\n'+context+'\n0. 保留原文或不确定\n'+rows.join('\n')+'\n答案：';
    if(!cache.has(prompt))cache.set(prompt,await choose(prompt,group.length,signal));
    const digit=cache.get(prompt);
    if(!Number.isInteger(digit)||digit<0||digit>group.length)throw Error('Invalid Hy-MT2 candidate number');
    if(digit)next.push(group[digit-1]);
   }
   if(next.length<=1){winner=next[0]?.id??null;break;}
   pool=next;
  }
  results.push({t,c:winner});
 }
 return {results};
}
