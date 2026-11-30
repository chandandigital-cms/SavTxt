(function(){
"use strict";

/* The vault API from preload.js. Notes are encrypted and written to disk by
   the main process; this page never touches files, keys or the network. */
var V=window.vault;

var MAX_HL=180000;
var LS_PREFS='savtxt_prefs';

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

var editor=$('pb-editor');
var toast=$('pb-toast');

/* =========================================================
   Toast
   ========================================================= */
function say(msg){
  toast.textContent=msg;
  toast.classList.add('show');
  clearTimeout(toast._t);
  toast._t=setTimeout(function(){ toast.classList.remove('show'); },2800);
}

/* =========================================================
   Preferences: look and feel only, nothing private,
   so plain localStorage is fine here
   ========================================================= */
var defaults={theme:'device',size:'14',spell:true,tab:true,wrap:false,autolock:'5',hideFolders:false,hideNotes:false};
var prefs={};
(function loadPrefs(){
  var saved=null;
  try{ saved=JSON.parse(localStorage.getItem(LS_PREFS)||'null'); }catch(e){}
  for(var k in defaults){ prefs[k]=(saved && saved.hasOwnProperty(k)) ? saved[k] : defaults[k]; }
})();
function savePrefs(){ try{ localStorage.setItem(LS_PREFS,JSON.stringify(prefs)); }catch(e){} }

var mq=window.matchMedia('(prefers-color-scheme: dark)');
function applyPrefs(){
  var dark = prefs.theme==='dark' || (prefs.theme==='device' && mq.matches);
  document.documentElement.setAttribute('data-theme', dark?'dark':'light');
  var segT=document.querySelectorAll('#seg-theme button');
  for(var i=0;i<segT.length;i++){
    segT[i].classList.toggle('active', segT[i].getAttribute('data-theme')===prefs.theme);
  }
  editor.style.fontSize=prefs.size+'px';
  editor.spellcheck=!!prefs.spell;
  $('pb-rich').spellcheck=!!prefs.spell;
  $('pref-size').value=prefs.size;
  $('pref-spell').checked=!!prefs.spell;
  $('pref-tab').checked=!!prefs.tab;
  $('pref-wrap').checked=!!prefs.wrap;
  $('pref-lock').value=String(prefs.autolock);
  document.body.classList.toggle('hide-folders',!!prefs.hideFolders);
  document.body.classList.toggle('hide-notes',!!prefs.hideNotes);
  $('nav-folders').setAttribute('aria-pressed',String(!prefs.hideFolders));
  $('nav-notes').setAttribute('aria-pressed',String(!prefs.hideNotes));
}
/* the folder and note panes can be hidden to give the note the whole window */
function showPanes(folders,notes){
  prefs.hideFolders=!folders;
  prefs.hideNotes=!notes;
  savePrefs();
  applyPrefs();
}
$('nav-folders').addEventListener('click',function(){ showPanes(!!prefs.hideFolders,!prefs.hideNotes); });
$('nav-notes').addEventListener('click',function(){ showPanes(!prefs.hideFolders,!!prefs.hideNotes); });
mq.addEventListener('change',applyPrefs);

/* =========================================================
   Counters and statistics
   ========================================================= */
function wordCount(t){
  var s=t.trim();
  return s ? s.split(/\s+/).length : 0;
}
function humanSize(n){
  if(n<1024) return n+' B';
  if(n<1048576) return (n/1024).toFixed(1)+' KB';
  return (n/1048576).toFixed(2)+' MB';
}
function updateCount(){
  if(edMode==='rich'){ updateRichCount(); return; }
  var t=editor.value;
  var lines=t.split('\n').length;
  var w=wordCount(t);
  $('pb-count').textContent = t.length+(t.length===1?' character, ':' characters, ')+w+(w===1?' word, ':' words, ')+lines+(lines===1?' line':' lines');
}
function onEditorInput(){
  scheduleSave();
  updateCount();
}
editor.addEventListener('input',onEditorInput);

function openStats(){
  var t=(edMode==='rich') ? htmlToText(getRichHtml()) : editor.value;
  var w=wordCount(t);
  $('st-words').textContent=w;
  $('st-chars').textContent=t.length;
  $('st-lines').textContent=t.split('\n').length;
  $('st-sent').textContent=(t.match(/[.!?\u0964]+/g)||[]).length;
  $('st-read').textContent=Math.max(1,Math.ceil(w/200))+' min';
  $('st-size').textContent=humanSize(new TextEncoder().encode(t).length);
  openModal('m-stats');
}

/* =========================================================
   Modals and the tools menu
   ========================================================= */
function openModal(id){ $(id).classList.add('open'); }
function closeModal(id){ $(id).classList.remove('open'); }

Array.prototype.forEach.call(document.querySelectorAll('.pb-x'),function(btn){
  btn.addEventListener('click',function(){ closeModal(btn.getAttribute('data-close')); });
});
Array.prototype.forEach.call(document.querySelectorAll('.pb-ov'),function(ov){
  ov.addEventListener('click',function(e){ if(e.target===ov) ov.classList.remove('open'); });
});

var ddTools=$('dd-tools');
$('nav-tools').addEventListener('click',function(e){
  e.stopPropagation();
  ddTools.classList.toggle('open');
});
document.addEventListener('click',function(){ ddTools.classList.remove('open'); closeBlockFmt(); });

$('mi-import').addEventListener('click',function(){ $('imp-file').click(); });
$('mi-pass').addEventListener('click',function(){ openModal('m-pass'); setTimeout(function(){ $('pw-old').focus(); },60); });
$('mi-reveal').addEventListener('click',function(){ V.reveal(); });
$('mi-prefs').addEventListener('click',function(){ openModal('m-prefs'); });
$('mi-stats').addEventListener('click',openStats);
$('mi-keys').addEventListener('click',function(){ openModal('m-keys'); });
$('mi-about').addEventListener('click',function(){ openModal('m-about'); });

/* =========================================================
   Preference controls
   ========================================================= */
Array.prototype.forEach.call(document.querySelectorAll('#seg-theme button'),function(b){
  b.addEventListener('click',function(){ prefs.theme=b.getAttribute('data-theme'); savePrefs(); applyPrefs(); });
});
$('nav-theme').addEventListener('click',function(){
  var dark=document.documentElement.getAttribute('data-theme')==='dark';
  prefs.theme=dark?'light':'dark';
  savePrefs(); applyPrefs();
});
$('pref-size').addEventListener('change',function(){ prefs.size=this.value; savePrefs(); applyPrefs(); });
$('pref-spell').addEventListener('change',function(){ prefs.spell=this.checked; savePrefs(); applyPrefs(); });
$('pref-tab').addEventListener('change',function(){ prefs.tab=this.checked; savePrefs(); applyPrefs(); });
$('pref-wrap').addEventListener('change',function(){ prefs.wrap=this.checked; savePrefs(); applyPrefs(); if(reading) paintRead(); });
$('pref-lock').addEventListener('change',function(){ prefs.autolock=this.value; savePrefs(); });
$('pref-reset').addEventListener('click',function(){
  for(var k in defaults){ prefs[k]=defaults[k]; }
  savePrefs(); applyPrefs(); say('Preferences reset');
});

/* tab key */
editor.addEventListener('keydown',function(e){
  if(e.key==='Tab' && prefs.tab && !e.shiftKey){
    e.preventDefault();
    var s=editor.selectionStart, en=editor.selectionEnd;
    editor.value=editor.value.substring(0,s)+'\t'+editor.value.substring(en);
    editor.selectionStart=editor.selectionEnd=s+1;
    onEditorInput();
  }
});


/* =========================================================
   Downloads
   ========================================================= */
function stamp(){
  var d=new Date(), p=function(n){ return (n<10?'0':'')+n; };
  return ''+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());
}
function safeName(t){
  var s=(t||'paste').replace(/[^a-zA-Z0-9ঀ-৿ _-]/g,'').trim().replace(/\s+/g,'-');
  return (s||'paste').slice(0,40);
}
function downloadAs(text,name,mime){
  var blob=new Blob([text],{type:mime||'text/plain;charset=utf-8'});
  var a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); },400);
}
function download(text,name){
  var blob=new Blob([text],{type:'text/plain;charset=utf-8'});
  var a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); },400);
}
function copyText(text,msg){
  if(!text){ say('Nothing to copy'); return; }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){ say(msg||'Copied'); }, function(){ legacyCopy(text,msg); });
  } else { legacyCopy(text,msg); }
}
function legacyCopy(text,msg){
  var ta=document.createElement('textarea');
  ta.value=text;
  ta.style.position='fixed';
  ta.style.opacity='0';
  document.body.appendChild(ta);
  ta.select();
  try{ document.execCommand('copy'); say(msg||'Copied'); }catch(e){ say('Copy failed, select the text and copy manually'); }
  ta.remove();
}


/* =========================================================
   ARTICLE MODE

   A small rich text editor for writing blog posts. Headings,
   links and lists are shown as they will look, pasting from
   Word or Google Docs is cleaned up, and copying carries the
   formatting into WordPress, Blogger or Google Docs.
   ========================================================= */

var edMode='text';

var rich=$('pb-rich');
var htmlBox=$('pb-html');

/* ---------- HTML cleaning ---------- */
var ALLOWED={
  p:[],br:[],h1:[],h2:[],h3:[],h4:[],h5:[],h6:[],
  ul:[],ol:[],li:[],blockquote:[],pre:[],code:[],
  strong:[],em:[],u:[],s:[],sup:[],sub:[],hr:[],
  a:['href','title','target','rel'],
  img:['src','alt','title','width','height'],
  table:[],thead:[],tbody:[],tfoot:[],tr:[],
  th:['colspan','rowspan'],td:['colspan','rowspan'],
  figure:[],figcaption:[]
};
var RENAME={b:'strong',i:'em',div:'p',strike:'s',del:'s',ins:'u',mark:'strong',
            big:'strong',small:'em',section:'p',article:'p',dd:'p',dt:'h4'};
var UNWRAP={span:1,font:1,center:1,main:1,header:1,footer:1,nav:1,aside:1,
            html:1,body:1,head:1,form:1,label:1,fieldset:1,dl:1,tt:1,abbr:1,
            'o:p':1,'w:sdt':1};
var DROPTAG={script:1,style:1,link:1,meta:1,title:1,iframe:1,object:1,embed:1,
             video:1,audio:1,noscript:1,svg:1,canvas:1,input:1,button:1,
             select:1,textarea:1,base:1,applet:1};

var COLOR_OK=/^(?:#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]{1,40}\)|[a-zA-Z]{3,20})$/;
function safeColor(v){
  v=String(v||'').trim().replace(/;$/,'');
  if(!v || v.length>40) return '';
  return COLOR_OK.test(v) ? v : '';
}
function colorStyleOf(node){
  var st=node.getAttribute('style')||'', out='';
  var m=/(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(st);
  var fg=m?safeColor(m[1]):'';
  if(!fg && node.nodeName.toLowerCase()==='font') fg=safeColor(node.getAttribute('color'));
  var m2=/(?:^|;)\s*background-color\s*:\s*([^;]+)/i.exec(st);
  var bg=m2?safeColor(m2[1]):'';
  if(fg) out+='color:'+fg+';';
  if(bg) out+='background-color:'+bg+';';
  return out;
}

function safeUrl(u){
  u=String(u||'').trim();
  if(/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(u)) return true;
  return /^(https?:\/\/|mailto:|tel:|#|\/|\.\/|\.\.\/)/i.test(u);
}

function sanitizeHtml(html){
  var doc;
  try{
    doc=new DOMParser().parseFromString('<div id="stx-root">'+String(html||'')+'</div>','text/html');
  }catch(e){ return esc(String(html||'')); }
  var src=doc.getElementById('stx-root');
  if(!src) return '';
  var out=doc.createElement('div');
  sanWalk(src,out,doc);
  sanTidy(out);
  return out.innerHTML;
}

var BLOCKSET={p:1,div:1,h1:1,h2:1,h3:1,h4:1,h5:1,h6:1,ul:1,ol:1,li:1,
              table:1,tr:1,td:1,th:1,blockquote:1,pre:1,hr:1,figure:1};
function hasBlockInside(node){
  var all=node.getElementsByTagName('*'), i;
  for(i=0;i<all.length;i++){
    if(BLOCKSET[all[i].nodeName.toLowerCase()]===1) return true;
  }
  return false;
}

function sanWalk(src,dest,doc){
  var kids=src.childNodes, i;
  for(i=0;i<kids.length;i++){
    var node=kids[i];
    if(node.nodeType===3){ dest.appendChild(doc.createTextNode(node.nodeValue)); continue; }
    if(node.nodeType!==1) continue;
    var tag=node.nodeName.toLowerCase();
    if(DROPTAG[tag]) continue;

    /* Google Docs wraps everything in a fake bold tag, and Word nests
       inline tags around whole blocks. Unwrap those instead of keeping them. */
    if(/^(b|strong|i|em|u|s|font|span)$/.test(tag)){
      var st=(node.getAttribute('style')||'').replace(/\s/g,'').toLowerCase();
      var idAttr=node.getAttribute('id')||'';
      if(hasBlockInside(node)
         || st.indexOf('font-weight:normal')>-1
         || idAttr.indexOf('docs-internal-guid')===0){
        sanWalk(node,dest,doc);
        continue;
      }
    }

    /* a span or font that only carries a colour is kept, so text colour
       and highlight survive a save, a share and a copy into WordPress */
    if(tag==='span'||tag==='font'){
      var cst=colorStyleOf(node);
      if(cst){
        var sp=doc.createElement('span');
        sp.setAttribute('style',cst);
        sanWalk(node,sp,doc);
        dest.appendChild(sp);
      } else {
        sanWalk(node,dest,doc);
      }
      continue;
    }

    if(RENAME[tag]) tag=RENAME[tag];
    if(UNWRAP[tag] || !ALLOWED.hasOwnProperty(tag)){ sanWalk(node,dest,doc); continue; }

    /* a wrapper div turned into a p must not swallow other blocks */
    if(tag==='p' && hasBlockInside(node)){
      sanWalk(node,dest,doc);
      continue;
    }
    /* a link with no usable address keeps its words but loses the tag */
    if(tag==='a' && !safeUrl(node.getAttribute('href')||'')){ sanWalk(node,dest,doc); continue; }
    /* an image with no usable source is dropped */
    if(tag==='img' && !safeUrl(node.getAttribute('src')||'')) continue;

    var el=doc.createElement(tag);
    var allow=ALLOWED[tag], a;
    for(a=0;a<allow.length;a++){
      var name=allow[a];
      var val=node.getAttribute(name);
      if(val===null||val==='') continue;
      if((name==='href'||name==='src') && !safeUrl(val)) continue;
      if(name==='target' && val!=='_blank') continue;
      el.setAttribute(name,val);
    }
    if(tag==='a' && el.getAttribute('target')==='_blank') el.setAttribute('rel','noopener');
    sanWalk(node,el,doc);
    dest.appendChild(el);
  }
}

function sanTidy(root){
  /* Google Docs puts a paragraph inside every list item, which doubles the spacing */
  var lis=root.querySelectorAll('li'), i;
  for(i=0;i<lis.length;i++){
    var only=lis[i].children;
    if(only.length===1 && only[0].nodeName.toLowerCase()==='p'){
      var p=only[0];
      while(p.firstChild){ lis[i].insertBefore(p.firstChild,p); }
      lis[i].removeChild(p);
    }
  }
  var els=root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,strong,em,u,s,code,a');
  for(i=els.length-1;i>=0;i--){
    var el=els[i];
    var hasText=el.textContent.replace(/[\s ]+/g,'')!=='';
    var hasThing=el.querySelector('img,hr,br,table');
    if(!hasText && !hasThing && el.parentNode) el.parentNode.removeChild(el);
  }
}

/* ---------- conversions ---------- */
function textToHtml(t){
  var blocks=String(t||'').replace(/\r\n?/g,'\n').split(/\n{2,}/);
  var out='',i;
  for(i=0;i<blocks.length;i++){
    var b=blocks[i].replace(/\s+$/,'');
    if(!b.trim()) continue;
    out+='<p>'+esc(b).replace(/\n/g,'<br>')+'</p>';
  }
  return out||'<p><br></p>';
}

function inlineText(node){
  var out='',kids=node.childNodes,i;
  for(i=0;i<kids.length;i++){
    var k=kids[i];
    if(k.nodeType===3){ out+=k.nodeValue.replace(/\s+/g,' '); continue; }
    if(k.nodeType!==1) continue;
    var tag=k.nodeName.toLowerCase();
    if(tag==='br'){ out+='\n'; continue; }
    if(tag==='a'){
      var href=k.getAttribute('href')||'';
      var txt=inlineText(k);
      out+= href ? (txt+' ('+href+')') : txt;
      continue;
    }
    if(tag==='img'){ out+='[image: '+(k.getAttribute('alt')||k.getAttribute('src')||'')+']'; continue; }
    out+=inlineText(k);
  }
  return out;
}

function htmlToText(html){
  var box=document.createElement('div');
  box.innerHTML=sanitizeHtml(html);
  var lines=[];
  function block(node,prefix){
    var tag=node.nodeName.toLowerCase();
    if(tag==='ul'||tag==='ol'){
      var items=node.children,j;
      for(j=0;j<items.length;j++){
        if(items[j].nodeName.toLowerCase()!=='li') continue;
        var mark=(tag==='ol')?((j+1)+'. '):'- ';
        lines.push(mark+inlineText(items[j]).trim());
      }
      lines.push('');
      return;
    }
    if(tag==='hr'){ lines.push('---',''); return; }
    if(tag==='table'){
      var rows=node.querySelectorAll('tr'),r;
      for(r=0;r<rows.length;r++){
        var cells=rows[r].children,c,parts=[];
        for(c=0;c<cells.length;c++){ parts.push(inlineText(cells[c]).trim()); }
        lines.push(parts.join(' | '));
      }
      lines.push('');
      return;
    }
    var txt=inlineText(node).replace(/[ \t]+/g,' ').trim();
    if(!txt) return;
    if(tag==='blockquote') txt='> '+txt;
    lines.push(txt,'');
  }
  var kids=box.children,i;
  for(i=0;i<kids.length;i++){ block(kids[i],''); }
  if(!kids.length) lines.push(box.textContent.trim());
  return lines.join('\n').replace(/\n{3,}/g,'\n\n').trim();
}

/* ---------- rich content in and out ---------- */
function getRichHtml(){
  if(document.body.classList.contains('html-src')) return sanitizeHtml(htmlBox.value);
  return sanitizeHtml(rich.innerHTML);
}
function setRichHtml(html){
  rich.innerHTML=sanitizeHtml(html);
  onRichInput();
}

function prettyHtml(h){
  var b='p|h1|h2|h3|h4|h5|h6|ul|ol|li|blockquote|pre|hr|table|thead|tbody|tr|th|td|figure|figcaption';
  return String(h||'')
    .replace(new RegExp('(<(?:'+b+')(?:\\s[^>]*)?>)','g'),'\n$1')
    .replace(new RegExp('(</(?:'+b+')>)','g'),'$1\n')
    .replace(/\n{2,}/g,'\n')
    .replace(/^\n/,'')
    .replace(/\n$/,'');
}

/* ---------- counts, outline, keyword density ---------- */
function onRichInput(){
  scheduleSave();
  updateRichCount();
}

function richWordCount(){
  var t=(rich.innerText||rich.textContent||'').replace(/ /g,' ');
  var s=t.trim();
  return s ? s.split(/\s+/).length : 0;
}

function updateRichCount(){
  var w=richWordCount();
  var h1=rich.querySelectorAll('h1').length;
  var h2=rich.querySelectorAll('h2').length;
  var h3=rich.querySelectorAll('h3').length;
  var links=rich.querySelectorAll('a[href]').length;
  var imgs=rich.querySelectorAll('img').length;
  var bits=[w+(w===1?' word':' words'),'H1 '+h1,'H2 '+h2,'H3 '+h3,'Links '+links];
  if(imgs) bits.push('Images '+imgs);
  $('pb-count').textContent=bits.join('  ·  ');
  updateDensity();
}

function updateDensity(){
  var kw=$('seo-kw').value.trim();
  var out=$('seo-out');
  if(!kw){
    out.textContent='Type a keyword to see how often it is used.';
    return;
  }
  var text=(rich.innerText||rich.textContent||'').replace(/ /g,' ');
  var total=richWordCount();
  if(!total){ out.textContent='Nothing written yet.'; return; }
  var needle=kw.toLowerCase();
  var hay=text.toLowerCase();
  var count=0, from=0, at;
  while((at=hay.indexOf(needle,from))!==-1){ count++; from=at+needle.length; }
  var kwWords=kw.split(/\s+/).length;
  var pct=(count*kwWords/total)*100;
  var band=(pct>=0.8 && pct<=2) ? 'good' : 'bad';
  var note=(pct<0.8)?' (below 0.8%)':((pct>2)?' (above 2%)':' (inside 0.8 to 2%)');
  out.innerHTML='Used <span class="val">'+count+'</span> times in '+total+' words, density <span class="'+band+'">'+pct.toFixed(2)+'%</span>'+esc(note);
}
$('seo-kw').addEventListener('input',updateDensity);

function buildOutline(){
  var src=rich;
  var hs=src.querySelectorAll('h1,h2,h3,h4,h5,h6');
  var counts={h1:0,h2:0,h3:0,h4:0};
  var rows=[],i;
  for(i=0;i<hs.length;i++){
    var lv=hs[i].nodeName.toLowerCase();
    if(counts[lv]!==undefined) counts[lv]++;
    var txt=hs[i].textContent.trim();
    rows.push('<li class="d'+lv.charAt(1)+'"><span class="lv">'+lv.toUpperCase()+'</span>'+esc(txt||'(empty heading)')+'</li>');
  }
  $('ol-list').innerHTML=rows.length?rows.join(''):'<li>No headings yet.</li>';
  var notes=[];
  if(counts.h1!==1) notes.push('H1 count is '+counts.h1+', it should be exactly 1.');
  if(counts.h2<8||counts.h2>12) notes.push('H2 count is '+counts.h2+', the usual target is 8 to 12.');
  $('ol-summary').textContent='H1 '+counts.h1+', H2 '+counts.h2+', H3 '+counts.h3+', H4 '+counts.h4+'.'+(notes.length?'  '+notes.join(' '):'  Heading structure looks fine.');
}
$('mi-outline').addEventListener('click',function(){ buildOutline(); openModal('m-outline'); });

/* ---------- toolbar ---------- */
function exec(cmd,val){
  rich.focus();
  try{ document.execCommand(cmd,false,val||null); }catch(e){}
  onRichInput();
  syncToolbar();
}
function currentBlock(){
  var s=window.getSelection();
  if(!s.rangeCount) return '';
  var node=s.anchorNode;
  while(node && node!==rich){
    if(node.nodeType===1){
      var t=node.nodeName.toLowerCase();
      if(/^(p|h1|h2|h3|h4|h5|h6|blockquote|pre|li)$/.test(t)) return t;
    }
    node=node.parentNode;
  }
  return '';
}
var BF_LABEL={p:'Paragraph',h1:'Heading 1',h2:'Heading 2',h3:'Heading 3',h4:'Heading 4',h5:'Heading 5',h6:'Heading 6'};
function updateBlockFmt(blk){
  var key = BF_LABEL[blk] ? blk : 'p';
  $('blockfmt-label').textContent=BF_LABEL[key];
  $('blockfmt-btn').classList.toggle('on', key!=='p');
  var items=$('blockfmt-menu').querySelectorAll('.pb-bf-item'),k;
  for(k=0;k<items.length;k++){
    items[k].classList.toggle('on', items[k].getAttribute('data-block')===key);
  }
}
function openBlockFmt(){
  $('blockfmt-dd').classList.add('open');
  $('blockfmt-btn').setAttribute('aria-expanded','true');
}
function closeBlockFmt(){
  $('blockfmt-dd').classList.remove('open');
  $('blockfmt-btn').setAttribute('aria-expanded','false');
}
function toggleBlockFmt(){
  if($('blockfmt-dd').classList.contains('open')) closeBlockFmt();
  else openBlockFmt();
}

function syncToolbar(){
  if(edMode!=='rich') return;
  $('table-toolbar').classList.toggle('on', !!cellAt());
  var blk=currentBlock();
  updateBlockFmt(blk);
  var btns=$('rich-toolbar').querySelectorAll('.pb-rb[data-block]'),i;
  for(i=0;i<btns.length;i++){
    btns[i].classList.toggle('on', btns[i].getAttribute('data-block')===blk);
  }
  var cmds=$('rich-toolbar').querySelectorAll('[data-cmd]'),j;
  for(j=0;j<cmds.length;j++){
    var c=cmds[j].getAttribute('data-cmd');
    var on=false;
    try{ on=document.queryCommandState(c); }catch(e){}
    cmds[j].classList.toggle('on',on);
  }
}

(function wireToolbar(){
  var tb=$('rich-toolbar');
  tb.addEventListener('mousedown',function(e){
    var b=e.target.closest ? e.target.closest('.pb-rb, .pb-bf-btn, .pb-bf-item') : null;
    if(b) e.preventDefault();
  });
  tb.addEventListener('click',function(e){
    var item=e.target.closest ? e.target.closest('.pb-bf-item') : null;
    if(item){
      exec('formatBlock','<'+item.getAttribute('data-block')+'>');
      closeBlockFmt();
      return;
    }
    var toggleBtn=e.target.closest ? e.target.closest('.pb-bf-btn') : null;
    if(toggleBtn){
      e.stopPropagation();
      toggleBlockFmt();
      return;
    }
    if(!e.target.closest || !e.target.closest('#blockfmt-dd')) closeBlockFmt();
    var b=e.target.closest ? e.target.closest('.pb-rb') : null;
    if(!b) return;
    var block=b.getAttribute('data-block');
    var cmd=b.getAttribute('data-cmd');
    if(block) exec('formatBlock','<'+block+'>');
    else if(cmd) exec(cmd);
  });
})();

$('rb-hr').addEventListener('click',function(){ exec('insertHorizontalRule'); });
$('rb-clean').addEventListener('click',function(){
  exec('removeFormat');
  exec('formatBlock','<p>');
});
$('rb-html').addEventListener('click',function(){
  var body=document.body;
  if(body.classList.contains('html-src')){
    rich.innerHTML=sanitizeHtml(htmlBox.value);
    body.classList.remove('html-src');
    $('rb-html').classList.remove('on');
    onRichInput();
    say('Article view, back from the HTML source');
  } else {
    htmlBox.value=prettyHtml(sanitizeHtml(rich.innerHTML));
    body.classList.add('html-src');
    $('rb-html').classList.add('on');
    $('table-toolbar').classList.remove('on');
    htmlBox.focus();
    say('HTML source, you are editing raw code. Press the same button to go back.');
  }
});
htmlBox.addEventListener('input',scheduleSave);

/* ---------- link dialog ---------- */
var savedRange=null;
function saveSel(){
  var s=window.getSelection();
  savedRange=(s.rangeCount && rich.contains(s.anchorNode)) ? s.getRangeAt(0).cloneRange() : null;
}
function focusRichEnd(){
  rich.focus();
  var s=window.getSelection();
  if(!s.rangeCount || !rich.contains(s.anchorNode)){
    var r=document.createRange();
    r.selectNodeContents(rich);
    r.collapse(false);
    s.removeAllRanges();
    s.addRange(r);
  }
}
function restoreSel(){
  rich.focus();
  if(savedRange){
    var s=window.getSelection();
    s.removeAllRanges();
    s.addRange(savedRange);
  } else {
    focusRichEnd();
  }
}
function openLinkDialog(){
  if(edMode!=='rich'){ say('Switch to Article mode to add links'); return; }
  saveSel();
  var sel=window.getSelection();
  var txt=savedRange?String(savedRange).trim():'';
  var existing='';
  if(savedRange){
    var node=sel.anchorNode;
    while(node && node!==rich){
      if(node.nodeType===1 && node.nodeName.toLowerCase()==='a'){
        existing=node.getAttribute('href')||'';
        if(!txt) txt=node.textContent;
        break;
      }
      node=node.parentNode;
    }
  }
  $('lk-text').value=txt;
  $('lk-url').value=existing;
  $('lk-blank').checked=false;
  openModal('m-link');
  setTimeout(function(){ ($('lk-url').value?$('lk-text'):$('lk-url')).focus(); },80);
}
$('rb-link').addEventListener('click',openLinkDialog);
$('lk-cancel').addEventListener('click',function(){ closeModal('m-link'); restoreSel(); });
$('lk-save').addEventListener('click',function(){
  var url=$('lk-url').value.trim();
  var text=$('lk-text').value.trim();
  if(!url){ say('Enter a web address'); $('lk-url').focus(); return; }
  if(!/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(url)) url='https://'+url;
  if(!safeUrl(url)){ say('That web address is not allowed'); return; }
  closeModal('m-link');
  restoreSel();
  var blank=$('lk-blank').checked;
  var attrs=' href="'+esc(url)+'"'+(blank?' target="_blank" rel="noopener"':'');
  var label=text||url;
  document.execCommand('insertHTML',false,'<a'+attrs+'>'+esc(label)+'</a>&nbsp;');
  onRichInput();
  say('Link added');
});
$('lk-url').addEventListener('keydown',function(e){ if(e.key==='Enter') $('lk-save').click(); });
$('lk-text').addEventListener('keydown',function(e){ if(e.key==='Enter') $('lk-save').click(); });

/* ---------- paste cleaning ---------- */
rich.addEventListener('paste',function(e){
  var dt=e.clipboardData||window.clipboardData;
  if(!dt) return;
  e.preventDefault();
  var html=dt.getData('text/html');
  var out;
  if(html && html.replace(/\s/g,'')){
    out=sanitizeHtml(html);
  } else {
    out=textToHtml(dt.getData('text/plain'));
  }
  if(!out){ return; }
  try{ document.execCommand('insertHTML',false,out); }
  catch(err){ document.execCommand('insertText',false,dt.getData('text/plain')); }
  onRichInput();
  syncToolbar();
});

rich.addEventListener('input',onRichInput);
rich.addEventListener('keyup',syncToolbar);
rich.addEventListener('mouseup',syncToolbar);
rich.addEventListener('focus',syncToolbar);
rich.addEventListener('blur',saveSel);

/* ---------- copy with formatting ---------- */
function copyRich(html,msg){
  var clean=sanitizeHtml(html);
  var plain=htmlToText(clean);
  if(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write){
    try{
      var item=new ClipboardItem({
        'text/html': new Blob([clean],{type:'text/html'}),
        'text/plain': new Blob([plain],{type:'text/plain'})
      });
      navigator.clipboard.write([item]).then(function(){ say(msg||'Copied with formatting'); }, function(){ copyRichFallback(clean,msg); });
      return;
    }catch(e){}
  }
  copyRichFallback(clean,msg);
}
function copyRichFallback(clean,msg){
  var holder=document.createElement('div');
  holder.setAttribute('contenteditable','true');
  holder.innerHTML=clean;
  holder.style.position='fixed';
  holder.style.left='-9999px';
  holder.style.top='0';
  holder.style.whiteSpace='normal';
  document.body.appendChild(holder);
  var range=document.createRange();
  range.selectNodeContents(holder);
  var sel=window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  var ok=false;
  try{ ok=document.execCommand('copy'); }catch(e){}
  sel.removeAllRanges();
  holder.remove();
  say(ok ? (msg||'Copied with formatting') : 'Copy failed, select the text and copy manually');
}

/* ---------- mode switching ---------- */
function applyMode(){
  document.body.classList.toggle('mode-rich', edMode==='rich');
  if(edMode!=='rich') document.body.classList.remove('html-src');
  var btns=$('ed-modes').querySelectorAll('button'),i;
  for(i=0;i<btns.length;i++){
    btns[i].classList.toggle('active', btns[i].getAttribute('data-mode')===edMode);
  }
  if(edMode!=='rich') $('table-toolbar').classList.remove('on');
  updateCount();
}

function switchMode(to){
  if(to===edMode) return;
  if(to==='rich'){
    var t=editor.value;
    if(t.trim()){
      var cur=(rich.innerText||rich.textContent||'').trim();
      if(!cur || confirm('Bring the text across into Article mode?')){
        setRichHtml(textToHtml(t));
      }
    }
    edMode='rich';
    applyMode();
    setTimeout(function(){ rich.focus(); },40);
    say('Article view, what you see is how the post will look');
  } else {
    var html=getRichHtml();
    if((rich.innerText||rich.textContent||'').trim()){
      if(!confirm('Switch to plain Text mode? Headings, links and bold will be written out as plain text.')) return;
      editor.value=htmlToText(html);
      onEditorInput();
    }
    document.body.classList.remove('html-src');
    edMode='text';
    applyMode();
    say('Text mode, plain text only, nothing is formatted');
  }
  scheduleSave();
}

(function wireModes(){
  var btns=$('ed-modes').querySelectorAll('button'),i;
  for(i=0;i<btns.length;i++){
    (function(b){
      b.addEventListener('click',function(){ switchMode(b.getAttribute('data-mode')); });
    })(btns[i]);
  }
})();


/* ---------- text colour and highlight ---------- */
var FORE_COLORS=['#1f2937','#000000','#c62a20','#b45309','#12783f','#0f766e',
                 '#1273bd','#6d28d9','#be185d','#586170','#8a3800','#ffffff'];
var BACK_COLORS=['#fff3a3','#ffd9d6','#d6f5e0','#d9ecff','#ece0ff','#ffe6f2',
                 '#f1f0e9','#e2e8f0','#fde68a','#bbf7d0','#bfdbfe','#fbcfe8'];

function buildSwatches(box,list,kind){
  var html='',i;
  for(i=0;i<list.length;i++){
    html+='<button class="pb-swatch" type="button" data-kind="'+kind+'" data-color="'+list[i]+
          '" style="background:'+list[i]+'" title="'+list[i]+'" aria-label="Colour '+list[i]+'"></button>';
  }
  box.innerHTML=html;
}

function applyColor(kind,color){
  if(edMode!=='rich'){ say('Switch to Article mode first'); return; }
  restoreSel();
  try{ document.execCommand('styleWithCSS',false,true); }catch(e){}
  try{ document.execCommand(kind==='fore'?'foreColor':'hiliteColor',false,color); }
  catch(e){
    try{ document.execCommand('backColor',false,color); }catch(e2){}
  }
  try{ document.execCommand('styleWithCSS',false,false); }catch(e){}
  saveSel();
  onRichInput();
  say(kind==='fore'?'Text colour applied':'Highlight applied');
}

function clearColor(){
  if(edMode!=='rich') return;
  restoreSel();
  var sel=window.getSelection();
  if(!sel.rangeCount){ say('Select the words first'); return; }
  var range=sel.getRangeAt(0);
  var spans=rich.querySelectorAll('span[style]'), i, sp, hit=0;
  for(i=spans.length-1;i>=0;i--){
    sp=spans[i];
    var touches=false;
    try{ touches=range.intersectsNode(sp); }catch(e){ touches=true; }
    if(!touches) continue;
    sp.style.color='';
    sp.style.backgroundColor='';
    hit++;
    if(!sp.getAttribute('style')){
      while(sp.firstChild){ sp.parentNode.insertBefore(sp.firstChild,sp); }
      sp.parentNode.removeChild(sp);
    }
  }
  saveSel();
  onRichInput();
  say(hit?'Colour removed':'No coloured text in the selection');
}

function openColorDialog(){
  if(edMode!=='rich'){ say('Switch to Article mode to colour text'); return; }
  saveSel();
  openModal('m-color');
}
$('rb-color').addEventListener('click',openColorDialog);
$('col-done').addEventListener('click',function(){ closeModal('m-color'); restoreSel(); });
$('col-clear').addEventListener('click',clearColor);
$('col-fore-go').addEventListener('click',function(){ applyColor('fore',$('col-fore').value); });
$('col-back-go').addEventListener('click',function(){ applyColor('back',$('col-back').value); });

(function wireSwatches(){
  buildSwatches($('sw-fore'),FORE_COLORS,'fore');
  buildSwatches($('sw-back'),BACK_COLORS,'back');
  function handler(e){
    var b=e.target.closest ? e.target.closest('.pb-swatch') : null;
    if(!b) return;
    applyColor(b.getAttribute('data-kind'), b.getAttribute('data-color'));
  }
  $('sw-fore').addEventListener('click',handler);
  $('sw-back').addEventListener('click',handler);
})();

/* ---------- tables ---------- */
function cellAt(){
  var s=window.getSelection();
  if(!s.rangeCount) return null;
  var node=s.anchorNode;
  while(node && node!==rich){
    if(node.nodeType===1 && /^(td|th)$/.test(node.nodeName.toLowerCase())) return node;
    node=node.parentNode;
  }
  return null;
}
function tableOf(cell){
  var node=cell;
  while(node && node!==rich){
    if(node.nodeType===1 && node.nodeName.toLowerCase()==='table') return node;
    node=node.parentNode;
  }
  return null;
}
function newCell(tag){
  var c=document.createElement(tag||'td');
  c.appendChild(document.createElement('br'));
  return c;
}
function caretInto(cell){
  if(!cell) return;
  var r=document.createRange();
  r.selectNodeContents(cell);
  r.collapse(true);
  var s=window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
  rich.focus();
}

function buildTable(rows,cols,header){
  var h='<table>';
  var r,c;
  if(header){
    h+='<thead><tr>';
    for(c=0;c<cols;c++){ h+='<th>Heading '+(c+1)+'</th>'; }
    h+='</tr></thead>';
    rows=Math.max(1,rows-1);
  }
  h+='<tbody>';
  for(r=0;r<rows;r++){
    h+='<tr>';
    for(c=0;c<cols;c++){ h+='<td><br></td>'; }
    h+='</tr>';
  }
  h+='</tbody></table><p><br></p>';
  return h;
}

$('rb-table').addEventListener('click',function(){
  if(edMode!=='rich'){ say('Switch to Article mode to insert a table'); return; }
  saveSel();
  openModal('m-table');
});
$('tb-cancel').addEventListener('click',function(){ closeModal('m-table'); restoreSel(); });
$('tb-go').addEventListener('click',function(){
  var rows=parseInt($('tb-rows').value,10)||3;
  var cols=parseInt($('tb-cols').value,10)||3;
  var header=$('tb-head').checked;
  closeModal('m-table');
  restoreSel();
  try{ document.execCommand('insertHTML',false,buildTable(rows,cols,header)); }
  catch(e){ say('Could not insert the table'); return; }
  onRichInput();
  syncToolbar();
  say('Table inserted. Click a cell to see the table buttons.');
});

function tableAction(what){
  var cell=cellAt();
  if(!cell){ say('Click inside a table cell first'); return; }
  var table=tableOf(cell);
  if(!table) return;
  var row=cell.parentNode;
  var idx=cell.cellIndex;
  var i,r,nc;

  if(what==='rowAbove'||what==='rowBelow'){
    var tr=document.createElement('tr');
    for(i=0;i<row.children.length;i++){ tr.appendChild(newCell('td')); }
    row.parentNode.insertBefore(tr, what==='rowBelow' ? row.nextSibling : row);
    caretInto(tr.children[Math.min(idx,tr.children.length-1)]);
  }
  else if(what==='colLeft'||what==='colRight'){
    var at=idx+(what==='colRight'?1:0);
    for(r=0;r<table.rows.length;r++){
      var tr2=table.rows[r];
      var ref=tr2.children[at]||null;
      var tag=(tr2.children[Math.min(idx,tr2.children.length-1)]||{}).nodeName;
      nc=newCell(tag && tag.toLowerCase()==='th' ? 'th' : 'td');
      if(tag && tag.toLowerCase()==='th') nc.textContent='Heading';
      tr2.insertBefore(nc,ref);
    }
    caretInto(row.children[at]);
  }
  else if(what==='delRow'){
    if(table.rows.length<=1){ table.parentNode.removeChild(table); say('Table removed'); }
    else {
      var next=row.nextElementSibling||row.previousElementSibling;
      row.parentNode.removeChild(row);
      if(next) caretInto(next.children[Math.min(idx,next.children.length-1)]);
    }
  }
  else if(what==='delCol'){
    if(row.children.length<=1){ table.parentNode.removeChild(table); say('Table removed'); }
    else {
      for(r=0;r<table.rows.length;r++){
        var cc=table.rows[r].children[idx];
        if(cc) cc.parentNode.removeChild(cc);
      }
      var keep=row.children[Math.min(idx,row.children.length-1)];
      caretInto(keep);
    }
  }
  else if(what==='delTable'){
    if(!confirm('Delete this whole table?')) return;
    table.parentNode.removeChild(table);
    say('Table deleted');
  }
  else if(what==='header'){
    var first=table.rows[0];
    if(!first) return;
    var isHead=first.children[0] && first.children[0].nodeName.toLowerCase()==='th';
    var want=isHead?'td':'th';
    for(i=first.children.length-1;i>=0;i--){
      var old=first.children[i];
      var made=document.createElement(want);
      while(old.firstChild){ made.appendChild(old.firstChild); }
      if(!made.textContent.trim() && want==='th') made.textContent='Heading '+(i+1);
      if(!made.firstChild) made.appendChild(document.createElement('br'));
      old.parentNode.replaceChild(made,old);
    }
    say(isHead?'Header row turned off':'Header row turned on');
  }
  onRichInput();
  syncToolbar();
}

(function wireTableToolbar(){
  var tb=$('table-toolbar');
  tb.addEventListener('mousedown',function(e){
    var b=e.target.closest ? e.target.closest('.pb-rb') : null;
    if(b) e.preventDefault();
  });
  tb.addEventListener('click',function(e){
    var b=e.target.closest ? e.target.closest('.pb-rb') : null;
    if(!b) return;
    tableAction(b.getAttribute('data-tbl'));
  });
})();

/* ---------- password reveal ---------- */
(function wireEyes(){
  var eyes=document.querySelectorAll('.pb-eye'), i;
  for(i=0;i<eyes.length;i++){
    (function(btn){
      btn.addEventListener('click',function(){
        var input=$(btn.getAttribute('data-eye'));
        if(!input) return;
        var show=input.type==='password';
        input.type=show?'text':'password';
        btn.classList.toggle('shown',show);
        btn.setAttribute('aria-label', show?'Hide the password':'Show the password');
        input.focus();
      });
    })(eyes[i]);
  }
})();

try{
  if(document.execCommand) document.execCommand('defaultParagraphSeparator',false,'p');
}catch(e){}

/* =========================================================
   SYNTAX HIGHLIGHTING

   Built in on purpose, so it needs no network request.
   ========================================================= */
var HL_C_LINE   = '//[^\\n]*';
var HL_C_BLOCK  = '/\\*[\\s\\S]*?\\*/';
var HL_HASH     = '#[^\\n]*';
var HL_STR_D    = '"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"';
var HL_STR_S    = "'(?:\\\\[\\s\\S]|[^'\\\\\\n])*'";
var HL_STR_BT   = '`(?:\\\\[\\s\\S]|[^`\\\\])*`';
var HL_NUM      = '\\b(?:0[xX][0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b';
var HL_FN       = '\\b[A-Za-z_$][\\w$]*(?=\\s*\\()';

function kw(words){ return '\\b(?:'+words.trim().split(/\s+/).join('|')+')\\b'; }

/* a C like language: comments, strings, numbers, keywords, function names */
function clike(words, literals){
  var r=[
    {c:'com', p:HL_C_BLOCK},
    {c:'com', p:HL_C_LINE},
    {c:'str', p:HL_STR_D},
    {c:'str', p:HL_STR_S},
    {c:'kw',  p:kw(words)}
  ];
  if(literals) r.push({c:'lit', p:kw(literals)});
  r.push({c:'num', p:HL_NUM});
  r.push({c:'fn',  p:HL_FN});
  return r;
}

var HL_DEFS={

javascript:[
  {c:'com', p:HL_C_BLOCK},
  {c:'com', p:HL_C_LINE},
  {c:'str', p:HL_STR_BT},
  {c:'str', p:HL_STR_D},
  {c:'str', p:HL_STR_S},
  {c:'kw',  p:kw('const let var function return if else for while do break continue new class extends super this typeof instanceof in of delete void switch case default try catch finally throw async await yield import export from as static get set')},
  {c:'lit', p:kw('true false null undefined NaN Infinity')},
  {c:'num', p:HL_NUM},
  {c:'fn',  p:HL_FN}
],

typescript:[
  {c:'com', p:HL_C_BLOCK},
  {c:'com', p:HL_C_LINE},
  {c:'str', p:HL_STR_BT},
  {c:'str', p:HL_STR_D},
  {c:'str', p:HL_STR_S},
  {c:'kw',  p:kw('const let var function return if else for while do break continue new class extends implements interface type enum namespace declare readonly public private protected abstract super this typeof instanceof in of delete void switch case default try catch finally throw async await yield import export from as static get set keyof')},
  {c:'lit', p:kw('true false null undefined any string number boolean unknown never void')},
  {c:'num', p:HL_NUM},
  {c:'fn',  p:HL_FN}
],

json:[
  {c:'attr', p:'"(?:\\\\.|[^"\\\\])*"(?=\\s*:)'},
  {c:'str',  p:HL_STR_D},
  {c:'lit',  p:kw('true false null')},
  {c:'num',  p:'-?'+HL_NUM}
],

xml:[
  {c:'com',  p:'<!--[\\s\\S]*?-->'},
  {c:'com',  p:'<!\\[CDATA\\[[\\s\\S]*?\\]\\]>'},
  {c:'meta', p:'<!DOCTYPE[^>]*>'},
  {c:'meta', p:'<\\?[\\s\\S]*?\\?>'},
  {c:'tag',  p:'</?[A-Za-z][\\w:.-]*'},
  {c:'tag',  p:'/?>'},
  {c:'attr', p:'[A-Za-z_:][\\w:.-]*(?=\\s*=)'},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S}
],

css:[
  {c:'com',  p:HL_C_BLOCK},
  {c:'num',  p:'#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\\b'},
  {c:'kw',   p:'@[\\w-]+'},
  {c:'var',  p:'--[A-Za-z_][\\w-]*'},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S},
  {c:'sel',  p:'[.#][A-Za-z_][\\w-]*'},
  {c:'attr', p:'\\b[-a-zA-Z]+(?=\\s*:)'},
  {c:'num',  p:'\\b\\d+(?:\\.\\d+)?(?:px|em|rem|%|vh|vw|vmin|vmax|fr|ch|ex|pt|pc|cm|mm|in|deg|turn|s|ms)?\\b'},
  {c:'fn',   p:'\\b[a-z-]+(?=\\()'}
],

php:[
  {c:'meta', p:'<\\?(?:php|=)?|\\?>'},
  {c:'com',  p:HL_C_BLOCK},
  {c:'com',  p:HL_C_LINE},
  {c:'com',  p:HL_HASH},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S},
  {c:'var',  p:'\\$[A-Za-z_]\\w*'},
  {c:'kw',   p:kw('abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield')},
  {c:'lit',  p:kw('true false null TRUE FALSE NULL')},
  {c:'num',  p:HL_NUM},
  {c:'fn',   p:HL_FN}
],

python:[
  {c:'str', p:'(?:[rRbBuUfF]{0,2})"""[\\s\\S]*?"""'},
  {c:'str', p:"(?:[rRbBuUfF]{0,2})'''[\\s\\S]*?'''"},
  {c:'com', p:HL_HASH},
  {c:'str', p:'(?:[rRbBuUfF]{0,2})'+HL_STR_D},
  {c:'str', p:'(?:[rRbBuUfF]{0,2})'+HL_STR_S},
  {c:'meta',p:'@[A-Za-z_][\\w.]*'},
  {c:'kw',  p:kw('def class return if elif else for while break continue pass import from as with try except finally raise lambda global nonlocal assert yield del in is not and or async await match case')},
  {c:'lit', p:kw('True False None self')},
  {c:'num', p:HL_NUM},
  {c:'fn',  p:HL_FN}
],

sql:{ flags:'i', rules:[
  {c:'com', p:'--[^\\n]*'},
  {c:'com', p:HL_C_BLOCK},
  {c:'str', p:"'(?:''|[^'])*'"},
  {c:'kw',  p:kw('select from where insert into values update set delete create alter drop table view index primary key foreign references constraint not null unique default auto_increment join inner left right outer full on group by order having limit offset union all distinct as and or in like between exists case when then else end asc desc count sum avg min max database use begin commit rollback transaction if temporary procedure function trigger returns declare cursor with')},
  {c:'lit', p:kw('true false null')},
  {c:'num', p:HL_NUM},
  {c:'fn',  p:HL_FN}
]},

bash:[
  {c:'meta', p:'^#![^\\n]*'},
  {c:'com',  p:HL_HASH},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S},
  {c:'var',  p:'\\$\\{[^}]*\\}|\\$[A-Za-z_]\\w*|\\$[0-9@*#?$!]'},
  {c:'kw',   p:kw('if then else elif fi for while until do done case esac function in return exit break continue local export source alias unset shift eval exec trap read echo printf cd sudo apt npm git')},
  {c:'num',  p:HL_NUM}
],

markdown:{ flags:'m', rules:[
  {c:'kw',  p:'^#{1,6}[^\\n]*'},
  {c:'str', p:'```[\\s\\S]*?```'},
  {c:'str', p:'`[^`\\n]+`'},
  {c:'fn',  p:'\\[[^\\]\\n]*\\]\\([^)\\n]*\\)'},
  {c:'com', p:'^>[^\\n]*'},
  {c:'lit', p:'\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__'},
  {c:'sel', p:'^\\s*(?:[-*+]|\\d+\\.)\\s'},
  {c:'attr',p:'^(?:---|\\*\\*\\*|___)\\s*$'}
]},

yaml:{ flags:'m', rules:[
  {c:'com',  p:HL_HASH},
  {c:'attr', p:'^\\s*[-\\w.$ ]+(?=\\s*:)'},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S},
  {c:'lit',  p:kw('true false yes no null on off')},
  {c:'num',  p:HL_NUM},
  {c:'sel',  p:'^\\s*-\\s'}
]},

ini:{ flags:'m', rules:[
  {c:'com',  p:'[;#][^\\n]*'},
  {c:'sel',  p:'^\\s*\\[[^\\]\\n]*\\]'},
  {c:'attr', p:'^\\s*[\\w.-]+(?=\\s*=)'},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S},
  {c:'lit',  p:kw('true false yes no on off')},
  {c:'num',  p:HL_NUM}
]},

diff:{ flags:'m', rules:[
  {c:'meta', p:'^@@[^\\n]*'},
  {c:'com',  p:'^(?:diff|index|---|\\+\\+\\+)[^\\n]*'},
  {c:'add',  p:'^\\+[^\\n]*'},
  {c:'del',  p:'^-[^\\n]*'}
]},

nginx:{ flags:'m', rules:[
  {c:'com',  p:HL_HASH},
  {c:'str',  p:HL_STR_D},
  {c:'str',  p:HL_STR_S},
  {c:'var',  p:'\\$[A-Za-z_]\\w*'},
  {c:'kw',   p:kw('server location listen server_name root index try_files proxy_pass include upstream rewrite return error_page access_log error_log gzip ssl_certificate ssl_certificate_key add_header expires fastcgi_pass client_max_body_size')},
  {c:'num',  p:HL_NUM}
]},

makefile:{ flags:'m', rules:[
  {c:'com',  p:HL_HASH},
  {c:'sel',  p:'^[A-Za-z_][\\w.-]*(?=\\s*:(?!=))'},
  {c:'var',  p:'\\$[({][^)}\\n]*[)}]|\\$[@%<?^+*]'},
  {c:'str',  p:HL_STR_D},
  {c:'kw',   p:kw('ifeq ifneq ifdef ifndef else endif include define endef export unexport')}
]}

};

/* C like family */
HL_DEFS.c        = clike('auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include define ifdef ifndef endif pragma','NULL true false');
HL_DEFS.cpp      = clike('alignas auto bool break case catch char class const constexpr continue default delete do double else enum explicit export extern float for friend goto if inline int long mutable namespace new noexcept operator private protected public return short signed sizeof static struct switch template this throw try typedef typename union unsigned using virtual void volatile while include define','nullptr true false NULL');
HL_DEFS.csharp   = clike('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern finally fixed float for foreach get goto if implicit in int interface internal is lock long namespace new object operator out override params private protected public readonly ref return sbyte sealed set short sizeof stackalloc static string struct switch this throw try typeof uint ulong unchecked unsafe ushort using var virtual void volatile while async await','true false null');
HL_DEFS.java     = clike('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record sealed','true false null');
HL_DEFS.go       = clike('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var','true false nil iota');
HL_DEFS.rust     = clike('as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while','true false None Some Ok Err');
HL_DEFS.kotlin   = clike('as break by catch class companion const constructor continue do else enum extends false final finally for fun get if import in infix init interface internal is lateinit object open operator override package private protected public return sealed set super suspend this throw try typealias val var when while','true false null');
HL_DEFS.swift    = clike('associatedtype break case catch class continue default defer deinit do else enum extension fallthrough for func guard if import in init inout internal let open operator private protocol public repeat return self static struct subscript super switch throw throws try typealias var where while','true false nil');
HL_DEFS.objectivec = clike('auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while interface implementation protocol property synthesize end selector import','nil YES NO NULL self super');
HL_DEFS.lua      = clike('and break do else elseif end for function goto if in local not or repeat return then until while','true false nil');
HL_DEFS.ruby     = clike('alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require attr_accessor puts','true false nil');
HL_DEFS.perl     = clike('and cmp continue do else elsif eq exit for foreach ge gt if last le lt my ne next no not or our package redo ref require return sub then unless until use wantarray while print','undef');
HL_DEFS.r        = clike('if else repeat while function for next break in library require return','TRUE FALSE NULL NA Inf NaN');
HL_DEFS.scss     = HL_DEFS.css;
HL_DEFS.less     = HL_DEFS.css;

/* compiled regex cache */
var HL_CACHE={};
function hlCompile(lang){
  if(HL_CACHE[lang]!==undefined) return HL_CACHE[lang];
  var def=HL_DEFS[lang];
  if(!def){ HL_CACHE[lang]=null; return null; }
  var rules = def.rules || def;
  var flags = 'g' + (def.flags || '');
  if(flags.indexOf('m')===-1) flags+='m';
  var parts=[], cls=[], i;
  for(i=0;i<rules.length;i++){ parts.push('('+rules[i].p+')'); cls.push(rules[i].c); }
  var out;
  try{ out={re:new RegExp(parts.join('|'),flags), cls:cls}; }
  catch(e){ out=null; }
  HL_CACHE[lang]=out;
  return out;
}

function hlDetect(code){
  var head=code.slice(0,1200);
  if(/<\?php|<\?=/.test(head)) return 'php';
  if(/^\s*#!.*\b(?:bash|sh|zsh|ksh)\b/.test(head)) return 'bash';
  if(/^\s*(?:diff --git|@@ [-+]|Index: )/m.test(head)) return 'diff';
  if(/^\s*<(?:!--|!DOCTYPE|\?xml|\/?[a-z][\w:-]*[\s/>])/i.test(head)) return 'xml';
  if(/^\s*[{[][\s\S]*?"[^"\n]*"\s*:/.test(head)) return 'json';
  if(/^\s*\[[\w.$ -]+\]\s*$/m.test(head) && /^\s*[\w.-]+\s*=/m.test(head)) return 'ini';
  if(/\b(?:SELECT\s+[\w*(]|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b|CREATE\s+TABLE\b|ALTER\s+TABLE\b)/i.test(head)) return 'sql';
  if(/[.#@]?[\w-][^{}\n]*\{[^{}]*[a-z-]+\s*:[^{}]*[;}]/.test(head)) return 'css';
  if(/^\s*(?:def |class \w+[(:]|import \w|from \w[\w.]* import)/m.test(head)) return 'python';
  if(/\b(?:public|private|protected)\s+(?:static\s+)?(?:class|void|int|String)\b|\bSystem\.out\b/.test(head)) return 'java';
  if(/^\s*(?:package|func|import)\s|:=/m.test(head) && /\bfunc\b/.test(head)) return 'go';
  if(/\b(?:function\s|const\s+\w|let\s+\w|var\s+\w|=>|require\(|console\.|document\.|window\.)/.test(head)) return 'javascript';
  if(!/[;{}]/.test(head) && (head.match(/^[\w.-]+\s*:(?:\s|$)/mg)||[]).length>=2) return 'yaml';
  if(/^#{1,6}\s+\S/m.test(head) || /\]\(https?:/.test(head) || /^```/m.test(head)) return 'markdown';
  if(/^\s*[-*+]\s+\S/m.test(head)) return 'markdown';
  return null;
}

function hlHighlight(code, lang){
  if(lang==='plaintext') return esc(code);
  if(!lang || lang==='auto') lang=hlDetect(code);
  var c=lang?hlCompile(lang):null;
  if(!c) return esc(code);
  var re=c.re, cls=c.cls;
  re.lastIndex=0;
  var out='', last=0, m, i, guard=0;
  while((m=re.exec(code))!==null){
    if(guard++ > 60000) break;
    if(m[0]===''){ re.lastIndex++; continue; }
    if(m.index>last) out+=esc(code.slice(last,m.index));
    for(i=1;i<m.length;i++){
      if(m[i]!==undefined){ out+='<span class="hl-'+cls[i-1]+'">'+esc(m[i])+'</span>'; break; }
    }
    last=m.index+m[0].length;
    re.lastIndex=last;
  }
  out+=esc(code.slice(last));
  return out;
}



/* =========================================================
   NOTEBOOK

   Notes and folders live encrypted in the vault on this PC.
   Everything below works on the decrypted copy in memory,
   and locking reloads the page, which wipes that copy.
   ========================================================= */
var state={folders:[],notes:{},view:'all',current:null,q:'',unlocked:false};
var dirty=false, saveTimer=null, loading=false, reading=false;

var ICON={
  all:'<svg viewBox="0 0 24 24"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h10"/></svg>',
  folder:'<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  trash:'<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  pencil:'<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  x:'<svg viewBox="0 0 24 24"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>',
  pin:'<svg viewBox="0 0 24 24" aria-label="Pinned"><path d="M12 17v5"/><path d="M9 3h6l-1 7 4 3v2H6v-2l4-3z"/></svg>'
};
function hhmm(ms){
  var d=new Date(ms), p=function(x){ return (x<10?'0':'')+x; };
  return p(d.getHours())+':'+p(d.getMinutes());
}
function savedAt(ms){ return 'Saved '+hhmm(ms)+' · encrypted'; }
var ERR={
  WRONG_PASSWORD:'Wrong password.',
  WEAK_PASSWORD:'Use at least 8 characters.',
  LOCKED:'The vault is locked.',
  VAULT_EXISTS:'A vault already exists on this PC.',
  DENIED:'Not allowed.',
  NO_SIGNATURE:'There is no .sig file next to that installer, so it cannot be checked. Nothing was installed.',
  BAD_SIGNATURE:'That installer is not signed with your update key, or it was changed. Nothing was installed.',
  NOT_NEWER:'That update is not newer than the version you have.',
  NO_UPDATE:'Choose an update first.',
  BAD_BACKUP:'That file is not a SavTxt backup, or it is damaged. Nothing was restored.',
  BACKUP_CORRUPT:'This backup failed its integrity check, so it was changed or damaged. Nothing was restored.',
  BACKUP_TOO_NEW:'This backup was made by a newer SavTxt. Update SavTxt first.',
  BACKUP_TOO_LARGE:'That file is larger than 1 GB, which is not a SavTxt backup.',
  BAD_HEADER:'This backup has invalid encryption settings. Nothing was restored.',
  NO_BACKUP:'Choose a backup first.',
  BUSY:'A backup or restore is still running.'
};
function cancelled(e){ return /CANCELLED/.test(String(e && e.message || e)); }
function plural(n,word){ return n+' '+word+(n===1?'':'s'); }
function errText(e){
  var m=String((e && e.message) || e);
  var k=/[A-Z]+_[A-Z_]+|DENIED|LOCKED/.exec(m);
  return (k && ERR[k[0]]) || m;
}
function uid(){
  var b=crypto.getRandomValues(new Uint8Array(16)), s='';
  for(var i=0;i<b.length;i++){ s+=(b[i]<16?'0':'')+b[i].toString(16); }
  return s;
}
function fmtDate(ms){
  try{ return new Date(ms).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}); }
  catch(e){ return String(new Date(ms)); }
}
function cur(){ return state.current ? (state.notes[state.current]||null) : null; }
function setStatus(t){ $('nt-status').textContent=t; }
function allNotes(){ return Object.keys(state.notes).map(function(k){ return state.notes[k]; }); }
function liveNotes(){ return allNotes().filter(function(n){ return !n.trashed; }); }
function folderById(id){
  for(var i=0;i<state.folders.length;i++){ if(state.folders[i].id===id) return state.folders[i]; }
  return null;
}
/* folders as a flat list in tree order, each with its depth */
function folderRows(){
  var out=[];
  (function walk(parent,depth){
    state.folders.filter(function(f){ return f.parent===parent; })
      .sort(function(a,b){ return a.name.localeCompare(b.name); })
      .forEach(function(f){ out.push({f:f,depth:depth}); walk(f.id,depth+1); });
  })('',0);
  return out;
}
function viewFolder(){ return folderById(state.view) ? state.view : ''; }

/* ---------- saving ---------- */
function scheduleSave(){
  if(loading || !cur()) return;
  dirty=true;
  setStatus('Saving…');
  clearTimeout(saveTimer);
  saveTimer=setTimeout(flushSave,500);
}
function collect(n){
  n.title=$('nt-title').value.trim();
  n.mode=edMode;
  n.body=(edMode==='rich') ? getRichHtml() : editor.value;
  n.updated=Date.now();
}
/* takes the editor's text right away; sync=true is for the window closing */
function flushSave(sync){
  clearTimeout(saveTimer);
  var n=cur();
  if(!dirty || !n) return Promise.resolve();
  collect(n);
  dirty=false;
  if(sync===true){
    if(!V.saveNoteSync(n)) dirty=true;
    return Promise.resolve();
  }
  return V.saveNote(n).then(function(){
    if(!dirty) setStatus(savedAt(n.updated));
    renderNotes();
  },function(e){
    dirty=true;
    setStatus('Not saved');
    say('Could not save: '+errText(e));
  });
}
function persist(n){
  return V.saveNote(n).catch(function(e){ say('Could not save: '+errText(e)); });
}
function saveFolders(){
  return V.saveFolders(state.folders).catch(function(e){ say('Could not save folders: '+errText(e)); });
}

/* ---------- folders ---------- */
function renderFolders(){
  var live=liveNotes();
  var trashed=allNotes().length-live.length;
  function count(id){ return live.filter(function(n){ return n.folder===id; }).length; }
  var rows=folderRows();
  var h='<button class="fd-item'+(state.view==='all'?' on':'')+'" data-view="all">'+ICON.all+
        '<span class="nm">All notes</span><span class="ct">'+live.length+'</span></button>';
  rows.forEach(function(r){
    h+='<div class="fd-row" style="--d:'+r.depth+'">'+
       '<button class="fd-item'+(state.view===r.f.id?' on':'')+'" data-view="'+r.f.id+'">'+ICON.folder+
       '<span class="nm">'+esc(r.f.name)+'</span><span class="ct">'+count(r.f.id)+'</span></button>'+
       '<button class="fd-act" data-rename="'+r.f.id+'" title="Rename" aria-label="Rename '+esc(r.f.name)+'">'+ICON.pencil+'</button>'+
       '<button class="fd-act" data-del="'+r.f.id+'" title="Delete" aria-label="Delete '+esc(r.f.name)+'">'+ICON.x+'</button></div>';
  });
  if(!rows.length) h+='<p class="fd-hint">No folders yet</p>';
  h+='<div class="fd-sep"></div><button class="fd-item'+(state.view==='trash'?' on':'')+'" data-view="trash">'+ICON.trash+
     '<span class="nm">Trash</span><span class="ct">'+trashed+'</span></button>';
  $('fd-list').innerHTML=h;

  $('nt-folder').innerHTML='<option value="">No folder</option>'+rows.map(function(r){
    return '<option value="'+r.f.id+'">'+'   '.repeat(r.depth)+esc(r.f.name)+'</option>';
  }).join('');
  if(cur()) $('nt-folder').value=cur().folder||'';
}
function setView(v){
  if(prefs.hideNotes) showPanes(!prefs.hideFolders,true); // picking a folder needs its note list
  selection.clear();
  state.view=v;
  state.q='';
  $('search').value='';
  renderFolders();
  renderNotes();
}
$('fd-list').addEventListener('click',function(e){
  var b=e.target.closest('button');
  if(!b) return;
  if(b.dataset.rename) return folderDialog(b.dataset.rename);
  if(b.dataset.del) return deleteFolder(b.dataset.del);
  if(b.dataset.view) setView(b.dataset.view);
});

var editingFolder=null;
function folderDialog(id){
  var f=id ? folderById(id) : null;
  editingFolder=f ? f.id : null;
  var parent=folderById(state.view);
  $('fd-head').textContent=f ? 'Rename folder' : 'New folder';
  $('fd-where').textContent=f ? '' : (parent ? 'It goes inside "'+parent.name+'".' : 'It goes at the top level.');
  $('fd-name').value=f ? f.name : '';
  openModal('m-folder');
  setTimeout(function(){ $('fd-name').focus(); $('fd-name').select(); },60);
}
function saveFolderDialog(){
  var name=$('fd-name').value.trim().slice(0,80);
  if(!name){ say('Type a folder name'); return; }
  if(editingFolder){
    folderById(editingFolder).name=name;
  } else {
    var f={id:uid(),name:name,parent:viewFolder()};
    state.folders.push(f);
    state.view=f.id;
  }
  closeModal('m-folder');
  saveFolders();
  renderFolders();
  renderNotes();
}
function deleteFolder(id){
  var f=folderById(id);
  if(!f) return;
  var ids=[id];
  (function add(p){
    state.folders.forEach(function(x){ if(x.parent===p){ ids.push(x.id); add(x.id); } });
  })(id);
  flushSave();
  var inside=liveNotes().filter(function(n){ return ids.indexOf(n.folder)>-1; });
  var msg='Delete the folder "'+f.name+'"'+(ids.length>1 ? ' and its '+(ids.length-1)+' subfolder(s)' : '')+'?';
  if(inside.length) msg+='\n\n'+inside.length+' note(s) inside will move to Trash, where you can still restore them.';
  if(!confirm(msg)) return;
  inside.forEach(function(n){ n.trashed=true; n.folder=''; persist(n); });
  state.folders=state.folders.filter(function(x){ return ids.indexOf(x.id)<0; });
  if(ids.indexOf(state.view)>-1) state.view='all';
  if(cur() && cur().trashed) closeNote();
  saveFolders();
  renderFolders();
  renderNotes();
}

/* ---------- note list ---------- */
function plainText(n){
  var t=n.body||'';
  if(n.mode==='rich'){
    t=t.replace(/<(br|\/p|\/h\d|\/li|\/tr|\/blockquote|\/pre)[^>]*>/gi,' ').replace(/<[^>]*>/g,'')
       .replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&amp;/g,'&');
  }
  return t;
}
function snippet(n){ return plainText(n).replace(/\s+/g,' ').trim().slice(0,100); }

function visibleNotes(){
  var q=state.q.toLowerCase(), list=allNotes();
  if(q) list=list.filter(function(n){ return !n.trashed && ((n.title||'')+'\n'+plainText(n)).toLowerCase().indexOf(q)>-1; });
  else if(state.view==='trash') list=list.filter(function(n){ return n.trashed; });
  else if(state.view==='all') list=list.filter(function(n){ return !n.trashed; });
  else list=list.filter(function(n){ return !n.trashed && n.folder===state.view; });
  return list.sort(function(a,b){ return ((b.pinned?1:0)-(a.pinned?1:0)) || (b.updated-a.updated); });
}
var inTrashView=function(){ return state.view==='trash' && !state.q; };

function renderNotes(){
  var list=visibleNotes();
  pruneSelection(list);
  var showWhere=!!state.q || state.view==='all';
  $('nl-title').textContent = state.q ? 'Search results' : state.view==='all' ? 'All notes'
    : state.view==='trash' ? 'Trash' : ((folderById(state.view)||{}).name||'Folder');
  $('nl-empty-trash').hidden = !(inTrashView() && list.length && !selection.size);
  $('nl-new').hidden = inTrashView();
  $('nl-list').innerHTML = list.length ? list.map(function(n){
    var f=showWhere && folderById(n.folder), picked=selection.has(n.id), title=n.title||'Untitled';
    return '<li class="nl-row'+(picked?' sel':'')+'">'+
      '<input type="checkbox" class="sel-box nl-check" data-id="'+n.id+'"'+(picked?' checked':'')+' aria-label="Select '+esc(title)+'">'+
      '<button class="nl-item'+(n.id===state.current?' on':'')+'" data-id="'+n.id+'">'+
      '<span class="t">'+(n.pinned?ICON.pin:'')+'<span>'+esc(title)+'</span></span>'+
      '<span class="s">'+esc(snippet(n)||'Empty note')+'</span>'+
      '<span class="m">'+esc(fmtDate(n.updated))+(f?' · '+esc(f.name):'')+'</span></button></li>';
  }).join('') : '<li class="pb-empty">'+(state.q ? 'No notes match' : state.view==='trash' ? 'Trash is empty' : 'No notes here yet')+'</li>';
  renderSelectionBar(list);
}
$('nl-list').addEventListener('click',function(e){
  var box=e.target.closest('.nl-check');
  if(box){ toggleSelection(box.dataset.id, e.shiftKey); return; }
  var b=e.target.closest('.nl-item');
  if(!b) return;
  if(e.ctrlKey || e.metaKey){ toggleSelection(b.dataset.id,false); return; }
  if(e.shiftKey){ toggleSelection(b.dataset.id,true); return; }
  openNote(b.dataset.id);
});
$('search').addEventListener('input',function(){
  if(prefs.hideNotes) showPanes(!prefs.hideFolders,true); // results show in the note list
  state.q=this.value.trim();
  selection.clear();
  renderNotes();
});

/* ---------- selection ---------- */
var selection=new Set(), selectionAnchor=null;

function pruneSelection(list){
  var shown=new Set(list.map(function(n){ return n.id; }));
  selection.forEach(function(id){ if(!shown.has(id)) selection.delete(id); });
}
function selectedNotes(){
  return Array.from(selection).map(function(id){ return state.notes[id]; }).filter(Boolean);
}
function toggleSelection(id, range){
  var list=visibleNotes(), ids=list.map(function(n){ return n.id; });
  var from=ids.indexOf(selectionAnchor), to=ids.indexOf(id);
  if(range && from>-1 && to>-1){
    for(var i=Math.min(from,to);i<=Math.max(from,to);i++) selection.add(ids[i]);
  } else {
    if(selection.has(id)) selection.delete(id); else selection.add(id);
    selectionAnchor=id;
  }
  renderNotes();
}
function selectAll(){
  var list=visibleNotes();
  if(list.length && selection.size===list.length) selection.clear();
  else list.forEach(function(n){ selection.add(n.id); });
  renderNotes();
}
function clearSelection(){
  if(!selection.size) return false;
  selection.clear();
  renderNotes();
  return true;
}
function renderSelectionBar(list){
  var all=$('nl-all'), n=selection.size, trash=inTrashView();
  all.disabled=!list.length;
  all.checked=list.length>0 && n===list.length;
  all.indeterminate=n>0 && n<list.length;
  document.body.classList.toggle('selecting',n>0);
  $('nl-bulk').hidden=!n;
  if(!n) return;
  $('nl-count').textContent=n+' selected';
  $('bk-move').hidden=trash;
  $('bk-trash').hidden=trash;
  $('bk-restore').hidden=!trash;
  $('bk-purge').hidden=!trash;
}

/* ---------- one note ---------- */
function openNote(id){
  var n=state.notes[id];
  if(!n) return;
  if(id!==state.current) flushSave();
  state.current=id;
  loading=true;
  $('nt-title').value=n.title||'';
  $('nt-title').readOnly=!!n.trashed;
  document.body.classList.remove('html-src');
  $('rb-html').classList.remove('on');
  edMode=(n.mode==='rich') ? 'rich' : 'text';
  if(edMode==='rich'){ rich.innerHTML=sanitizeHtml(n.body||''); editor.value=''; }
  else { editor.value=n.body||''; rich.innerHTML=''; }
  applyMode();
  loading=false;
  dirty=false;
  $('nt-folder').value=n.folder||'';
  $('nt-pin').classList.toggle('on',!!n.pinned);
  document.body.classList.toggle('in-trash',!!n.trashed);
  $('nt-pane').classList.add('has-note');
  setReading(!!n.trashed);
  setStatus(n.trashed ? 'In Trash' : savedAt(n.updated));
  renderNotes();
}
function closeNote(){
  flushSave();
  state.current=null;
  $('nt-pane').classList.remove('has-note');
  document.body.classList.remove('reading','in-trash');
  reading=false;
  renderNotes();
}
function newNote(){
  if(!state.unlocked) return;
  flushSave();
  var now=Date.now();
  var n={id:uid(),title:'',folder:viewFolder(),mode:'text',body:'',created:now,updated:now,pinned:false,trashed:false};
  state.notes[n.id]=n;
  if(state.view==='trash' || state.q){ state.view=n.folder||'all'; state.q=''; $('search').value=''; }
  persist(n);
  renderFolders();
  openNote(n.id);
  $('nt-title').focus();
}

function setReading(on){
  reading=!!(on && cur());
  if(reading){ flushSave(); paintRead(); }
  document.body.classList.toggle('reading',reading);
  $('nt-read-btn').classList.toggle('on',reading);
  $('nt-read-lbl').textContent=reading ? 'Edit' : 'Read';
}
function paintRead(){
  var n=cur(), box=$('nt-read');
  if(!n){ box.innerHTML=''; return; }
  if(n.mode==='rich'){
    box.innerHTML='<div class="pb-articlewrap pb-article">'+sanitizeHtml(n.body||'')+'</div>';
    return;
  }
  var code=n.body||'', html;
  try{ html=code.length<MAX_HL ? hlHighlight(code,'auto') : esc(code); }catch(e){ html=esc(code); }
  var g=[], lines=code.split('\n').length;
  for(var i=1;i<=lines;i++){ g.push(i); }
  var wrap=!!prefs.wrap;
  box.innerHTML='<div class="pb-gutter'+(wrap?' hide':'')+'">'+g.join('\n')+'</div>'+
                '<pre class="pb-code'+(wrap?' wrap':'')+'"><code>'+html+'</code></pre>';
}

function trashNote(){
  var n=cur();
  if(!n) return;
  flushSave();
  n.trashed=true;
  persist(n);
  closeNote();
  renderFolders();
  say('Moved to Trash');
}
function restoreNote(){
  var n=cur();
  if(!n) return;
  n.trashed=false;
  if(n.folder && !folderById(n.folder)) n.folder='';
  persist(n);
  renderFolders();
  openNote(n.id);
  say('Restored');
}
/* Deletes files for good. Only the notes the disk actually removed leave the list. */
function purge(ids){
  if(cur() && ids.indexOf(cur().id)>-1) closeNote();
  return V.deleteNotes(ids).then(function(res){
    ids.slice(0,res.deleted).forEach(function(id){ delete state.notes[id]; selection.delete(id); });
    if(res.error) say('Deleted '+res.deleted+' of '+ids.length+'. '+errText(res.error));
    return res.deleted;
  },function(e){
    say('Nothing was deleted. '+errText(e));
    return 0;
  }).then(function(done){
    renderFolders();
    renderNotes();
    return done;
  });
}
function deleteForever(){
  var n=cur();
  if(!n || !confirm('Delete "'+(n.title||'Untitled')+'" forever?\n\nThis cannot be undone.')) return;
  purge([n.id]).then(function(done){ if(done) say('Deleted forever'); });
}
function emptyTrash(){
  var ids=allNotes().filter(function(n){ return n.trashed; }).map(function(n){ return n.id; });
  if(!ids.length || !confirm('Permanently delete '+plural(ids.length,'note')+' in Trash?\n\nThis cannot be undone.')) return;
  purge(ids).then(function(done){ if(done===ids.length) say('Trash emptied'); });
}

/* Changes several notes and saves them in one call. Notes the disk did not take
   are put back the way they were, so the screen never shows an unsaved change. */
function batchUpdate(list, change){
  var before=list.map(function(n){ return Object.assign({},n); });
  list.forEach(change);
  return V.saveNotes(list).then(function(res){
    for(var i=res.saved;i<list.length;i++) Object.assign(list[i],before[i]);
    if(res.error) say('Only '+res.saved+' of '+list.length+' were saved. '+errText(res.error));
    return res.saved;
  },function(e){
    list.forEach(function(n,i){ Object.assign(n,before[i]); });
    say('Nothing was changed. '+errText(e));
    return 0;
  }).then(function(saved){
    selection.clear();
    syncOpenNote();
    renderFolders();
    renderNotes();
    return saved;
  });
}
/* keep the editor in step after a batch changed the open note */
function syncOpenNote(){
  var n=cur();
  if(!n) return;
  if(!!n.trashed!==document.body.classList.contains('in-trash')){
    if(n.trashed) closeNote(); else openNote(n.id);
    return;
  }
  $('nt-folder').value=n.folder||'';
  $('nt-title').value=n.title||'';
}

function trashSelected(){
  var list=selectedNotes().filter(function(n){ return !n.trashed; });
  if(!list.length) return;
  flushSave();
  batchUpdate(list,function(n){ n.trashed=true; }).then(function(saved){
    if(saved) say(plural(saved,'note')+' moved to Trash');
  });
}
function restoreSelected(){
  var list=selectedNotes().filter(function(n){ return n.trashed; });
  if(!list.length) return;
  batchUpdate(list,function(n){
    n.trashed=false;
    if(n.folder && !folderById(n.folder)) n.folder='';
  }).then(function(saved){ if(saved) say(plural(saved,'note')+' restored'); });
}
function purgeSelected(){
  var ids=selectedNotes().filter(function(n){ return n.trashed; }).map(function(n){ return n.id; });
  if(!ids.length || !confirm('Permanently delete '+plural(ids.length,'note')+'?\n\nThis cannot be undone.')) return;
  purge(ids).then(function(done){ if(done) say(plural(done,'note')+' deleted forever'); });
}

/* Moves notes to a folder ('' = no folder). Names, text, dates and pins stay as
   they are; a title already used in the destination gets a number added. */
function moveNotes(list, folder){
  if(folder && !folderById(folder)){ say('That folder no longer exists'); return Promise.resolve(0); }
  var moving=list.filter(function(n){ return !n.trashed && (n.folder||'')!==folder; });
  if(!moving.length){ say(list.length ? 'Already in that folder' : 'Choose notes to move first'); return Promise.resolve(0); }
  flushSave();
  var ids=new Set(moving.map(function(n){ return n.id; }));
  var taken=new Set(liveNotes().filter(function(n){ return n.folder===folder && !ids.has(n.id); })
    .map(function(n){ return (n.title||'').toLowerCase(); }));
  var renamed=0;
  return batchUpdate(moving,function(n){
    n.folder=folder;
    if(!n.title) return;
    var title=n.title;
    for(var i=2; taken.has(title.toLowerCase()); i++) title=n.title+' ('+i+')';
    if(title!==n.title) renamed++;
    n.title=title;
    taken.add(title.toLowerCase());
  }).then(function(saved){
    if(saved){
      var where=folderById(folder) ? '"'+folderById(folder).name+'"' : 'No folder';
      say('Moved '+plural(saved,'note')+' to '+where+(renamed ? '. '+renamed+' renamed to avoid a duplicate title' : ''));
    }
    return saved;
  });
}

var moveList=null, moveTarget=null;
function openMoveDialog(list){
  list=list.filter(function(n){ return !n.trashed; });
  if(!list.length){ say('Choose notes to move first'); return; }
  moveList=list;
  moveTarget=null;
  $('mv-head').textContent=list.length===1 ? 'Move "'+(list[0].title||'Untitled')+'"' : 'Move '+plural(list.length,'note');
  var from=new Set(list.map(function(n){ return n.folder||''; }));
  var rows=[{id:'',name:'No folder',depth:0}].concat(folderRows().map(function(r){ return {id:r.f.id,name:r.f.name,depth:r.depth}; }));
  $('mv-list').innerHTML=rows.map(function(r){
    var here=from.size===1 && from.has(r.id);
    return '<button class="fd-item" role="option" aria-selected="false" data-folder="'+r.id+'" style="--d:'+r.depth+'"'+(here?' disabled':'')+'>'+
      (r.id ? ICON.folder : ICON.all)+'<span class="nm">'+esc(r.name)+'</span>'+(here?'<span class="ct">current</span>':'')+'</button>';
  }).join('');
  $('mv-go').disabled=true;
  openModal('m-move');
  var first=$('mv-list').querySelector('button:not([disabled])');
  if(first) first.focus();
}
function chooseMoveTarget(btn){
  Array.prototype.forEach.call($('mv-list').children,function(b){
    b.classList.toggle('on',b===btn);
    b.setAttribute('aria-selected',String(b===btn));
  });
  moveTarget=btn.dataset.folder;
  $('mv-go').disabled=false;
}
function confirmMove(){
  if(moveTarget===null || !moveList) return;
  closeModal('m-move');
  moveNotes(moveList,moveTarget);
  moveList=null;
}
$('mv-list').addEventListener('click',function(e){
  var b=e.target.closest('button');
  if(b && !b.disabled) chooseMoveTarget(b);
});
$('mv-list').addEventListener('dblclick',function(e){
  var b=e.target.closest('button');
  if(b && !b.disabled){ chooseMoveTarget(b); confirmMove(); }
});
function togglePin(){
  var n=cur();
  if(!n) return;
  n.pinned=!n.pinned;
  $('nt-pin').classList.toggle('on',n.pinned);
  persist(n);
  renderNotes();
}
function moveNote(){
  var n=cur();
  if(n) moveNotes([n],$('nt-folder').value).then(syncOpenNote);
}
function copyNote(){
  var n=cur();
  if(!n) return;
  flushSave();
  if(n.mode==='rich') copyRich(n.body,'Copied with formatting');
  else copyText(n.body,'Copied');
}
function exportPage(n){
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8">\n<title>'+esc(n.title||'Note')+'</title>\n'+
    '<style>body{max-width:760px;margin:40px auto;padding:0 20px;font-family:Segoe UI,Noto Sans Bengali,sans-serif;'+
    'font-size:17px;line-height:1.75;color:#1f2937}img{max-width:100%;height:auto}'+
    'blockquote{margin:0 0 1em;padding:.7em 1.1em;border-left:3px solid #1273bd;background:#f2f5f9}'+
    'pre{background:#f2f5f9;padding:13px 15px;border-radius:8px;overflow-x:auto}'+
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #dbe2ea;padding:8px 11px}</style>\n'+
    '</head>\n<body>\n'+prettyHtml(sanitizeHtml(n.body||''))+'\n</body>\n</html>';
}
function exportNote(){
  var n=cur();
  if(!n) return;
  flushSave();
  if(!confirm('Export saves an UNENCRYPTED copy of this note to a file you choose.\n\nContinue?')) return;
  var name=safeName(n.title)+'-'+stamp();
  if(n.mode==='rich') downloadAs(exportPage(n),name+'.html','text/html;charset=utf-8');
  else download(n.body||'',name+'.txt');
}
function printNote(){
  var n=cur();
  if(!n) return;
  flushSave();
  if(n.mode==='rich') $('pb-print').innerHTML='<div class="pb-article">'+sanitizeHtml(n.body||'')+'</div>';
  else $('pb-print').textContent=n.body||'';
  window.print();
  $('pb-print').innerHTML='';
}

/* ---------- import plain files into the vault ---------- */
function importFiles(){
  var files=Array.prototype.slice.call(this.files);
  this.value='';
  if(!files.length) return;
  flushSave();
  var folder=viewFolder(), done=0, last=null;
  files.reduce(function(p,f){
    return p.then(function(){
      if(f.size>20*1024*1024){ say(f.name+' is larger than 20 MB, skipped'); return; }
      return f.text().then(function(text){
        var isHtml=/\.html?$/i.test(f.name), now=Date.now();
        var n={id:uid(),title:f.name.replace(/\.[^.]+$/,'').slice(0,120),folder:folder,
               mode:isHtml?'rich':'text',body:isHtml?sanitizeHtml(text):text,
               created:f.lastModified||now,updated:now,pinned:false,trashed:false};
        state.notes[n.id]=n;
        last=n.id;
        done++;
        return persist(n);
      });
    });
  },Promise.resolve()).then(function(){
    renderFolders();
    renderNotes();
    if(last) openNote(last);
    say('Imported '+done+' file(s). The original files are still unencrypted on disk, delete them if you no longer need them.');
  });
}

/* ---------- backup and restore ---------- */
var progressTitle=null, resultFile=null;

V.onBackupProgress(function(p){
  if(!progressTitle) return;
  if(!$('m-progress').classList.contains('open')){
    $('pg-head').textContent=progressTitle;
    $('pg-actions').hidden=true;
    openModal('m-progress');
  }
  $('pg-bar').max=p.total||1;
  $('pg-bar').value=p.done;
  $('pg-text').textContent=p.label+' · '+p.done+' of '+p.total;
});
function showResult(title, text, file){
  progressTitle=null;
  resultFile=file||null;
  $('pg-head').textContent=title;
  $('pg-bar').max=1;
  $('pg-bar').value=1;
  $('pg-text').textContent=text;
  $('pg-reveal').hidden=!file;
  $('pg-actions').hidden=false;
  openModal('m-progress');
  $('pg-done').focus();
}
function showFailure(e){
  progressTitle=null;
  closeModal('m-progress');
  say(errText(e));
}

function exportBackup(){
  if(!state.unlocked) return;
  flushSave(true);
  progressTitle='Backing up';
  V.exportBackup(prefs).then(function(out){
    showResult('Backup saved',
      plural(out.notes,'note')+', every folder and your settings, '+humanSize(out.bytes)+'. '+
      'It is encrypted with your current master password. Keep a copy somewhere other than this PC, like a USB drive.',
      out.file);
  },function(e){
    if(cancelled(e)){ progressTitle=null; return; }
    showFailure(e);
  });
}

function pickBackup(){
  if(!state.unlocked) return;
  V.pickBackup().then(function(s){
    $('rs-summary').textContent=s.name+' · made '+fmtDate(s.created)+(s.appVersion ? ' with SavTxt '+s.appVersion : '')+' · '+plural(s.notes,'note')+' · checksums verified';
    $('rs-pass').value='';
    document.querySelector('input[name="rs-mode"][value="merge"]').checked=true;
    openModal('m-restore');
    setTimeout(function(){ $('rs-pass').focus(); },60);
  },function(e){ if(!cancelled(e)) say(errText(e)); });
}

function restoreReport(r){
  if(r.mode==='replace'){
    return 'This vault now matches the backup: '+plural(r.added,'note')+' and '+plural(r.folders,'folder')+'. '+
      (r.removed ? plural(r.removed,'note')+' that were not in the backup were removed. ' : '')+
      'Your previous vault was saved as a recovery point. To undo, restore that file with Replace.';
  }
  var parts=['Added '+plural(r.added,'note')+'.'];
  if(r.duplicates) parts.push(plural(r.duplicates,'exact duplicate')+' skipped.');
  if(r.keptBoth) parts.push(plural(r.keptBoth,'note')+' differed from yours and were kept next to them with "(restored)" in the title.');
  parts.push('Folders: '+r.foldersAdded+' added, '+r.foldersMerged+' joined existing folders. Nothing you had was changed.');
  return parts.join(' ');
}
/* reload the notebook from what the vault now holds, keeping the view when it still exists */
function refreshFromVault(data){
  state.folders=data.folders||[];
  state.notes={};
  (data.notes||[]).forEach(function(n){ state.notes[n.id]=n; });
  selection.clear();
  if(state.view!=='all' && state.view!=='trash' && !folderById(state.view)) state.view='all';
  renderFolders();
  if(cur()){ dirty=false; openNote(cur().id); } else closeNote();
}
function runRestore(){
  var pw=$('rs-pass').value;
  var mode=document.querySelector('input[name="rs-mode"]:checked').value;
  if(!pw){ say('Enter the password of the backup'); $('rs-pass').focus(); return; }
  if(mode==='replace' && !confirm('Replace everything in this vault with the backup?\n\nNotes that are not in the backup will be removed. A recovery point of your current vault is saved first, so you can undo this.')) return;
  flushSave(true);
  $('rs-go').disabled=true;
  $('rs-go').textContent='Checking password…';
  progressTitle='Restoring';
  V.restoreBackup({password:pw, mode:mode, prefs:prefs}).then(function(r){
    $('rs-pass').value='';
    closeModal('m-restore');
    if(r.prefs){
      for(var k in defaults){ if(r.prefs.hasOwnProperty(k) && typeof r.prefs[k]===typeof defaults[k]) prefs[k]=r.prefs[k]; }
      savePrefs();
      applyPrefs();
    }
    refreshFromVault(r.data);
    showResult('Restore complete', restoreReport(r.report), r.report.recoveryFile);
  },function(e){
    showFailure(e); // the restore dialog stays open, so a mistyped password can be fixed
  }).then(function(){
    $('rs-go').disabled=false;
    $('rs-go').textContent='Restore';
  });
}

/* ---------- master password ---------- */
function changePassword(){
  var old=$('pw-old').value, a=$('pw-new').value, b=$('pw-new2').value;
  if(a.length<8){ say('The new password needs at least 8 characters'); return; }
  if(a!==b){ say('The two new passwords do not match'); return; }
  $('pw-go').disabled=true;
  V.changePassword(old,a).then(function(){
    $('pw-old').value=$('pw-new').value=$('pw-new2').value='';
    closeModal('m-pass');
    say('Master password changed');
  },function(e){ say(errText(e)); }).then(function(){ $('pw-go').disabled=false; });
}

/* ---------- signed offline updates ---------- */
function pickUpdate(){
  V.pickUpdate().then(function(u){
    $('up-text').textContent='SavTxt '+u.version+' is signed with your update key. You have '+u.current+' now.';
    openModal('m-update');
  },function(e){
    if(!/CANCELLED/.test(String(e && e.message))) say(errText(e));
  });
}
function installUpdate(){
  $('up-go').disabled=true;
  flushSave(true);
  V.installUpdate().catch(function(e){ $('up-go').disabled=false; say(errText(e)); });
}

/* ---------- lock, unlock, auto-lock ---------- */
function lockMsg(t){ $('ls-msg').textContent=t||''; }

function boot(){
  applyPrefs();
  /* a fresh page always starts locked, even if the vault was open before */
  V.lock().then(V.status).then(function(st){
    $('ls-ver').textContent='v'+st.version;
    $('ab-ver').textContent=st.version;
    $('ls-setup').hidden=st.exists;
    $('ls-unlock').hidden=!st.exists;
    $(st.exists ? 'ls-pass' : 'ls-new').focus();
  });
}
function doCreate(){
  var a=$('ls-new').value, b=$('ls-new2').value;
  if(a.length<8){ lockMsg('Use at least 8 characters. A short sentence is best.'); return; }
  if(a!==b){ lockMsg('The two passwords do not match.'); return; }
  $('ls-create').disabled=true;
  lockMsg('Creating your vault…');
  V.create(a).then(enter,function(e){ lockMsg(errText(e)); }).then(function(){ $('ls-create').disabled=false; });
}
function doUnlock(){
  var pw=$('ls-pass').value;
  if(!pw) return;
  $('ls-go').disabled=true;
  lockMsg('Unlocking…');
  V.unlock(pw).then(enter,function(e){ lockMsg(errText(e)); $('ls-pass').select(); })
    .then(function(){ $('ls-go').disabled=false; });
}
function enter(data){
  $('ls-pass').value=$('ls-new').value=$('ls-new2').value='';
  lockMsg('');
  state.folders=data.folders||[];
  state.notes={};
  (data.notes||[]).forEach(function(n){ state.notes[n.id]=n; });
  state.unlocked=true;
  document.body.classList.remove('locked');
  migrateOldDrafts();
  renderFolders();
  renderNotes();
  var recent=visibleNotes()[0];
  if(recent) openNote(recent.id); else closeNote();
  if(data.damaged) say(data.damaged+' note file(s) were damaged or changed outside the app and could not be opened.');
}
function lockApp(){
  if(!state.unlocked) return;
  flushSave(true);
  V.lock().then(function(){ location.reload(); },function(){ location.reload(); });
}
V.onLockRequest(lockApp);

var lastActivity=Date.now();
['keydown','mousedown','mousemove','wheel'].forEach(function(ev){
  document.addEventListener(ev,function(){ lastActivity=Date.now(); },{passive:true});
});
setInterval(function(){
  var mins=parseInt(prefs.autolock,10);
  if(mins && state.unlocked && Date.now()-lastActivity>mins*60000) lockApp();
},15000);

/* The first version kept drafts in plain browser storage. Move them into
   the vault once, then wipe the unencrypted copies. */
function migrateOldDrafts(){
  var made=0;
  try{
    [['savtxt_draft','text'],['savtxt_draft_rich','rich']].forEach(function(o){
      var v=localStorage.getItem(o[0]);
      if(v && v.replace(/<[^>]*>|\s|&nbsp;/g,'')){
        var now=Date.now();
        var n={id:uid(),title:'Recovered draft',folder:'',mode:o[1],body:o[1]==='rich'?sanitizeHtml(v):v,
               created:now,updated:now,pinned:false,trashed:false};
        state.notes[n.id]=n;
        persist(n);
        made++;
      }
    });
    ['savtxt_draft','savtxt_draft_rich','savtxt_mine','savtxt_mode'].forEach(function(k){ localStorage.removeItem(k); });
  }catch(e){}
  if(made) say('Moved '+made+' old unencrypted draft(s) into the vault');
}

/* ---------- keyboard ---------- */
document.addEventListener('keydown',function(e){
  var ctrl=e.ctrlKey||e.metaKey, k=(e.key||'').toLowerCase();
  if(e.key==='Escape'){
    var open=document.querySelectorAll('.pb-ov.open');
    if(!open.length && state.unlocked && clearSelection()) return;
    Array.prototype.forEach.call(open,function(o){ o.classList.remove('open'); });
    ddTools.classList.remove('open');
    closeBlockFmt();
    return;
  }
  if(!state.unlocked) return;
  var el=document.activeElement||document.body;
  var typing=el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName)
    || (el.tagName==='INPUT' && !/^(checkbox|radio)$/.test(el.type));
  var dialogOpen=!!document.querySelector('.pb-ov.open');
  if(!typing && !dialogOpen && ctrl && !e.shiftKey && k==='a'){ e.preventDefault(); selectAll(); return; }
  if(!typing && !dialogOpen && e.key==='Delete' && selection.size){
    e.preventDefault();
    if(inTrashView()) purgeSelected(); else trashSelected();
    return;
  }
  if(ctrl && e.shiftKey && k==='m'){
    e.preventDefault();
    openMoveDialog(selection.size ? selectedNotes() : (cur() ? [cur()] : []));
    return;
  }
  if(ctrl && e.shiftKey && k==='n'){ e.preventDefault(); folderDialog(); }
  else if(ctrl && k==='n'){ e.preventDefault(); newNote(); }
  else if(ctrl && k==='l'){ e.preventDefault(); lockApp(); }
  else if(ctrl && e.key==='\\'){
    e.preventDefault();
    var anyShown=!prefs.hideFolders || !prefs.hideNotes;
    showPanes(!anyShown,!anyShown);
  }
  else if(ctrl && k==='f'){ e.preventDefault(); $('search').focus(); $('search').select(); }
  else if(ctrl && k==='s'){ e.preventDefault(); flushSave(); say('Saved'); }
  else if(ctrl && k==='e'){ e.preventDefault(); if(cur() && !cur().trashed) setReading(!reading); }
  else if(ctrl && k==='p'){ e.preventDefault(); printNote(); }
  else if(e.altKey && k==='c'){ e.preventDefault(); copyNote(); }
  else if(ctrl && k==='k' && edMode==='rich' && !reading){ e.preventDefault(); openLinkDialog(); }
  else if(e.altKey && edMode==='rich' && !reading && /^[0-6]$/.test(e.key)){
    e.preventDefault();
    exec('formatBlock', e.key==='0' ? '<p>' : '<h'+e.key+'>');
  }
  else if(ctrl && e.key===','){ e.preventDefault(); openModal('m-prefs'); }
});

/* ---------- wiring ---------- */
$('nav-new').addEventListener('click',newNote);
$('nl-new').addEventListener('click',newNote);
$('fd-new').addEventListener('click',function(){ folderDialog(); });
$('nav-lock').addEventListener('click',lockApp);
$('fd-save').addEventListener('click',saveFolderDialog);
$('fd-name').addEventListener('keydown',function(e){ if(e.key==='Enter') saveFolderDialog(); });
$('nt-title').addEventListener('input',scheduleSave);
$('nt-title').addEventListener('keydown',function(e){
  if(e.key==='Enter'){ e.preventDefault(); (edMode==='rich' ? rich : editor).focus(); }
});
$('nt-folder').addEventListener('change',moveNote);
$('nt-read-btn').addEventListener('click',function(){ setReading(!reading); });
$('nt-pin').addEventListener('click',togglePin);
$('nt-copy').addEventListener('click',copyNote);
$('nt-export').addEventListener('click',exportNote);
$('nt-print').addEventListener('click',printNote);
$('nt-trash').addEventListener('click',trashNote);
$('nt-restore').addEventListener('click',restoreNote);
$('nt-purge').addEventListener('click',deleteForever);
$('nl-empty-trash').addEventListener('click',emptyTrash);
$('imp-file').addEventListener('change',importFiles);
$('pw-go').addEventListener('click',changePassword);
$('mi-update').addEventListener('click',pickUpdate);
$('nl-all').addEventListener('click',function(e){ e.preventDefault(); selectAll(); });
$('bk-move').addEventListener('click',function(){ openMoveDialog(selectedNotes()); });
$('bk-trash').addEventListener('click',trashSelected);
$('bk-restore').addEventListener('click',restoreSelected);
$('bk-purge').addEventListener('click',purgeSelected);
$('bk-clear').addEventListener('click',clearSelection);
$('mv-go').addEventListener('click',confirmMove);
$('mv-cancel').addEventListener('click',function(){ closeModal('m-move'); });
$('mi-backup').addEventListener('click',exportBackup);
$('mi-restore').addEventListener('click',pickBackup);
$('rs-go').addEventListener('click',runRestore);
$('rs-pass').addEventListener('keydown',function(e){ if(e.key==='Enter') runRestore(); });
$('rs-cancel').addEventListener('click',function(){ $('rs-pass').value=''; closeModal('m-restore'); });
$('pg-done').addEventListener('click',function(){ closeModal('m-progress'); });
$('pg-reveal').addEventListener('click',function(){ if(resultFile) V.revealFile(resultFile); });
$('up-go').addEventListener('click',installUpdate);
$('up-cancel').addEventListener('click',function(){ closeModal('m-update'); });
$('ls-go').addEventListener('click',doUnlock);
$('ls-pass').addEventListener('keydown',function(e){ if(e.key==='Enter') doUnlock(); });
$('ls-create').addEventListener('click',doCreate);
$('ls-new2').addEventListener('keydown',function(e){ if(e.key==='Enter') doCreate(); });
window.addEventListener('beforeunload',function(){ flushSave(true); });

boot();

})();
