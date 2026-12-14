import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normalizeAnnotationAppearance,applyAnnotationAppearance} from '../annotation-appearance.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('defaults match Furigana Maker; range validation and zero opacity',()=>{
 assert.deepEqual(normalizeAnnotationAppearance(),{size:75,opacity:100,experimentalUnderline:'always',hangulDisplay:'always',loanwordDisplay:'always'});
 assert.deepEqual(normalizeAnnotationAppearance({size:400,opacity:0}),{size:150,opacity:0,experimentalUnderline:'always',hangulDisplay:'always',loanwordDisplay:'always'});
 assert.deepEqual(normalizeAnnotationAppearance({size:'bad',opacity:Infinity}),{size:75,opacity:100,experimentalUnderline:'always',hangulDisplay:'always',loanwordDisplay:'always'});
 const values={},attributes={};applyAnnotationAppearance({style:{setProperty:(k,v)=>values[k]=v},setAttribute:(k,v)=>attributes[k]=v},{size:65,opacity:40,experimentalUnderline:'hover'});
 assert.equal(attributes['data-kra-experimental-underline'],'hover');
 assert.deepEqual(values,{'--kra-annotation-size':'65%','--kra-annotation-opacity':'0.4'});
});
test('CSS applies only to extension ruby annotation, not body or native ruby',()=>{
 assert.match(read('content.css'),/ruby\.kra-ruby > rt\.kra-annotation\s*\{[\s\S]*?font-size: var\(--kra-annotation-size, 75%\)/);
 assert.match(read('content.css'),/opacity: var\(--kra-annotation-opacity, 1\)/);
});
test('appearance is sent to current and new frames independent of popup UI settings',()=>{
 const worker=read('service-worker.js'),content=read('content.js');
 assert.match(worker,/changes\[APPEARANCE_KEY\]/);
 assert.match(worker,/floatingBallPosition, annotationAppearance/);
 assert.match(content,/Object\.hasOwn\(settings,'annotationAppearance'\)/);
 assert.match(read('popup.html'),/annotationAppearancePreview/);
 assert.match(read('popup.html'),/src="annotation-appearance-settings\.js"/);
 assert.doesNotMatch(read('options.html'),/annotationAppearancePreview|annotation-appearance-settings\.js/);
 assert.match(read('popup.css'),/\.annotation-appearance-preview rt/);
});

test('experimental dotted line is appearance only, with default, hover and never modes',()=>{
 for(const value of ['always','hover','never'])assert.equal(normalizeAnnotationAppearance({experimentalUnderline:value}).experimentalUnderline,value);
 assert.equal(normalizeAnnotationAppearance({experimentalUnderline:'invalid'}).experimentalUnderline,'always');
 const css=read('content.css'),preview=read('popup.css'),html=read('popup.html'),content=read('content.js');
 assert.ok(css.includes('html[data-kra-experimental-underline="hover"] ruby.kra-ruby[data-kra-source="model-unverified"]:not(:hover)'));
 assert.ok(css.includes('html[data-kra-experimental-underline="never"] ruby.kra-ruby[data-kra-source="model-unverified"]'));
 assert.ok(preview.includes('ruby[data-kra-source="model-unverified"]:not(:hover)'));
 assert.match(css,/ruby\.kra-ruby\[data-kra-source="model-unverified"\]\s*\{[^}]*text-decoration-skip-ink:none\s*!important/);
 assert.match(preview,/ruby\[data-kra-source="model-unverified"\]\s*\{[^}]*text-decoration-skip-ink:none/);
 assert.ok(content.includes("setAttribute('data-kra-experimental-underline'"));
 assert.ok(content.includes("ruby.title='模型提供的词源，尚未经词典核实'"));
 for(const value of ['always','hover','never'])assert.ok(html.includes('value="'+value+'" data-appearance-i18n="'+value+'"'));
});

test('Hangul readings have three independent persisted appearance modes',()=>{
 for(const hangulDisplay of ['always','hover','never']){
  const a=normalizeAnnotationAppearance({hangulDisplay,experimentalUnderline:'never',opacity:40});
  assert.equal(a.hangulDisplay,hangulDisplay);
  assert.equal(a.experimentalUnderline,'never');
  const attrs={};
  applyAnnotationAppearance({style:{setProperty(){}},setAttribute:(k,v)=>attrs[k]=v},a);
  assert.equal(attrs['data-kra-hangul-display'],hangulDisplay);
 }
 assert.equal(normalizeAnnotationAppearance({hangulDisplay:'invalid'}).hangulDisplay,'always');
 const css=read('content.css'),content=read('content.js'),html=read('popup.html'),settings=read('annotation-appearance-settings.js');
 assert.match(css,/data-kra-hangul-display="never"[^\n]+data-kra-type="hanja"/);
 assert.match(css,/data-kra-hangul-display="hover"[^\n]+data-kra-reading-hovered/);
 assert.match(css,/data-kra-reading-tapped/);
 assert.match(css,/data-kra-hangul-display="hover"[^\n]+rt\.kra-annotation\s*\{\s*display: none !important;/);
 assert.match(css,/data-kra-reading-tapped[^\n]+rt\.kra-annotation\s*\{\s*display: revert !important;/);
 assert.match(content,/readingContains\(readingRects,x,y\)/);
 assert.match(content,/clearReadingInteraction\(\);/);
 assert.match(read("popup.css"),/data-kra-hangul-display="hover"[^\n]+rt \{display:none!important/);
 assert.match(content,/setAttribute\('data-kra-hangul-display',display\)/);
 assert.match(content,/pointercancel/);
 assert.match(content,/gesture\.moved/);
 assert.match(content,/ruby===tappedReading\?null:ruby/);
 assert.match(html,/id="hangulDisplay"/);
 assert.match(settings,/hangulDisplay:hangul\.value/);
});

test('loanword origin visibility is stored independently and leaves ruby text order intact',()=>{
 for(const loanwordDisplay of ['always','hover','never']){
  const value=normalizeAnnotationAppearance({loanwordDisplay,hangulDisplay:'never'});
  assert.equal(value.loanwordDisplay,loanwordDisplay);
  assert.equal(value.hangulDisplay,'never');
  const attrs={};
  applyAnnotationAppearance({style:{setProperty(){}},setAttribute:(k,v)=>attrs[k]=v},value);
  assert.equal(attrs['data-kra-loanword-display'],loanwordDisplay);
 }
 assert.equal(normalizeAnnotationAppearance({loanwordDisplay:'bad'}).loanwordDisplay,'always');
 const html=read('popup.html'), css=read('content.css'), settings=read('annotation-appearance-settings.js');
 assert.match(html,/id="loanwordDisplay"/);
 assert.match(html,/data-kra-type="loanword"[^>]*>커피<rt>coffee<\/rt>/);
 assert.match(settings,/loanwordDisplay:loanword\.value/);
 assert.match(css,/data-kra-loanword-display="never"[^\n]+data-kra-type="loanword"/);
 assert.match(css,/data-kra-loanword-display="hover"[^\n]+data-kra-reading-tapped/);
 assert.match(css,/data-kra-loanword-display="hover"[^\n]+rt\.kra-annotation\s*\{\s*display: none !important;/);
});
