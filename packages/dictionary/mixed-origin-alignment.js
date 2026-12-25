// Validate a model-written mixed Hanja/Latin + optional unchanged-Hangul spelling.
// The Hangul runs are exact, position-sensitive anchors in the original
// source. They can occur at the beginning, middle or end; they are NOT
// assumed to be grammatical suffixes.
const HANGUL=/^[가-힣]+$/u;
const HAN=/^[\p{Script=Han}]+$/u;
const LATIN=/^[\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9·.'’()\/&+\-]*$/u;
const HAS_LATIN=/\p{Script=Latin}/u;

/**
 * Return a projection plan for a spelling such as
 *   터부도 -> taboo도, 금기도 -> 禁忌도, 재확인도 -> 재確認도.
 * Reject unsupported scripts, ambiguous source-anchor positions, and any
 * conversion that would consume a Hangul anchor. Latin segments may have
 * arbitrary (nonzero) length relative to Korean; Hanja segments must cover
 * the same number of Hangul syllables as Hanja code points.
 *
 * This is a source-boundary validator, NOT proof of an etymology. The
 * existing experimental-mode permissions and optional Hanja reading check
 * still apply to the resulting projected annotation.
 */
export function alignMixedLiteralOrigin(surface,spelling,config={}){
 if(typeof surface!=='string'||typeof spelling!=='string'||
    !HANGUL.test(surface)||surface.length>300||spelling.length>160)return null;
 // Keep every character in a run so unsupported punctuation cannot disappear.
 const runs=spelling.match(/[가-힣]+|\p{Script=Han}+|[^가-힣\p{Script=Han}]+/gu);
 if(!runs||runs.length<2||runs.length>36)return null;
 const pieces=[];
 let hasHanja=false,hasLoanword=false;
 for(const value of runs){
  if(HANGUL.test(value)){pieces.push({value,kind:'anchor',min:value.length});continue;}
  if(HAN.test(value)&&config.experimentalHanja===true){
   hasHanja=true;pieces.push({value,kind:'hanja',min:[...value].length});
  }else if(config.experimentalLoanword===true&&HAS_LATIN.test(value)&&value.split(' ').every(word=>LATIN.test(word))){
   // Internal spaces do not split a multiword name into separate source spans.
   hasLoanword=true;pieces.push({value,kind:'loanword',min:1});
  }else return null;
 }
 if(!hasHanja&&!hasLoanword)return null;

 // ways[i][pos] counts alignments of the remaining pieces to surface[pos:].
 // Saturate at two: only a unique full mapping may be projected. For a
 // variable-width Latin run, accumulate all nonempty ends in one reverse
 // pass instead of backtracking over repeated anchors.
 const n=surface.length;
 const ways=Array.from({length:pieces.length+1},()=>new Uint8Array(n+1));
 ways[pieces.length][n]=1;
 for(let i=pieces.length-1;i>=0;i--){
  const {kind,min,value}=pieces[i],row=ways[i],next=ways[i+1];
  for(let pos=n-min;pos>=0;pos--){
   if(kind==='loanword')row[pos]=Math.min(2,row[pos+1]+next[pos+1]);
   else if(kind==='hanja'||surface.startsWith(value,pos))row[pos]=next[pos+min];
  }
 }
 if(ways[0][0]!==1)return null;
 const segments=[];
 let start=0;
 for(const [i,{kind,min,value}] of pieces.entries()){
  let end=start+min;
  if(kind==='loanword')while(end<n&&!ways[i+1][end])end++;
  if(kind!=='anchor')segments.push({start,end,surface:surface.slice(start,end),
   type:kind,replacement:value});
  start=end;
 }
 return {type:hasHanja&&hasLoanword?'mixed':hasHanja?'hanja':'loanword',
  replacement:spelling,segments};
}

// Dictionary typography belongs to the displayed origin only. Never edit the
// source span, definitions, or punctuation such as C++, A/B and middle dots.
const MARKERS=/[\u2190-\u21ff\u27f0-\u27ff\u2900-\u297f\u2b00-\u2b0d\u2b30-\u2b4c\u2b60-\u2b73\u2b80-\u2b8f\u2794\u2798-\u27af\u27b1-\u27be\u25b2-\u25bb\u25bc-\u25c5\u25e2-\u25e5\u25ec-\u25ee\u2bc5-\u2bc8\u23e9-\u23ec\u23f4-\u23f7\u261c-\u261f\u{1f53a}-\u{1f53d}\u{1f800}-\u{1f8ff}][\ufe0e\ufe0f]?/gu;
export function cleanLoanword(value){
 return value.replace(MARKERS,'').trim();
}

export function projectMixedRecovery(binding,choiceId,entry,modes){
 const meta=binding.literalOrigin;
 if(entry.text.slice(binding.start,binding.end)!==binding.surface)return null;
 const aligned=alignMixedLiteralOrigin(binding.surface,choiceId,{
  experimentalHanja:meta.hanja===true&&modes.hanja===true&&meta.hanjaEligible!==false,
  experimentalLoanword:meta.loanword===true&&modes.loanword===true&&meta.loanwordEligible!==false
 });
 if(!aligned)return null;
 return aligned.segments.map(part=>({...part,start:binding.start+part.start,end:binding.start+part.end,
  entry_id:'experimental:'+aligned.type,origin_source:'model-unverified',confidence:1}));
}
