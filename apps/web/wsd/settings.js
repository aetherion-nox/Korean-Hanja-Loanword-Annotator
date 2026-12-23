const field=document.querySelector('#hanjaWsdBackend');
const help=document.querySelector('#hanjaWsdHelp');
const check=document.querySelector('#hanjaWsdCheck');
const texts={
 'zh-CN':['汉字词消歧','沿用引擎设置','浏览器内置 · 离线','电脑本机服务','需要词典。仅复核歧义汉字词，暂停 API、手动审核和实验性补全。','请先运行电脑端 start.cmd。','测试','已就绪','请先启动服务'],
 'zh-TW':['漢字詞消歧','沿用引擎設定','瀏覽器內建 · 離線','電腦本機服務','需要詞典。只複核歧義漢字詞，暫停 API、手動審核和實驗性補全。','請先執行電腦端 start.cmd。','測試','已就緒','請先啟動服務'],
 en:['Hanja disambiguation','Use engine settings','Offline in browser','PC service','Dictionary required. Reviews ambiguous Hanja only. Overrides API, manual and experimental review.','Run start.cmd on this PC first.','Test','Ready','Start the PC service first'],
 ja:['漢字語の判別','エンジン設定に従う','ブラウザ内・オフライン','PC ローカル','辞書が必要です。漢字語の候補のみ判別し、API・手動審査・実験的な補完を休止します。','先にこの PC で start.cmd を実行してください。','テスト','準備完了','先にサービスを起動してください'],
 ko:['한자어 판별','엔진 설정 사용','브라우저 오프라인','PC 로컬 서비스','사전이 필요합니다. 한자어 후보만 판별하며 API, 수동 검토 및 실험적 보완은 중단됩니다.','이 PC에서 start.cmd를 먼저 실행하세요.','테스트','준비 완료','서비스를 먼저 시작하세요']
};
const labels=()=>texts[document.documentElement.lang]||texts.en;
let last;
const lastLabel={'zh-CN':'上次推理','zh-TW':'上次推論',en:'Last run',ja:'前回の推論',ko:'최근 추론'};
function sync(){
 const [title,off,local,pc,hint,extra,test]=labels();
 document.querySelector('#hanjaWsdTitle').textContent=title;
 field.options[0].textContent=off;
 field.options[1].textContent=local+' · WebGPU / CPU';
 field.options[2].textContent=local+' · CPU';
 field.options[3].textContent=pc+' · CUDA / CPU';
 help.textContent=field.value==='off'?'':hint+(field.value==='cuda'?' '+extra:'');
 if(last?.backend===field.value&&last.device)
  help.textContent+=' '+(lastLabel[document.documentElement.lang]||lastLabel.en)+' · '+last.device;
 help.hidden=!help.textContent;
 check.hidden=field.value!=='cuda';check.textContent=test;
 document.querySelector('#maskDictionarySenses').disabled=field.value!=='off';
}
new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
field.addEventListener('change',async()=>{
 field.disabled=true;
 try{await chrome.storage.local.set({hanjaWsdBackend:field.value});sync();}
 catch(e){help.hidden=false;help.textContent=e.message;}
 finally{field.disabled=false;}
});
check.addEventListener('click',async()=>{
 check.disabled=true;
 try{
  const r=await fetch('http://127.0.0.1:18791/health',{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(3000)});
  const info=await r.json();
  if(!r.ok||info.model!=='run6')throw Error();
  check.textContent=labels()[7]+' · '+info.device;
 }catch{check.textContent=labels()[8];}
 finally{check.disabled=false;}
});
chrome.storage.local.get('hanjaWsdBackend').then(({hanjaWsdBackend})=>{
 field.value=['browser','cpu','cuda'].includes(hanjaWsdBackend)?hanjaWsdBackend:'off';
 sync();field.disabled=false;
});

chrome.storage.session?.get('hanjaWsdLast').then(r=>{last=r.hanjaWsdLast;sync();}).catch(()=>{});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==='session'&&changes.hanjaWsdLast){last=changes.hanjaWsdLast.newValue;sync();}
});
