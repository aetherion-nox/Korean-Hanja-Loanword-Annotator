// Translate each context once per needed language. Only emit a target's own
// pooled ID. Never accept generated text as an origin or segmentation edit.
export async function matchTranslations(targets,index,translate,signal,table={}){
 const fold=s=>Array.from(s,c=>table[c]||c).join('');
 const cache=new Map(),results=[];
 for(const target of targets){
  signal?.throwIfAborted();
  const {target_id:t,surface,options}=target;
  const sentence=target.context||surface;
  const pos=sentence.slice(target.start,target.end)===surface?target.start:sentence.indexOf(surface);
  const start=Math.max(0,pos-64);
  const text=sentence.slice(start,start+144);
  const matches=new Set();
  if(pos>=0&&!target.scan_only&&!target.protected_name_boundary&&
     text.indexOf(surface)===text.lastIndexOf(surface)){
   for(const option of options){
    const word=option.replacement?.normalize('NFKC').replace(/[←→]/gu,'').trim();
    const hanja=option.type==='hanja'&&/^\p{Script=Han}{2,}$/u.test(word);
    const latin=option.type==='loanword'&&/^[a-z][a-z .'-]+$/i.test(word||'');
    if(!hanja&&!latin)continue;
    const lang=hanja?'Traditional Chinese':'English';
    const key=lang+'\n'+text;
    if(!cache.has(key))cache.set(key,(await translate(text,lang,signal)).normalize('NFKC'));
    const translated=cache.get(key);
    // Use only complete, short dictionary glosses, never an arbitrary
    // substring of a definition. The unique-pool check below still applies.
    const glossMatch=hanja&&!/[\p{Script=Han}\p{Script=Hangul}]/u.test(translated)&&
     Array.isArray(option.definitions)&&option.definitions.some(value=>{
      if(typeof value!=='string')return false;
      const gloss=value.trim().toLowerCase();
      if(!/^[a-z]{4,}(?: [a-z]+){0,2}$/.test(gloss))return false;
      return (' '+translated.toLowerCase().replace(/[^a-z]+/g,' ')+' ').includes(' '+gloss+' ');
     });
    const found=hanja?(glossMatch||fold(translated).includes(fold(word))):
     new RegExp('(?:^|[^a-z])'+word.replaceAll('.','\\.')+'(?:$|[^a-z])','i').test(translated);
    if(found){
     const pool=Object.keys(index[t]||{}).find(id=>index[t][id].includes(option.choice_id));
     if(pool)matches.add(pool);
    }
   }
  }
  results.push({t,c:matches.size===1?[...matches][0]:null});
 }
 return {results};
}
