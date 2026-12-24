// The same setting in the popup and in the Web-only options page.
const texts={
 'zh-CN':['启用内置词源消歧模型','支持词典汉字词、外来语和混合词。优先使用 GPU，不可用时自动切换到 CPU。','单个或多个候选均可复核；判断不确定时保留韩文，不生成词典外词源。','上次推理'],
 'zh-TW':['啟用內建詞源消歧模型','支援詞典漢字詞、外來語和混合詞。優先使用 GPU，無法使用時自動切換至 CPU。','單個或多個候選均可複核；判斷不確定時保留韓文，不產生詞典外詞源。','上次推論'],
 en:['Use built-in origin disambiguation','Reviews dictionary Hanja, loanwords and mixed origins. Uses GPU with automatic CPU fallback.','Reviews single or multiple candidates; keeps Korean if uncertain. Does not invent origins.','Last run'],
 ja:['内蔵の語源判別モデルを使う','辞書にある漢字語・外来語・混種語に対応。GPU が使えない場合は自動で CPU に切り替えます。','単一候補も複数候補も確認し、不確かな場合はハングルのまま残します。辞書外の語源は生成しません。','前回の推論'],
 ko:['내장 어원 판별 모델 사용','사전의 한자어, 외래어, 혼종어를 검토합니다. GPU를 사용할 수 없으면 자동으로 CPU로 전환됩니다.','후보가 하나이거나 여러 개일 때 검토하며 불확실하면 한글로 유지합니다. 사전에 없는 어원을 생성하지 않습니다.','최근 추론']
};
const scopeText={
 'zh-CN':['全部候选交给内置模型审核','单个或多个词典候选均可审核；不确定时保留原文。两项都关闭时，允许直接应用本地已确定的标注。'],
 'zh-TW':['全部候選交給內建模型審核','單個或多個詞典候選均可審核；不確定時保留原文。兩項都關閉時，允許直接套用本地已確定的標註。'],
 en:['Review all candidates with the built-in model','Single and multiple dictionary candidates can be reviewed. Uncertain choices stay in Korean. Turn both options off to apply confirmed dictionary entries directly.'],
 ja:['すべての候補を内蔵モデルで確認','単一候補も複数候補も確認します。不確かな語はそのまま残します。両方オフで辞書の確定結果を直接使用します。'],
 ko:['내장 모델로 모든 후보 검토','단일 후보와 복수 후보를 검토합니다. 불확실하면 한글로 둡니다. 두 항목을 모두 끄면 사전에서 확정된 주석을 바로 적용합니다.']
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
 html[data-hanja-wsd] #reviewLocalConversionsHint,
 html[data-hanja-wsd] #reviewAllHint,
 html[data-hanja-wsd] [data-engine-i18n="reviewAll"],
 html:not([data-hanja-wsd]) .wsd-only,
 html[data-hanja-wsd] .wsd-llm-only {display:none!important}
 #hanjaWsdPanel label {font-weight:600}
 #hanjaWsdPanel p {margin-bottom:0}
`;
document.head.append(style);
const allLabel=document.createElement('span'),scopeHint=document.createElement('p');
if(profiles){
 allLabel.className='wsd-only';
 scopeHint.className='profile-note wsd-only';
 scopeHint.id='wsdScopeHint';
 document.querySelector('#reviewAllCandidates').closest('label').append(allLabel);
 document.querySelector('#reviewAllHint').after(scopeHint);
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
 if(profiles){
  [allLabel.textContent,scopeHint.textContent]=scopeText[document.documentElement.lang]||scopeText.en;
  for(const [id,old] of [['reviewLocalConversions','reviewLocalConversionsHint'],['reviewAllCandidates','reviewAllHint']])
   document.getElementById(id).setAttribute('aria-describedby',field.checked?scopeHint.id:old);
 }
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
