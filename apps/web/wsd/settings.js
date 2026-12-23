// The same setting in the popup and in the Web-only options page.
const texts={
 'zh-CN':['启用内置汉字词消歧模型','仅标汉字词，需导入词典。优先使用 GPU，不可用时自动切换到 CPU。','需要复核的词若无法判定，保留韩文。外来语不标注。','上次推理'],
 'zh-TW':['啟用內建漢字詞消歧模型','僅標漢字詞，需匯入詞典。優先使用 GPU，無法使用時自動切換至 CPU。','需要複核的詞若無法判定，保留韓文。不標註外來語。','上次推論'],
 en:['Use built-in Hanja disambiguation','Hanja only. Import a dictionary. Uses GPU with automatic CPU fallback.','Unresolved reviews keep the original Korean. Loanwords are skipped.','Last run'],
 ja:['内蔵の漢字語判別モデルを使う','漢字語のみ。辞書の取り込みが必要です。GPU が使えない場合は自動で CPU に切り替えます。','再確認できない語はハングルのまま残し、外来語は対象外とします。','前回の推論'],
 ko:['내장 한자어 판별 모델 사용','한자어 전용입니다. 사전을 가져오세요. GPU를 사용할 수 없으면 자동으로 CPU로 전환됩니다.','검토가 필요한 단어를 판별하지 못하면 한글로 유지합니다. 외래어는 제외합니다.','최근 추론']
};
const profiles=document.querySelector('#profileHeading')?.closest('section');
const panel=document.createElement(profiles?'section':'div');
panel.id='hanjaWsdPanel';
panel.className=profiles?'profile-panel':'';
const label=document.createElement('label');
label.className=profiles?'inline':'choice';
const field=document.createElement('input');
field.type='checkbox';
field.disabled=true;
field.id='hanjaWsdEnabled';
field.setAttribute('aria-describedby','hanjaWsdHelp');
const title=document.createElement('span');
const help=document.createElement('p');
help.id='hanjaWsdHelp';
help.className=profiles?'profile-note':'setting-hint';
label.append(field,title);
panel.append(label,help);
(profiles||document.querySelector('#annotationAppearancePanel')).before(panel);
const style=document.createElement('style');
style.textContent=`
 html[data-hanja-wsd] section#hanjaWsdPanel ~ *,
 html[data-hanja-wsd] #maskDictionarySensesRow,
 html[data-hanja-wsd] label:has(#loanwordMode),
 html[data-hanja-wsd] label:has(#loanwordDisplay),
 html[data-hanja-wsd] #loanwordDisplay,
 html[data-hanja-wsd] [for="loanwordDisplay"],
 html[data-hanja-wsd] .wsd-llm-only {display:none!important}
 #hanjaWsdPanel label {font-weight:600}
 #hanjaWsdPanel p {margin-bottom:0}
`;
document.head.append(style);
if(profiles){
 // Hide only incompatible controls. Keep review scope and local filters editable.
 for(const id of ['enableModelReview','experimentalHanja','experimentalLoanword','smartSegmentation',
   'manualModelReview','retryInvalidDictionaryChoices','discardInvalidReviewResults',
   'batchContextTier','matchManualOutputBudget','apiOutputTokenLimit','manualOutputTokenLimit']){
  const input=document.getElementById(id);
  input.closest('label').classList.add('wsd-llm-only');
  document.getElementById(input.getAttribute('aria-describedby'))?.classList.add('wsd-llm-only');
 }
 document.querySelector('#hanjaReadingCheckRow').classList.add('wsd-llm-only');
}
let last;
function sync(){
 const [name,description,review,device]=texts[document.documentElement.lang]||texts.en;
 document.documentElement.toggleAttribute('data-hanja-wsd',field.checked);
 title.textContent=name;
 help.hidden=!profiles&&!field.checked;
 help.textContent=description+(field.checked?' '+review:'');
 if(field.checked&&last?.backend==='browser'&&last.device)help.textContent+=' '+device+' · '+last.device;
}
function load(value){
 // Older explicit WebGPU, CPU and desktop selections all migrate to automatic.
 field.checked=['browser','cpu','cuda'].includes(value);
 sync();
}
field.addEventListener('change',async()=>{
 field.disabled=true;
 sync();
 try{await chrome.storage.local.set({hanjaWsdBackend:field.checked?'browser':'off'});}
 catch(e){field.checked=!field.checked;sync();help.hidden=false;help.textContent=e.message;}
 finally{field.disabled=false;}
});
new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==='local'&&changes.hanjaWsdBackend)load(changes.hanjaWsdBackend.newValue);
 if(area==='session'&&changes.hanjaWsdLast){last=changes.hanjaWsdLast.newValue;sync();}
});
chrome.storage.session?.get('hanjaWsdLast').then(r=>{last=r.hanjaWsdLast;sync();}).catch(()=>{});
chrome.storage.local.get('hanjaWsdBackend').then(state=>{load(state.hanjaWsdBackend);field.disabled=false;});
