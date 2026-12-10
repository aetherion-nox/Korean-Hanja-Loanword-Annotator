/* Vietnamese Annotator v0.1.0 — pilot lexicon. */
(()=>{
const entries=[
  [
    "học sinh",
    "學生"
  ],
  [
    "sinh viên",
    "生員"
  ],
  [
    "đại học",
    "大學"
  ],
  [
    "nghiên cứu",
    "研究"
  ],
  [
    "văn hóa",
    "文化"
  ],
  [
    "văn hoá",
    "文化"
  ],
  [
    "chính phủ",
    "政府"
  ],
  [
    "phát triển",
    "發展"
  ],
  [
    "công nghệ",
    "工藝"
  ],
  [
    "thư viện",
    "書院"
  ],
  [
    "kinh tế",
    "經濟"
  ],
  [
    "xã hội",
    "社會"
  ],
  [
    "giáo dục",
    "教育"
  ],
  [
    "lịch sử",
    "歷史"
  ],
  [
    "chính trị",
    "政治"
  ],
  [
    "quốc gia",
    "國家"
  ],
  [
    "quốc tế",
    "國際"
  ],
  [
    "nhân dân",
    "人民"
  ],
  [
    "hòa bình",
    "和平"
  ],
  [
    "hoà bình",
    "和平"
  ],
  [
    "độc lập",
    "獨立"
  ],
  [
    "tự do",
    "自由"
  ],
  [
    "dân chủ",
    "民主"
  ],
  [
    "khoa học",
    "科學"
  ],
  [
    "kỹ thuật",
    "技術"
  ],
  [
    "kĩ thuật",
    "技術"
  ],
  [
    "điện thoại",
    "電話"
  ],
  [
    "điện tử",
    "電子"
  ],
  [
    "giao thông",
    "交通"
  ],
  [
    "học tập",
    "學習"
  ],
  [
    "giáo viên",
    "教員"
  ],
  [
    "địa lý",
    "地理"
  ],
  [
    "địa lí",
    "地理"
  ],
  [
    "ngôn ngữ",
    "言語"
  ],
  [
    "văn học",
    "文學"
  ],
  [
    "nghệ thuật",
    "藝術"
  ],
  [
    "âm nhạc",
    "音樂"
  ],
  [
    "điện ảnh",
    "電影"
  ],
  [
    "y học",
    "醫學"
  ],
  [
    "bệnh viện",
    "病院"
  ],
  [
    "tài chính",
    "財政"
  ],
  [
    "ngân hàng",
    "銀行"
  ],
  [
    "công nghiệp",
    "工業"
  ],
  [
    "nông nghiệp",
    "農業"
  ],
  [
    "thời gian",
    "時間"
  ],
  [
    "không gian",
    "空間"
  ],
  [
    "thế giới",
    "世界"
  ],
  [
    "quan hệ",
    "關係"
  ],
  [
    "hợp tác",
    "合作"
  ],
  [
    "hoạt động",
    "活動"
  ],
  [
    "phương pháp",
    "方法"
  ],
  [
    "nội dung",
    "內容"
  ],
  [
    "kết quả",
    "結果"
  ],
  [
    "vấn đề",
    "問題"
  ],
  [
    "thảo luận",
    "討論"
  ],
  [
    "quyết định",
    "決定"
  ],
  [
    "tổ chức",
    "組織"
  ],
  [
    "cà phê",
    "café",
    "loan"
  ],
  [
    "ô tô",
    "auto",
    "loan"
  ],
  [
    "sô cô la",
    "chocolat",
    "loan"
  ],
  [
    "bê tông",
    "béton",
    "loan"
  ],
  [
    "xi măng",
    "ciment",
    "loan"
  ],
  [
    "búp bê",
    "poupée",
    "loan"
  ],
  [
    "cà vạt",
    "cravate",
    "loan"
  ],
  [
    "áp phích",
    "affiche",
    "loan"
  ],
  [
    "pa nô",
    "panneau",
    "loan"
  ],
  [
    "thông tin",
    "通信",
    "han",
    "experimental"
  ]
];
function createAnnotator(entries){
 const normalize=s=>s.normalize("NFC").toLocaleLowerCase("vi");
 const dictionary=new Map(entries.map(([word,annotation,kind="han",status="normal"])=>[normalize(word),{annotation,kind,status}]));
 const max=Math.max(...Array.from(dictionary.keys(),x=>x.split(" ").length));
 function segment(text,experimental=false){
  const words=[...text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)];
  const out=[];let i=0;
  while(i<words.length){
   let match=null;
   for(let n=Math.min(max,words.length-i);n>=1;n--){
    const first=words[i],last=words[i+n-1];
    if(n>1 && words.slice(i+1,i+n).some((w,j)=>!/^[\t \u00a0]+$/.test(text.slice(words[i+j].index+words[i+j][0].length,w.index))))continue;
    const key=words.slice(i,i+n).map(w=>normalize(w[0])).join(" ");
    const entry=dictionary.get(key);
    if(!entry || (entry.status==="experimental"&&!experimental))continue;
    match={start:first.index,end:last.index+last[0].length,...entry,syllables:n};break;
   }
   if(match){out.push(match);i+=match.syllables}else i++;
  }
  return out;
 }
 return {segment};
}
globalThis.VAEngine=createAnnotator(entries);
if(typeof module!=="undefined")module.exports=globalThis.VAEngine;
})();
