import {appVersion} from './version.js?v=20261202d';
import {renderMemoryPage,openPeopleLink} from './memories.js';
import {smartType,pastePlain} from './writing.js';
import {icon,paintIcons} from './icons.js';
import {startMarket} from './market.js';
import {types,escapeHTML as esc,cleanHTML,plain,hasMeaningfulContent,parseArticleDraft,hasArticleDraftContent,formatHTML,dateKey,entries,write,remove,create,validEntry,articleDraftPrefix,lightDraftPrefix,articleName,storedDrafts,entryDataVersion} from './journal.js';
import {consumeRecoveryNotice,lockNow,openPasswordSettings} from './auth.js';
import {DEFAULT_STYLE,applyDocumentStyle,contextBadgeMarkup,firstImageFiles,moodMarkup,moodPickerMarkup,normalizeContext,normalizeMood,normalizeStyle,requestRecordContext,updateContextButton,updateMoodPicker} from './extras.js?v=20261202d';
import {addImagesToEditor,cleanupUnreferencedMedia,deleteMediaAssets,hydrateMedia,importMediaAssets,referencedMediaIds,saveImageAsset} from './media.js?v=20261202d';
import {renderStatsPage} from './insights.js';
import {getLifeBackupData,lifeCounts,mergeLifeBackup,normaliseLifeBackup,restoreLifeStorage,snapshotLifeStorage} from './life-data.js';
import {renderHomeLedgerQuick,renderLedgerPage,renderWellnessPage,stopWellnessTicker,focusLedgerRecord} from './life-ui.js';
import {buildJournalBackup,connectGithubBackupToken,disconnectGithubBackupToken,getJournalCloudState,replaceJournalSyncCode,restoreJournalBackup,startJournalCloud,uploadJournalBackup} from './journal-cloud.js';
const $=s=>document.querySelector(s);
const editor=$('#editor'),dialog=$('#dialog'),dialogBody=$('#dialog-content');
const editorSurface=$('#editor-surface'),contextButton=$('#locate-weather'),moodButtons=$('#entry-moods');
const tabs=[['note','dotpen'],['trade','activity'],['reflect','bulb'],['quote','quote']];
const places={
  home:['今日总览','grid'],history:['记录时间线','history'],favorites:['我的收藏','bookmark'],
  wellness:['身体与时间','scale'],ledger:['记账','wallet'],portfolio:['股票持仓','activity'],inbox:['收集与待办','bookmark'],memories:['生活回忆','history'],
  reading:['阅读','book'],stats:['记录统计','chart'],
  trading:['交易与反思','#799e83',['trade','reflect']],life:['日常生活','#c9ac77',['note','poop','pee','water','walk']],feelings:['心情日记','#c58d7f',['mood']],quotes:['金句摘录','#9794b3',['quote']]
};
const placeholders={note:'此刻，在想些什么？',trade:'今天观察到了什么？写下判断和理由…',reflect:'回看今天，哪件事值得再想一想？',quote:'摘下一句话，记下它的出处…'};
const quick=[['poop','poop','#966c4d','#f8f1e9','#eee3d6'],['pee','oil','#ae8c42','#faf6e8','#eee6cc'],['water','glass','#588da0','#ecf4f6','#dce9ed'],['walk','walk','#64976b','#edf5eb','#dfebdb']];
const feelings=['低落','疲惫','平静','愉快','开心'];
const colors=[['#e7e9f2','#8991ad'],['#e7eef0','#839da4'],['#e9eddb','#93a278'],['#f7e7b0','#ba963c'],['#fbdfae','#bc8b3c']];
const quotes=[['知之者不如好之者，好之者不如乐之者。','孔子'],['不积跬步，无以至千里。','荀子'],['知人者智，自知者明。','老子'],['吾日三省吾身。','曾子'],['学而不思则罔，思而不学则殆。','孔子']];
const lightStyleBase={...DEFAULT_STYLE,fontSize:17,lineHeight:1.9,paragraphGap:.82};
const mobileSidebarMedia=matchMedia('(max-width: 820px)');
const sidebar=$('#sidebar'),menu=$('#menu'),veil=$('#veil');
let activeBook='';
let view='home',dayFilter='',typeFilter='',query='',activeTab='note',smart=localStorage.getItem('daylog:smart')!=='off',month=new Date(),statsMonth=new Date(),records=[],activeDate=dateKey(new Date());
let marketRefresh=null;
let currentContext=null,currentMood=null,currentStyle=normalizeStyle(null,lightStyleBase),locationBusy=false;
let dialogCleanup=null;
let recordsById=new Map(),searchTextCache=new WeakMap(),archiveSearchTimer=0;
let draftSaveTimer=0,smartTypeTimer=0,toastTimer=0,toastMessage='',toastShownAt=0;
let recordsVersion=-1,navInitialized=false,navButtons=[],mobileNavButtons=[];
let articleDraftsSignature='',calendarSignature='',momentsSignature='';
month.setDate(1);
statsMonth.setDate(1);
const TIME_FORMATTER=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const clock=v=>TIME_FORMATTER.format(new Date(v));
function toast(message){
  const el=$('#toast'),text=String(message??'').trim();
  if(!el||!text)return;
  if(text===toastMessage&&performance.now()-toastShownAt<800)return;
  toastMessage=text;
  toastShownAt=performance.now();
  el.textContent=text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.classList.remove('show'),2400);
}
function openDialog(title,html){dialogCleanup=null;$('#dialog-title').textContent=title;dialogBody.innerHTML=html;if(!dialog.open)dialog.showModal()}
$('#dialog-close').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{const cleanup=dialogCleanup;dialogCleanup=null;cleanup?.()});
dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});
function askConfirm(title,body,confirmLabel='确认删除'){
  return new Promise(resolve=>{
    let settled=false;
    openDialog(title,'<p>'+esc(String(body))+'</p><div class="dialog-actions"><button class="secondary" id="keep-action">先保留</button><button class="secondary danger" id="confirm-delete-action">'+esc(confirmLabel)+'</button></div>');
    dialogCleanup=()=>{if(!settled){settled=true;resolve(false)}};
    $('#keep-action').onclick=()=>dialog.close();
    $('#confirm-delete-action').onclick=()=>{settled=true;dialogCleanup=null;dialog.close();resolve(true)};
  });
}
function setMenu(open){
  const mobile=mobileSidebarMedia.matches;
  const expanded=mobile&&open;
  if(mobile&&!expanded&&sidebar.contains(document.activeElement))menu.focus({preventScroll:true});
  document.body.classList.toggle('nav-open',expanded);
  sidebar.inert=mobile&&!expanded;
  veil.hidden=!expanded;
  menu.setAttribute('aria-expanded',String(expanded));
  if(expanded)sidebar.querySelector('[aria-current="page"]')?.focus({preventScroll:true});
}
menu.onclick=()=>setMenu(true);
veil.onclick=()=>setMenu(false);
function headerDate(){
  const now=new Date(),parts=now.toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'}).replace('星期',' · 星期');
  $('#hero-date').innerHTML=icon('calendar')+esc(parts);
  const q=quotes[Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000)%quotes.length];
  $('#day-quote').innerHTML='“'+q[0]+'” <small>— '+q[1]+'</small>'
}
function renderNav(){
  if(!navInitialized){
    for(const [k,container] of [['main','#main-nav'],['cat','#category-nav']]){
      $(container).innerHTML=Object.entries(places).filter(([,v])=>(v.length===2)===(k==='main')).map(([id,[label,glyph]])=>'<button class="nav-item" data-view="'+id+'">'+(k==='main'?icon(glyph):'<span class="cat-dot" style="--cat:'+glyph+'"></span>')+label+'</button>').join('')
    }
    navButtons=[...document.querySelectorAll('#main-nav [data-view],#category-nav [data-view]')];
    mobileNavButtons=[...document.querySelectorAll('#mobile-nav [data-view]')];
    navInitialized=true;
  }
  for(const button of navButtons){
    const selected=button.dataset.view===view;
    button.classList.toggle('selected',selected);
    if(selected)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  const mobileView=view==='portfolio'?'ledger':view;
  for(const button of mobileNavButtons){
    const selected=button.dataset.view===mobileView;
    button.classList.toggle('selected',selected);
    if(selected)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
}
function navigate(next,date='',{book='',recordHistory=true}={}){
  next=Object.hasOwn(places,next)?next:'home';
  book=next==='reading'&&books.some(item=>item.id===book)?book:'';
  flushDraftSave();
  if(recordHistory&&(view!==next||dayFilter!==date||activeBook!==book)){
    history.pushState({daylogRoute:{view:next,date,book}},'');
  }
  stopWellnessTicker();
  view=next;query='';typeFilter='';dayFilter=date;activeBook=book;setMenu(false);
  const archiveView=!['home','stats','reading','wellness','ledger','portfolio','memories','inbox'].includes(view);
  $('#dashboard').hidden=view!=='home';
  $('#archive').hidden=!archiveView;
  $('#stats').hidden=view!=='stats';
  $('#wellness').hidden=view!=='wellness';
  $('#ledger').hidden=view!=='ledger';
  $('#portfolio').hidden=view!=='portfolio';
  $('#reading').hidden=view!=='reading';
  $('#memories').hidden=view!=='memories';
  $('#inbox-page').hidden=view!=='inbox';
  $('#crumb').textContent=places[view][0];document.title='日迹 Daylog · '+places[view][0];
  refreshRecords();
  renderNav();
  if(view==='home')renderHomeOverview();
  renderCurrentView(archiveView);
  window.scrollTo(0,0);
  if(view==='home')marketRefresh?.()
}
function renderCurrentView(archiveView=!['home','stats','reading','wellness','ledger','portfolio','memories','inbox'].includes(view)){
  if(view==='memories')renderMemoryPage($('#memories'),memoryCallbacks);
  else if(view==='reading')renderReading();
  else if(view==='stats')renderStats();
  else if(view==='wellness')renderWellnessPage($('#wellness'),{notify:toast,confirmAction:askConfirm});
  else if(view==='ledger')renderLedgerPage($('#ledger'),{notify:toast,confirmAction:askConfirm});
  else if(view==='portfolio')import('./portfolio.js').then(({renderPortfolioPage})=>{
    if(view==='portfolio')renderPortfolioPage($('#portfolio'),{notify:toast,confirmAction:askConfirm});
  }).catch(error=>{if(view==='portfolio')toast('无法打开股票持仓：'+error.message)});
  else if(archiveView)renderArchive();
  else if(view==='inbox')renderMoments();
}
const books=[{id:'maoxuan',title:'毛泽东选集',sub:'学习版 · 229 篇 · 第一卷—第四卷',src:'maoxuan/index.html',mark:'毛',stateKey:'mx_study_v1',total:229}];
function restoreRoute(state){
  const route=state?.daylogRoute;
  navigate(route?.view,route?.date,{book:route?.book,recordHistory:false});
}
window.addEventListener('popstate',event=>{
  document.querySelectorAll('dialog[open]').forEach(panel=>panel.close());
  restoreRoute(event.state);
});
function readBookState(key){try{return JSON.parse(localStorage.getItem(key))||{}}catch{return {}}}
function renderReading(){
  const shelf=$('#bookshelf'),wrap=$('#reader-wrap');
  const book=books.find(item=>item.id===activeBook);
  wrap.hidden=!book;
  shelf.hidden=Boolean(book);
  if(book){
    $('#reader-title').textContent=book.title;
    const frame=$('#reader-frame');
    if(frame.dataset.book!==book.id){
      // The top-level route represents the book in browser history.
      frame.contentWindow.location.replace(new URL(book.src,document.baseURI).href);
      frame.dataset.book=book.id;
    }
    return;
  }
  const cards=books.map(b=>{
    const st=readBookState(b.stateKey);
    const readN=st.read?Object.keys(st.read).filter(k=>st.read[k]).length:0;
    const pct=Math.min(100,Math.round(readN/b.total*100));
    return '<button class="book-card" type="button" data-book="'+b.id+'"><span class="book-cover" aria-hidden="true">'+esc(b.mark)+'</span><span class="book-info"><h3>'+esc(b.title)+'</h3><span class="book-sub">'+esc(b.sub)+'</span><span class="book-prog"><span class="bar"><i style="width:'+pct+'%"></i></span><span class="pct"><span>已读 '+readN+' / '+b.total+'</span><span>'+pct+'%</span></span></span></span></button>'
  }).join('');
  shelf.innerHTML='<div class="shelf-lead"><h1>阅读</h1><p>在日迹里读书：选中文字高亮或写批注，会自动收进「金句摘录」。</p></div><div class="shelf-grid">'+cards+'<div class="book-add">更多书目<br>后续加入</div></div>';
  shelf.querySelectorAll('[data-book]').forEach(btn=>btn.onclick=()=>navigate('reading','',{book:btn.dataset.book}));
}
$('#reader-back').onclick=()=>history.back();
function renderCal(){
  const signature=[entryDataVersion(),month.getFullYear(),month.getMonth(),activeDate,dayFilter].join('|');
  if(signature===calendarSignature)return;
  calendarSignature=signature;
  const y=month.getFullYear(),m=month.getMonth(),offset=(new Date(y,m,1).getDay()+6)%7;
  let cells=['一','二','三','四','五','六','日'].map(v=>'<label>'+v+'</label>').join('')+'<span></span>'.repeat(offset);
  const dates=new Set(records.map(r=>dateKey(r.at)));
  for(let d=1;d<=new Date(y,m+1,0).getDate();d++){
    const key=dateKey(new Date(y,m,d));
    cells+='<button aria-label="查看 '+key+' 的记录" data-day="'+key+'" class="'+(key===activeDate?'is-today ':'')+(dayFilter===key?'is-selected ':'')+(dates.has(key)?'has-entry':'')+'">'+d+'</button>'
  }
  $('#calendar').innerHTML='<div class="month-head"><strong>'+y+' 年 '+(m+1)+' 月</strong><button aria-label="上个月" data-month="-1">'+icon('chevronL')+'</button><button aria-label="下个月" data-month="1">'+icon('chevronR')+'</button></div><div class="calendar-grid">'+cells+'</div>'
}
function empty(title,hint){return '<div class="feed-empty"><span class="empty-icon">'+icon('journal')+'</span><div><b>'+title+'</b><p>'+hint+'</p></div></div>'}
function articleLink(r,mode,content,cls){
  return '<a class="'+cls+'" aria-label="'+(mode==='edit'?'在当前页编辑长文':'在当前页阅读全文')+'" href="article.html#'+mode+'/'+r.id+'">'+content+'</a>'
}
function recordMoodMarkup(r){
  return Number.isInteger(r.mood)?'<span class="entry-mood" title="心情：'+esc(['低落','疲惫','平静','愉快','开心'][r.mood]||'')+'">'+moodMarkup(r.mood,{compact:true})+'</span>':''
}
function searchText(r){
  const cached=searchTextCache.get(r);
  if(cached)return cached;
  const media=document.createElement('div');
  media.innerHTML=r.html;
  const imageText=Array.from(media.querySelectorAll('img[alt]'),image=>image.alt).join(' ');
  const mood=Number.isInteger(r.mood)?feelings[r.mood]:'';
  const text=[types[r.type],r.title||'',plain(r.html),imageText,mood,r.context?.place||'',r.context?.weather||''].join(' ').toLocaleLowerCase();
  searchTextCache.set(r,text);
  return text;
}
function articlePhotos(html){
  const template=document.createElement('template');
  template.innerHTML=html;
  const photos=Array.from(template.content.querySelectorAll('img[data-media-id]'));
  return photos.length?'<div class="article-photos">'+photos.map(photo=>photo.outerHTML).join('')+'</div>':'';
}
function entry(r){
  const isArticle=r.mode==='article';
  const edit=isArticle?articleLink(r,'edit',icon('pen'),'icon-btn'):'<button class="icon-btn" data-action="edit" aria-label="编辑" title="编辑">'+icon('pen')+'</button>';
  const excerpt=plain(r.html).slice(0,220)||'图片日记';
  const content=isArticle?'<h3 class="article-entry-title">'+articleLink(r,'read',esc(articleName(r)),'article-title-link')+'</h3><p class="article-excerpt record-styled-copy">'+esc(excerpt)+'</p>'+articlePhotos(r.html)+articleLink(r,'read','阅读全文','article-read'):'<div class="entry-text record-styled-copy">'+r.html+'</div>';
  const environment=(r.context||Number.isInteger(r.mood))
    ?'<div class="entry-context-line">'+recordMoodMarkup(r)+contextBadgeMarkup(r.context,{compact:true})+'</div>':'';

  return '<article class="entry" data-id="'+r.id+'"><div class="entry-head"><time>'+clock(r.at)+'</time><span class="entry-type">'+types[r.type]+(isArticle?' · 长文':'')+'</span><div class="entry-buttons"><button class="icon-btn '+(r.fav?'liked':'')+'" data-action="fav" aria-label="'+(r.fav?'取消收藏':'收藏')+'" title="'+(r.fav?'取消收藏':'收藏')+'">'+icon('bookmark')+'</button>'+edit+(view==='home'?'':'<button class="icon-btn" data-action="people" aria-label="关联人物" title="关联人物">♙</button><button class="icon-btn" data-action="task" aria-label="从记录添加待办" title="添加待办">✓</button>')+'<button class="icon-btn" data-action="delete" aria-label="删除" title="删除">'+icon('trash')+'</button></div></div>'+environment+content+'</article>'
}
function decorateEntries(root=document){
  root.querySelectorAll('.entry[data-id]').forEach(node=>{
    const record=recordsById.get(node.dataset.id);
    if(!record)return;
    node.querySelectorAll('.record-styled-copy').forEach(copy=>applyDocumentStyle(copy,record.style,DEFAULT_STYLE));
    hydrateMedia(node,{preview:true}).catch(()=>null);
  });
}
function draftChangedAt(value){
  if(value===null||value===undefined||value==='')return null;
  const numeric=Number(value);
  if(Number.isFinite(numeric))return numeric;
  const parsed=Date.parse(String(value));
  return Number.isFinite(parsed)?parsed:null;
}
function formatDraftEditedAt(value){
  const changed=draftChangedAt(value);
  if(changed===null)return '时间未知';
  const date=new Date(changed);
  const now=new Date(),today=dateKey(now),day=dateKey(date),clock=String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0');
  if(day===today)return '今天 '+clock;
  const previous=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
  if(day===dateKey(previous))return '昨天 '+clock;
  if(date.getFullYear()===now.getFullYear())return (date.getMonth()+1)+'月'+date.getDate()+'日 '+clock;
  return date.getFullYear()+'年'+(date.getMonth()+1)+'月'+date.getDate()+'日 '+clock;
}
function firstGraphemes(text,limit){
  const characters=[];
  if(globalThis.Intl?.Segmenter){
    const segmenter=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
    for(const item of segmenter.segment(text)){
      characters.push(item.segment);
      if(characters.length>limit)break;
    }
  }else{
    characters.push(...Array.from(text));
  }
  return {preview:characters.slice(0,limit).join(''),truncated:characters.length>limit};
}
function renderArticleDrafts(){
  const signatures=[];
  for(let index=0;index<localStorage.length;index+=1){
    const key=localStorage.key(index);
    if(!key?.startsWith(articleDraftPrefix))continue;
    const raw=localStorage.getItem(key)||'';
    let changed=0;
    try{changed=Number(JSON.parse(raw)?.changed)||0}catch{}
    signatures.push(key+'|'+raw.length+'|'+changed);
  }
  signatures.sort();
  const signature=signatures.join('\u0000');
  if(signature===articleDraftsSignature)return;
  articleDraftsSignature=signature;
  const drafts=[],keys=[];
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(key?.startsWith(articleDraftPrefix))keys.push(key);
  }
  for(const key of keys){
    const raw=localStorage.getItem(key),id=key.slice(articleDraftPrefix.length);
    if(!raw||!/^[\w-]{1,80}$/.test(id))continue;
    const d=parseArticleDraft(raw);
    if(!d)continue;
    const title=typeof d.title==='string'?d.title.replace(/[\u200b-\u200d\ufeff]/g,'').trim():'',html=typeof d.html==='string'?d.html:'';
    if(!hasArticleDraftContent(title,html)){
      try{localStorage.removeItem(key)}catch{}
      continue;
    }
    const text=plain(html).replace(/\s+/g,' ').trim();
    const excerpt=firstGraphemes(text,6);
    const bodyPreview=text?excerpt.preview+(excerpt.truncated?'…':''):'图片草稿';
    const label=title||bodyPreview;
    drafts.push({id,label,changed:draftChangedAt(d.changed)});
  }
  drafts.sort((a,b)=>(Number.isFinite(b.changed)?b.changed:0)-(Number.isFinite(a.changed)?a.changed:0));
  const list=$('#article-drafts');list.hidden=!drafts.length;
  list.innerHTML=drafts.map(d=>{
    const datetime=Number.isFinite(d.changed)?new Date(d.changed).toISOString():'';
    const timeMarkup='<time class="article-draft-time"'+(datetime?' datetime="'+datetime+'"':'')+'>最后编辑 · '+esc(formatDraftEditedAt(d.changed))+'</time>';
    return '<a href="article.html#edit/'+d.id+'" title="继续编辑：'+esc(d.label)+'" aria-label="继续编辑草稿 '+esc(d.label)+'"><span class="article-draft-icon">'+icon('pen')+'</span><span class="article-draft-copy"><span class="article-draft-label">'+esc(d.label)+'</span>'+timeMarkup+'</span></a>'
  }).join('')
}
function refreshRecords(){
  activeDate=dateKey(new Date());
  const version=entryDataVersion();
  if(recordsVersion===version)return records;
  records=entries();
  recordsVersion=version;
  recordsById=new Map(records.map(record=>[record.id,record]));
  return records;
}
function renderHomeOverview(){
  const today=records.filter(r=>dateKey(r.at)===activeDate);
  const todaySignature=[entryDataVersion(),activeDate].join('|');
  if($('#today-list').dataset.renderSignature!==todaySignature){
    $('#today-count').textContent=today.length;
    $('#today-list').innerHTML=today.length?today.map(entry).join(''):empty('今天的第一页，等你写下','写一条手记，或点击速记，记录就会出现在这里。');
    $('#today-list').dataset.renderSignature=todaySignature;
    decorateEntries($('#today-list'));
  }
  const lastMood=today.find(r=>r.type==='mood');document.querySelectorAll('.mood').forEach(b=>b.classList.toggle('active',Boolean(lastMood)&&plain(lastMood.html)===feelings[Number(b.dataset.mood)]));
  updateQuickCounts(today);
  renderHomeLedgerQuick($('#home-ledger-quick'),{notify:toast,navigate});
  renderArticleDrafts();renderCal();renderMoments();
}
function renderRecords(){
  refreshRecords();
  if(view==='home')renderHomeOverview();
  else if(view==='stats')renderStats();
  else if(view==='inbox')renderMoments();
  else if(view==='memories')renderMemoryPage($('#memories'),memoryCallbacks);
  else if($('#archive-list'))renderArchiveList()
}
const memoryCallbacks={notify:toast, refresh:()=>{refreshRecords();renderMemoryPage($('#memories'),memoryCallbacks)}, openRecord:(r)=>{navigate('history',dateKey(r.at));requestAnimationFrame(()=>document.querySelector('#archive-list [data-id="'+CSS.escape(r.id)+'"]')?.scrollIntoView({block:'center'}))}, openLedger:(item)=>{navigate('ledger');focusLedgerRecord($('#ledger'),item,{notify:toast,confirmAction:askConfirm})}, dialog:openDialog, close:()=>dialog.close(), confirm:askConfirm};
function renderMoments(){
  const signature=String(entryDataVersion());
  if(signature===momentsSignature&&$('#task-list').childElementCount)return;
  momentsSignature=signature;
  const tasks=records.filter(r=>r.task&&!r.task.done);
  $('#task-list').innerHTML='<h3>待办 <small>'+tasks.length+'</small></h3>'+(tasks.length?tasks.map(r=>'<div class="moment-task"><button type="button" data-task-done="'+esc(r.id)+'" aria-label="完成待办">○</button><span>'+esc(plain(r.html))+'</span>'+(r.task.sourceId?'<button type="button" data-task-source="'+esc(r.task.sourceId)+'">来源</button>':'')+'</div>').join(''):'<p>还没有待办，想到的事可以先记在这里。</p>');
  const completed=records.filter(r=>r.task&&r.task.done);
  if(completed.length) $('#task-list').insertAdjacentHTML('beforeend','<details><summary>已完成 '+completed.length+'</summary>'+completed.map(r=>'<div class="moment-task"><button type="button" data-task-undo="'+esc(r.id)+'" aria-label="恢复待办">✓</button><span>'+esc(plain(r.html))+'</span></div>').join('')+'</details>');
  $('#task-list').querySelectorAll('[data-task-done]').forEach(b=>b.onclick=()=>safeAction(()=>{const r=entries().find(x=>x.id===b.dataset.taskDone);if(r){write({...r,task:{...r.task,done:true}});renderRecords();toast('待办已完成')}}));
  $('#task-list').querySelectorAll('[data-task-undo]').forEach(b=>b.onclick=()=>safeAction(()=>{const r=entries().find(x=>x.id===b.dataset.taskUndo);if(r){write({...r,task:{...r.task,done:false}});renderRecords();toast('已恢复待办')}}));
  $('#task-list').querySelectorAll('[data-task-source]').forEach(b=>b.onclick=()=>{const r=entries().find(x=>x.id===b.dataset.taskSource);if(r)navigate('history',dateKey(r.at));else toast('原记录已删除')});
}
function saveInbox(task=false){safeAction(()=>{const input=$('#inbox-text'),text=input.value.trim();if(!text){toast('先写点内容吧');input.focus();return}create('note',esc(text).replace(/\n/g,'<br>'),task?{task:{done:false}}:{});input.value='';renderRecords();toast(task?'已加入待办':'已存入随手记')})}
$('#inbox-form').addEventListener('submit',e=>{e.preventDefault();saveInbox()});
$('#inbox-task').addEventListener('click',()=>saveInbox(true));
function renderArchive(){
  const options=Object.entries(types).filter(([t])=>!places[view][2]||places[view][2].includes(t));
  $('#archive').innerHTML='<h1 class="archive-title">'+places[view][0]+'</h1><div class="archive-controls"><input class="field" id="query" type="search" aria-label="搜索当前记录" placeholder="搜索记录内容"><input class="field" style="flex:0 1 auto" type="date" id="date-filter" aria-label="按日期筛选" value="'+esc(dayFilter)+'"><select aria-label="按记录类型筛选" id="type-filter"><option value="">全部类型</option>'+options.map(([id,text])=>'<option value="'+id+'">'+text+'</option>').join('')+'</select><button class="secondary" id="clear-filters">重置</button></div><div id="archive-list"></div>';
  $('#query').oninput=e=>{
    query=e.target.value;
    clearTimeout(archiveSearchTimer);
    archiveSearchTimer=setTimeout(renderArchiveList,110)
  };
  $('#date-filter').oninput=e=>{dayFilter=e.target.value;renderArchiveList();renderCal()};
  $('#type-filter').onchange=e=>{typeFilter=e.target.value;renderArchiveList()};
  $('#clear-filters').onclick=()=>navigate(view);renderArchiveList()
}
function renderArchiveList(){
  const needle=query.trim().toLocaleLowerCase();
  const rows=records.filter(r=>(view!=='favorites'||r.fav)&&(!places[view][2]||places[view][2].includes(r.type))&&(!typeFilter||r.type===typeFilter)&&(!dayFilter||dateKey(r.at)===dayFilter)&&(!needle||searchText(r).includes(needle)));
  let last='',html='';for(const r of rows){const date=dateKey(r.at);if(date!==last){html+='<h3 class="date-title">'+date+'</h3>';last=date}html+=entry(r)}
  $('#archive-list').innerHTML=html||empty(view==='favorites'?'还没有匹配的收藏':'这里还没有匹配的记录',view==='favorites'?'点记录上的书签，就可以在这里回看。':'调整筛选条件，或回到今日总览写下一条记录。')
  decorateEntries($('#archive-list'));
}
function renderStats(){
  renderStatsPage($('#stats'),records,statsMonth);
}
function actionFailed(error){
  toast(error?.name==='QuotaExceededError'?'本机存储空间不足，请先导出备份':'操作未完成，请检查浏览器存储或备份文件');
  return null;
}
function safeAction(fn){
  try{
    const result=fn();
    if(result&&typeof result.then==='function')return result.catch(actionFailed);
    return result;
  }catch(error){return actionFailed(error)}
}
function recordQuick(type,text,extra={}){safeAction(()=>{create(type,esc(text),extra);renderRecords();toast('已记录 · '+text)})}
function moodIcon(i){
  const mouths=['M9 21q7-8 14 0','M10 20q6-3 12 0','M10 20q6 2 12 0','M9 18q7 9 14 0','M9 18q7 12 14 0z'];
  const eyes=i===4?'<path d="M8 13q2-3 4 0m8 0q2-3 4 0"/>':'<circle cx="10.5" cy="13" r="1" fill="currentColor"/><circle cx="21.5" cy="13" r="1" fill="currentColor"/>';
  return '<svg viewBox="0 0 32 32" aria-hidden="true" style="color:'+colors[i][1]+'"><circle cx="16" cy="16" r="14" fill="'+colors[i][0]+'" stroke="currentColor" stroke-width="1.3"/><g stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round">'+eyes+'<path d="'+mouths[i]+'"/></g></svg>'
}
function renderButtons(){
  $('#editor-tabs').innerHTML=tabs.map(([t,g])=>'<button class="tab" data-tab="'+t+'" aria-pressed="'+(activeTab===t)+'">'+icon(g)+types[t]+'</button>').join('');
  $('#quick-actions').innerHTML=quick.map(([t,g,tone,light,edge])=>'<button class="quick" data-quick="'+t+'" style="--tone:'+tone+';--light:'+light+';--edge:'+edge+'">'+icon(g)+'<span class="quick-copy"><span>'+types[t]+'</span><small class="quick-count">今日 0 次</small></span><span class="tiny-plus">+</span></button>').join('');
  $('#moods').innerHTML=feelings.map((v,i)=>'<button class="mood" data-mood="'+i+'">'+moodIcon(i)+v+'</button>').join('');
  moodButtons.innerHTML=moodPickerMarkup(currentMood);
  $('#smart').setAttribute('aria-pressed',smart)
}
function updateQuickCounts(today=records.filter(r=>dateKey(r.at)===dateKey(new Date()))){
  document.querySelectorAll('#quick-actions [data-quick]').forEach(button=>{
    const events=today.filter(record=>record.type===button.dataset.quick);
    const count=button.querySelector('.quick-count');
    if(count)count.textContent='今日 '+events.length+' 次';
    button.title=events[0]?'今日 '+events.length+' 次，最近 '+clock(events[0].at):'今日还没有记录';
  })
}
function countWords(){
  const count=Array.from(editor.textContent.replace(/[\s\u200b-\u200d\ufeff]/g,'')).length;
  $('#word-count').textContent=count+' 字';
  return count
}
let draftStateLabel=null;
let draftStateValue='';
function draftInfo(label){
  if(label===draftStateValue)return;
  if(!draftStateLabel){
    $('#draft-state').innerHTML=icon('shield')+'<span data-draft-label></span>';
    draftStateLabel=$('#draft-state [data-draft-label]');
  }
  draftStateLabel.textContent=label;
  draftStateValue=label;
}
function editorHasContent(){
  return Boolean(editor.textContent.replace(/[\u200b-\u200d\ufeff]/g,'').trim()||editor.querySelector('img[data-media-id]'))
}
function applyEditorStyle(){
  currentStyle=applyDocumentStyle(editorSurface,currentStyle,lightStyleBase);
  document.querySelectorAll('[data-editor-font]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.editorFont===currentStyle.font)));
  document.querySelectorAll('[data-editor-bg]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.editorBg===currentStyle.background)));
  document.querySelectorAll('[data-style-range]').forEach(input=>{
    const key=input.dataset.styleRange;input.value=currentStyle[key];
    const output=document.querySelector('[data-style-output="'+key+'"]');
    if(output)output.textContent=key==='lineHeight'?Number(currentStyle[key]).toFixed(2)
      :key==='letterSpacing'?Number(currentStyle[key]).toFixed(3)
      :key==='fontSize'?String(Math.round(Number(currentStyle[key])))
      :Number(currentStyle[key]).toFixed(1)
  });
}
function applyDraftMeta(){
  applyEditorStyle();
  updateMoodPicker(moodButtons,currentMood);
  updateContextButton(contextButton,currentContext);
}
function readLightDraft(tab){
  const raw=localStorage.getItem('daylog:draft:'+tab);
  if(!raw)return null;
  try{
    const parsed=JSON.parse(raw);
    if(parsed&&typeof parsed==='object'&&typeof parsed.html==='string'){
      return {html:parsed.html,context:parsed.context||null,mood:parsed.mood,style:parsed.style}
    }
  }catch{}
  return {html:raw,context:null,mood:null,style:null}
}
function storeDraft(){
  clearTimeout(draftSaveTimer);draftSaveTimer=0;
  const raw=editor.innerHTML,hasContent=editorHasContent();
  if(!hasContent&&raw.replace(/<br\s*\/?>|<\/?(?:div|p)(?:\s[^>]*)?>/gi,'').trim())editor.replaceChildren();
  const count=countWords();
  const imageCount=editor.querySelectorAll('img[data-media-id]').length;
  try{
    if(hasContent)localStorage.setItem('daylog:draft:'+activeTab,JSON.stringify({html:cleanHTML(raw),context:currentContext,mood:currentMood,style:currentStyle,changed:Date.now()}));
    else localStorage.removeItem('daylog:draft:'+activeTab);
    draftInfo(hasContent?(count?'草稿已保存 · '+clock(Date.now()):imageCount+' 张图片已保存'):'本机草稿')
  }
  catch{draftInfo('草稿存储失败，请导出或复制正文')}
}
function scheduleDraftSave(){
  clearTimeout(draftSaveTimer);
  draftSaveTimer=setTimeout(storeDraft,480);
}
function scheduleSmartType(){
  if(!smart)return;
  clearTimeout(smartTypeTimer);
  smartTypeTimer=setTimeout(()=>{
    smartTypeTimer=0;
    if(smart)smartType(editor,true);
  },72);
}
function flushDraftSave(){
  if(!draftSaveTimer)return;
  clearTimeout(draftSaveTimer);
  draftSaveTimer=0;
  storeDraft();
}
function selectTab(tab,focus=true){
  if(tab!==activeTab){
    clearTimeout(smartTypeTimer);
    smartTypeTimer=0;
    flushDraftSave();
  }
  activeTab=tab;$('#open-deep').href='article.html#new/'+tab;localStorage.setItem('daylog:tab',tab);
  const draft=readLightDraft(tab)||{html:'',context:null,mood:null,style:null};
  editor.innerHTML=cleanHTML(draft.html||'');
  currentContext=normalizeContext(draft.context);
  currentMood=normalizeMood(draft.mood);
  currentStyle=normalizeStyle(draft.style,lightStyleBase);
  editor.dataset.placeholder=placeholders[tab];
  $('#editor-tabs').querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',tab===b.dataset.tab));
  applyDraftMeta();
  hydrateMedia(editor).catch(()=>null);
  const n=countWords();draftInfo(editorHasContent()?(n?'已恢复草稿':'图片草稿已恢复'):'本机草稿');if(focus)editor.focus()
}
async function locateWeather(){
  if(locationBusy)return;
  locationBusy=true;updateContextButton(contextButton,null,'loading');
  contextButton.innerHTML=icon('weather')+'<span>正在定位并获取天气…</span>';
  try{
    currentContext=await requestRecordContext();
    applyDraftMeta();storeDraft();
    toast(currentContext?.stale
      ? (currentContext.cacheUsed
        ? '定位未完成，已使用上次地点和天气'
        : '已获取当前位置，部分天气信息暂不可用')
      : '已记录当前地点和天气');
  }catch(error){
    contextButton.innerHTML=icon('pin')+'<span>定位天气</span>';
    contextButton.dataset.state='error';
    toast(error instanceof Error?error.message:'定位天气获取失败');
  }finally{locationBusy=false}
}
async function addImages(files){
  const selected=Array.from(files||[]).filter(file=>file.type.startsWith('image/'));
  if(!selected.length)return;
  if(pendingPhotos)return;
  const room=12-editor.querySelectorAll('img[data-media-id]').length;
  if(room<=0){toast('一条记录最多添加 12 张图片');return}
  pendingPhotos++;$('#save').disabled=true;$('#pick-photo').disabled=true;$('#take-photo').disabled=true;document.querySelectorAll('#editor-tabs button').forEach(b=>b.disabled=true);draftInfo('照片正在处理，请稍候');
  try{
    const result=await addImagesToEditor(editor,selected.slice(0,room));
    const notes=[];
    if(result.added)notes.push('已添加 '+result.added+' 张图片');
    if(result.failed)notes.push(result.failed+' 张未能处理');
    if(selected.length>room)notes.push('仅保留前 '+room+' 张，单条记录最多 12 张');
    if(notes.length)toast(notes.join('；'));
  }catch(error){toast(error instanceof Error?error.message:'图片添加失败，请检查本机存储空间')}finally{pendingPhotos--;$('#save').disabled=pendingPhotos>0;if(!pendingPhotos){$('#pick-photo').disabled=false;$('#take-photo').disabled=false;document.querySelectorAll('#editor-tabs button').forEach(b=>b.disabled=false);storeDraft()}}
}
async function setCustomBackground(file){
  if(!file)return;
  try{
    const asset=await saveImageAsset(file,{kind:'background'});
    currentStyle=normalizeStyle({...currentStyle,background:'custom',backgroundAssetId:asset.id},lightStyleBase);
    applyEditorStyle();storeDraft();toast('自定义背景已应用');
  }catch(error){toast(error instanceof Error?error.message:'背景图保存失败')}
}
let pendingPhotos=0;
let composing=false;
editor.addEventListener('compositionstart',()=>{composing=true});
editor.addEventListener('compositionend',()=>{composing=false;smartType(editor,smart);storeDraft()});
editor.oninput=e=>{
  const isComposing=e.isComposing||composing;
  if(!isComposing)scheduleSmartType();
  scheduleDraftSave();
};
editor.addEventListener('blur',flushDraftSave);
editor.addEventListener('paste',event=>{
  const files=firstImageFiles(event.clipboardData);
  if(files.length){event.preventDefault();addImages(files)}
  else pastePlain(event)
});
editor.addEventListener('dragover',event=>{
  if(firstImageFiles(event.dataTransfer).length){event.preventDefault();editor.classList.add('is-dragging-image')}
});
editor.addEventListener('dragleave',()=>editor.classList.remove('is-dragging-image'));
editor.addEventListener('drop',event=>{
  event.preventDefault();editor.classList.remove('is-dragging-image');
  const files=firstImageFiles(event.dataTransfer);
  if(files.length)addImages(files)
});
$('#smart').onclick=()=>{smart=!smart;localStorage.setItem('daylog:smart',smart?'on':'off');$('#smart').setAttribute('aria-pressed',smart);toast(smart?'智能排版已开启：段首“结论：”和 **重点** 会自动加粗':'智能排版已关闭')};
document.querySelectorAll('[data-format]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>{editor.focus();const cmd=b.dataset.format;
  if(cmd==='quote'){document.execCommand('formatBlock',false,getSelection().anchorNode?.parentElement?.closest('blockquote')?'div':'blockquote')}else document.execCommand(cmd,false,null);storeDraft()
}});
contextButton.onclick=locateWeather;
moodButtons.addEventListener('click',event=>{
  const button=event.target.closest('[data-entry-mood]');
  if(!button)return;
  const next=Number(button.dataset.entryMood);
  currentMood=currentMood===next?null:next;
  updateMoodPicker(moodButtons,currentMood);storeDraft();
});
document.querySelectorAll('[data-editor-font]').forEach(button=>{
  button.onclick=()=>{currentStyle=normalizeStyle({...currentStyle,font:button.dataset.editorFont},lightStyleBase);applyEditorStyle();storeDraft()}
});
document.querySelectorAll('[data-editor-bg]').forEach(button=>{
  button.onclick=()=>{currentStyle=normalizeStyle({...currentStyle,background:button.dataset.editorBg,backgroundAssetId:button.dataset.editorBg==='custom'?currentStyle.backgroundAssetId:''},lightStyleBase);applyEditorStyle();storeDraft()}
});
document.querySelectorAll('[data-style-range]').forEach(input=>{
  input.oninput=()=>{
    currentStyle=normalizeStyle({...currentStyle,[input.dataset.styleRange]:Number(input.value)},lightStyleBase);
    applyEditorStyle();scheduleDraftSave()
  }
});
function openPhotoPicker(input){
  storeDraft();
  input.click();
}
$('#pick-photo').onclick=()=>openPhotoPicker($('#photo-picker'));
$('#take-photo').onclick=()=>openPhotoPicker($('#camera-picker'));
$('#photo-picker').onchange=async event=>{await addImages(event.target.files);event.target.value=''};
$('#camera-picker').onchange=async event=>{await addImages(event.target.files);event.target.value=''};
$('#background-picker-button').onclick=()=>$('#background-picker').click();
$('#background-picker').onchange=async event=>{await setCustomBackground(event.target.files[0]);event.target.value=''};
function save(){
  if(pendingPhotos)return;composing=false;if(!editorHasContent()){toast('先写下文字或添加一张图片');editor.focus();return}
  safeAction(()=>{
    create(activeTab,smart?formatHTML(editor.innerHTML):cleanHTML(editor.innerHTML),{context:currentContext,mood:currentMood,style:currentStyle});
    editor.replaceChildren();currentContext=null;currentMood=null;applyDraftMeta();storeDraft();renderRecords();
    cleanupUnreferencedMedia(entries(),storedDrafts()).catch(()=>null);
    toast('已保存到今日时间线')
  })
}
$('#save').onclick=save;$('#all-entries').onclick=()=>navigate('history');
function editRecord(r){
  openDialog('编辑记录','<label class="when">事件时间<input class="field" id="edit-when" required type="datetime-local" value="'+dateKey(r.at)+'T'+clock(r.at)+'"></label><label class="when">地点<input class="field" id="edit-place" maxlength="80" value="'+esc(r.context?.place||'')+'" placeholder="例如：杭州"></label><div id="edit-text" class="edit-box" contenteditable="true" role="textbox" aria-label="编辑记录正文">'+r.html+'</div><div class="dialog-actions"><button class="secondary" id="cancel-edit">取消</button><button class="primary" id="apply-edit">保存修改</button></div>');
  const box=$('#edit-text');
  const addedMediaIds=[];
  applyDocumentStyle(box,r.style,lightStyleBase);
  hydrateMedia(box).catch(()=>null);
  async function addEditImages(files){
    const selected=firstImageFiles({files});
    if(!selected.length)return;
    const before=new Set(Array.from(box.querySelectorAll('img[data-media-id]'),image=>image.dataset.mediaId));
    try{
      await addImagesToEditor(box,selected);
      toast('已添加图片');
    }catch(error){
      toast(error instanceof Error?error.message:'图片添加失败');
    }finally{
      box.querySelectorAll('img[data-media-id]').forEach(image=>{
        if(!before.has(image.dataset.mediaId)&&!addedMediaIds.includes(image.dataset.mediaId))addedMediaIds.push(image.dataset.mediaId);
      });
    }
  }
  box.addEventListener('paste',event=>{
    const files=firstImageFiles(event.clipboardData);
    if(files.length){event.preventDefault();addEditImages(files)}else pastePlain(event)
  });
  box.addEventListener('drop',event=>{
    const files=firstImageFiles(event.dataTransfer);
    if(!files.length){event.preventDefault();return}
    event.preventDefault();addEditImages(files)
  });
  dialogCleanup=()=>deleteMediaAssets(addedMediaIds).catch(()=>null);
  $('#cancel-edit').onclick=()=>dialog.close();
  $('#apply-edit').onclick=()=>{
    if(!hasMeaningfulContent(box.innerHTML)){box.focus();return}
    const when=$('#edit-when');if(!when.reportValidity())return;
    safeAction(()=>{
      const latest=entries().find(item=>item.id===r.id);if(!latest){dialog.close();renderRecords();toast('这条记录已删除');return}
      const at=when.value===dateKey(r.at)+'T'+clock(r.at)?r.at:new Date(when.value).toISOString();
      write({...latest,at,context:$('#edit-place').value.trim()?normalizeContext({...latest.context,place:$('#edit-place').value.trim()}):null,html:smart?formatHTML(box.innerHTML):cleanHTML(box.innerHTML)});
      const refs=referencedMediaIds(entries(),storedDrafts());
      deleteMediaAssets(addedMediaIds.filter(id=>!refs.has(id))).catch(()=>null);
      dialogCleanup=null;dialog.close();renderRecords();toast('修改已保存')
    })
  }
}
function openSearch(){
  openDialog('搜索记录','<input class="field" type="search" id="global-query" placeholder="搜索内容、地点或记录类型…" aria-label="搜索全部记录"><div class="search-results" id="search-results"></div>');
  const input=$('#global-query');function list(){const value=input.value.trim().toLowerCase(),matches=records.filter(r=>searchText(r).includes(value));
    $('#search-results').innerHTML=matches.slice(0,80).map(r=>r.mode==='article'?articleLink(r,'read','<small>'+dateKey(r.at)+' · '+types[r.type]+' · 长文</small>'+esc(articleName(r)),'search-item'):'<button class="search-item" data-result="'+r.id+'"><small>'+dateKey(r.at)+' '+clock(r.at)+' · '+types[r.type]+'</small>'+esc(plain(r.html).slice(0,100)||'图片日记')+'</button>').join('')||'<p>'+(value?'没有找到匹配的记录':'写下第一条记录后，即可在这里搜索。')+'</p>'
  }input.oninput=list;list();input.focus()
}
$('#search-open').onclick=openSearch;
function validBackupDraft(item){
  if(!item||typeof item.key!=='string'||!item.value||typeof item.value.html!=='string')throw new Error('backup draft format');
  const isArticle=item.key.startsWith(articleDraftPrefix)
  const isLight=item.key.startsWith(lightDraftPrefix)
  if(!isArticle&&!isLight)throw new Error('backup draft key')
  const suffix=item.key.slice((isArticle?articleDraftPrefix:lightDraftPrefix).length)
  if(!/^[\w-]{1,80}$/.test(suffix))throw new Error('backup draft id')
  const source=item.value
  if(isArticle&&!hasArticleDraftContent(source.title,source.html))return null
  const value={html:cleanHTML(source.html)}
  if(isArticle){
    value.title=typeof source.title==='string'?source.title.slice(0,160):''
    value.type=['note','trade','reflect','quote'].includes(source.type)?source.type:'note'
    value.when=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(source.when||'')?source.when:''
    value.initialAt=Number.isFinite(new Date(source.initialAt).getTime())?new Date(source.initialAt).toISOString():new Date().toISOString()
    value.baseRevision=typeof source.baseRevision==='string'?source.baseRevision:''
    value.stamp=typeof source.stamp==='string'?source.stamp:''
  }
  const context=normalizeContext(source.context);if(context)value.context=context
  const mood=normalizeMood(source.mood);if(mood!==null)value.mood=mood
  if(source.style&&typeof source.style==='object')value.style=normalizeStyle(source.style,DEFAULT_STYLE)
  value.changed=Number.isFinite(Number(source.changed))?Number(source.changed):Date.now()
  return {key:item.key,value}
}
async function importBackupData(data,statusElement){
  const addedIds=[],addedDraftKeys=[];
  const lifeSnapshot=snapshotLifeStorage();
  let importedMediaIds=[],missingMediaCount=0,lifeChanged=false,lifeImport=null;
  try{
    if(data.app!=='daylog'||![1,2,3,4].includes(data.version)||!Array.isArray(data.entries))throw new Error('backup format');
    const incoming=data.entries.map(validEntry);
    const incomingDrafts=data.version>=3&&Array.isArray(data.drafts)?data.drafts.map(validBackupDraft).filter(Boolean):[];
    if(data.version>=3&&!Array.isArray(data.drafts))throw new Error('backup drafts missing');
    const incomingLife=data.version>=4?normaliseLifeBackup(data.life):null;
    if(data.version>=2){
      if(!Array.isArray(data.media))throw new Error('backup media missing');
      const provided=new Set(data.media.map(item=>String(item?.id||'')));
      const missing=Array.from(referencedMediaIds(incoming,incomingDrafts.map(item=>item.value))).filter(id=>!provided.has(id));
      missingMediaCount=missing.length;
      const declared=new Set(Array.isArray(data.missingMedia)?data.missingMedia.map(String):[]);
      const undeclared=missing.filter(id=>!declared.has(id));
      if(data.version===2&&missing.length)throw new Error('backup media incomplete');
      if(data.version>=3&&undeclared.length)throw new Error('backup media incomplete');
      importedMediaIds=(await importMediaAssets(data.media)).addedIds;
    }
    const existing=new Set(entries({includeSpecial:true}).map(record=>record.id));
    for(const record of incoming){
      if(existing.has(record.id))continue;
      write(record);existing.add(record.id);addedIds.push(record.id);
    }
    for(const draft of incomingDrafts){
      if(localStorage.getItem(draft.key)!==null)continue;
      localStorage.setItem(draft.key,JSON.stringify(draft.value));addedDraftKeys.push(draft.key);
    }
    if(incomingLife){
      lifeChanged=true;
      lifeImport=mergeLifeBackup(incomingLife);
    }
    const lifeText=lifeImport
      ? '，并合并 '+(lifeImport.profileAdded?1:0)+' 份生日资料、'+lifeImport.weightsAdded+' 条体重、'+lifeImport.ledgerAdded+' 笔账目、'+lifeImport.quickLedgerAdded+' 个快捷账目、'+(lifeImport.peopleAdded+lifeImport.peopleUpdated)+' 位重要人物、'+(lifeImport.periodsAdded+lifeImport.periodsUpdated)+' 次生理期记录、'+lifeImport.stockTradesAdded+' 笔股票交易'
      : '';
    statusElement.textContent='恢复 '+addedIds.length+' 条记录、'+addedDraftKeys.length+' 份草稿'+lifeText+'，跳过 '
      +(incoming.length-addedIds.length)+' 条重复记录'+(missingMediaCount?'；另有 '+missingMediaCount+' 张图片在原备份中已标记缺失。':'。');
    renderRecords();
    if(['wellness','ledger','portfolio'].includes(view)&&data.version>=4)navigate(view);
    return {addedIds,addedDraftKeys,importedMediaIds,missingMediaCount,incomingCount:incoming.length,lifeImport};
  }catch(error){
    for(const id of addedIds)remove(id);
    for(const key of addedDraftKeys)localStorage.removeItem(key);
    if(lifeChanged)restoreLifeStorage(lifeSnapshot);
    const remaining=referencedMediaIds(entries(),storedDrafts());
    await deleteMediaAssets(importedMediaIds.filter(id=>!remaining.has(id))).catch(()=>null);
    statusElement.textContent='导入未完成，未新增记录。请检查备份是否完整、图片格式和本机存储空间。';
    renderRecords();
    throw error;
  }
}
function cloudTime(value){
  const date=new Date(value||'');
  if(!value||!Number.isFinite(date.getTime()))return '尚未完成';
  return date.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
}
async function copyText(value){
  if(navigator.clipboard?.writeText){
    await navigator.clipboard.writeText(value);
    return;
  }
  const input=document.createElement('textarea');
  input.value=value;input.style.position='fixed';input.style.opacity='0';
  document.body.append(input);input.select();
  const copied=document.execCommand('copy');
  input.remove();
  if(!copied)throw new Error('copy failed');
}
function openBackup(){
  const localLife=lifeCounts(getLifeBackupData());
  const cloudState=getJournalCloudState();
  openDialog('我的手记本',`
    <section class="cloud-backup" aria-labelledby="cloud-title">
      <div class="cloud-backup-head">
        <span class="cloud-mark">${icon('shield')}</span>
        <div>
          <b id="cloud-title">GitHub 加密备份</b>
          <p>手记、图片、体重、账目等内容先在设备内加密，再直接写入 baige740/daylog 的 journal-backups 分支。</p>
        </div>
        <span class="cloud-phase" id="cloud-phase">准备中</span>
      </div>
      <div class="cloud-summary" id="cloud-summary"></div>
      <div class="cloud-location" id="cloud-location"></div>
      <details class="cloud-auth" id="github-auth"${cloudState.githubReady?'':' open'}>
        <summary>
          <span>GitHub 授权</span>
          <span class="cloud-auth-state" id="github-auth-state">${cloudState.githubReady?'已连接':'未连接'}</span>
        </summary>
        <div class="cloud-auth-body">
          <p>令牌只保存在当前浏览器，不会写入备份文件。为 baige740/daylog 创建一个只有 Contents: Read and write 权限的细粒度令牌，保存一次后即可一键备份。</p>
          <a class="cloud-token-link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">创建 GitHub 细粒度令牌</a>
          <p class="cloud-token-help">Repository access 选择 Only select repositories，并勾选 baige740/daylog；Repository permissions 将 Contents 设为 Read and write。</p>
          <label class="field-label" for="github-token">GitHub 个人访问令牌</label>
          <input class="field cloud-token-input" id="github-token" type="password" autocomplete="new-password" spellcheck="false" placeholder="${cloudState.githubReady?'已保存，粘贴新令牌可替换':'粘贴令牌，例如 github_pat_…'}">
          <div class="backup-row cloud-auth-actions">
            <button class="primary" id="save-github-token">${icon('shield')}验证并保存</button>
            <button class="secondary" id="disconnect-github"${cloudState.githubReady?'':' hidden'}>断开授权</button>
          </div>
        </div>
      </details>
      <div class="cloud-code-box">
        <label for="cloud-code">换手机恢复码</label>
        <code id="cloud-code"></code>
      </div>
      <div class="backup-row cloud-actions">
        <button class="primary" id="cloud-now">${icon('upload')}立即备份</button>
        <button class="secondary" id="copy-code">复制恢复码</button>
        <button class="secondary" id="download-code">${icon('download')}保存恢复码</button>
      </div>
      <details class="cloud-restore">
        <summary>换手机或从 GitHub 恢复</summary>
        <p>粘贴之前保存的恢复码。备份会与这台设备已有记录合并，重复内容自动跳过。</p>
        <label class="field-label" for="restore-code">备份恢复码</label>
        <textarea class="field" id="restore-code" rows="3" autocomplete="off" spellcheck="false" placeholder="DAYLOG1.…"></textarea>
        <button class="primary" id="restore-cloud">${icon('download')}从 GitHub 恢复</button>
      </details>
      <div id="backup-status" class="backup-status" role="status" aria-live="polite"></div>
    </section>
    <section class="local-backup">
      <div class="backup-section-head">
        <b>本机 JSON 备份</b>
        <span>${records.length} 条记录 · ${localLife.weightCount} 次体重 · ${localLife.ledgerCount} 笔账目 · ${localLife.quickLedgerCount} 个快捷 · ${localLife.peopleCount} 位重要人物 · ${localLife.periodCount} 次生理期 · ${localLife.stockTradeCount} 笔股票交易</span>
      </div>
      <p>需要自己保存备份文件时，可导出全部草稿、照片、自定义背景、体重、账目、快捷模板、重要人物、纪念日、生理期及股票交易。导入时已有内容会自动跳过或合并更新。</p>
      <div class="backup-row">
        <button class="secondary" id="export">${icon('download')}导出文件</button>
        <button class="secondary" id="import">${icon('upload')}导入文件</button>
        <input type="file" id="backup-file" hidden accept=".json,application/json">
      </div>
    </section>
    <section class="local-backup">
      <div class="backup-section-head"><b>访问安全</b><span>当前版本 ${appVersion}</span></div>
      <p>访问密码只在本机校验，不会随备份上传。手机上可从浏览器菜单添加到主屏幕。</p>
      <div class="backup-row">
        <button class="secondary" id="change-password">修改访问密码</button>
        <button class="secondary" id="lock-now">立即锁定</button>
      </div>
    </section>
  `);
  const backupStatus=$('#backup-status');
  const cloudPhase=$('#cloud-phase'),cloudSummary=$('#cloud-summary'),cloudCode=$('#cloud-code');
  const cloudLocation=$('#cloud-location'),githubAuth=$('#github-auth'),githubAuthState=$('#github-auth-state');
  const stateLabels={uploading:'正在写入 GitHub',success:'GitHub 已更新',current:'GitHub 已是最新',error:'备份失败',empty:'等待首次记录',restored:'恢复完成',code:'恢复码已切换',connected:'GitHub 已连接',disconnected:'未连接'};
  const renderCloud=detail=>{
    if(!dialog.open||!cloudPhase)return;
    const state={...getJournalCloudState(),...(detail?.config||{})};
    const phase=detail?.phase||(state.lastError?'error':state.lastSuccess?'success':'empty');
    cloudPhase.dataset.phase=phase;
    cloudPhase.textContent=stateLabels[phase]||'等待首次备份';
    const githubReady=state.githubReady===true;
    githubAuthState.textContent=githubReady?'已连接':'未连接';
    githubAuthState.dataset.connected=githubReady?'true':'false';
    $('#disconnect-github').hidden=!githubReady;
    const recordsText=(Number(state.recordCount)||0)+' 条记录';
    const draftsText=(Number(state.draftCount)||0)+' 份草稿';
    const mediaText=(Number(state.mediaCount)||0)+' 张图片';
    const lifeText=(Number(state.weightCount)||0)+' 次体重';
    const ledgerText=(Number(state.ledgerCount)||0)+' 笔账目';
    const quickLedgerText=(Number(state.quickLedgerCount)||0)+' 个快捷';
    const peopleText=(Number(state.peopleCount)||0)+' 位人物';
    const periodText=(Number(state.periodCount)||0)+' 次生理期';
    const stockTradeText=(Number(state.stockTradeCount)||0)+' 笔股票交易';
    cloudSummary.textContent=(state.lastSuccess?'最近备份 '+cloudTime(state.lastSuccess)+' · ':'尚未完成 GitHub 备份 · ')+recordsText+' · '+draftsText+' · '+mediaText+' · '+lifeText+' · '+ledgerText+' · '+quickLedgerText+' · '+peopleText+' · '+periodText+' · '+stockTradeText;
    cloudSummary.title=detail?.message||state.lastMessage||state.lastError||'';
    cloudCode.textContent=state.recoveryCode;
    cloudLocation.replaceChildren();
    if(state.lastCommitUrl){
      const link=document.createElement('a');
      link.href=state.lastCommitUrl;
      link.target='_blank';
      link.rel='noopener';
      link.textContent='查看最近提交 '+(state.lastCommit||'').slice(0,7);
      cloudLocation.append(link);
    }else{
      cloudLocation.textContent='备份位置 baige740/daylog · journal-backups';
    }
  };
  const onCloudStatus=event=>renderCloud(event.detail);
  window.addEventListener('daylog:cloud-status',onCloudStatus);
  dialogCleanup=()=>window.removeEventListener('daylog:cloud-status',onCloudStatus);
  renderCloud();
  $('#save-github-token').onclick=async()=>{
    const button=$('#save-github-token'),input=$('#github-token'),token=input.value.trim();
    if(!token){input.focus();backupStatus.textContent='请先粘贴 GitHub 个人访问令牌。';return}
    button.disabled=true;backupStatus.textContent='正在验证 GitHub 令牌…';
    try{
      await connectGithubBackupToken(token);
      input.value='';githubAuth.open=false;
      backupStatus.textContent='GitHub 授权已验证，正在完成首次加密备份…';
      const result=await uploadJournalBackup({force:true});
      backupStatus.textContent=result.skipped
        ?result.message
        :'授权成功，加密备份已直接写入 GitHub。';
      renderCloud();
      toast('GitHub 备份已连接');
    }catch(error){
      backupStatus.textContent=error instanceof Error?error.message:'GitHub 授权失败，请检查令牌后重试。';
      renderCloud({phase:'error',message:backupStatus.textContent});
    }finally{button.disabled=false}
  };
  $('#disconnect-github').onclick=()=>{
    const state=disconnectGithubBackupToken();
    githubAuth.open=true;
    renderCloud({phase:'disconnected',config:state});
    backupStatus.textContent='已断开 GitHub 授权。本机记录和恢复码仍然保留。';
  };
  $('#cloud-now').onclick=async()=>{
    const button=$('#cloud-now');
    if(!getJournalCloudState().githubReady){
      githubAuth.open=true;
      $('#github-token').focus();
      backupStatus.textContent='请先在“GitHub 授权”中保存一次令牌，之后即可一键备份。';
      return;
    }
    button.disabled=true;backupStatus.textContent='正在整理手记、图片、体重、账目、快捷记账和股票交易，并在设备内加密…';
    try{
      const result=await uploadJournalBackup({force:true});
      backupStatus.textContent=result.skipped
        ?result.message
        :'加密备份已直接写入 GitHub 的 journal-backups 分支。';
      renderCloud({phase:'success'});
    }catch(error){
      backupStatus.textContent=error instanceof Error?error.message:'自动备份失败，联网后会自动重试。';
      renderCloud({phase:'error',message:backupStatus.textContent});
    }finally{button.disabled=false}
  };
  $('#copy-code').onclick=async()=>{
    try{
      await copyText(getJournalCloudState().recoveryCode);
      backupStatus.textContent='恢复码已复制。请放到密码管理器或只由自己保管的位置。';
    }catch{
      backupStatus.textContent='复制失败，请长按恢复码手动复制。';
    }
  };
  $('#download-code').onclick=()=>{
    const state=getJournalCloudState();
    const content=['日迹 Daylog 加密备份恢复码','',state.recoveryCode,'','请离线妥善保管。任何人取得这份恢复码，都可能读取你的加密备份。','GitHub 只保存无法阅读的 AES 加密密文。'].join('\n');
    const blob=new Blob([content],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='日迹-备份恢复码.txt';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    backupStatus.textContent='恢复码文件已下载，请放在只有你能访问的位置。';
  };
  $('#restore-cloud').onclick=async()=>{
    const button=$('#restore-cloud'),code=$('#restore-code').value.trim();
    if(!code){$('#restore-code').focus();backupStatus.textContent='请先粘贴完整的备份恢复码。';return}
    button.disabled=true;backupStatus.textContent='正在读取 GitHub 密文并验证恢复码…';
    try{
      const restored=await restoreJournalBackup(code,{activate:false});
      await importBackupData(restored.payload,backupStatus);
      replaceJournalSyncCode(restored.syncCode||code);
      backupStatus.textContent='GitHub 备份恢复完成，已切换为这份备份的恢复码。之后的新记录会继续自动备份。';
      renderCloud({phase:'restored'});
      toast('已从 GitHub 恢复手记');
    }catch(error){
      backupStatus.textContent=error instanceof Error?error.message:'GitHub 恢复失败，请检查恢复码和网络后重试。';
      renderCloud({phase:'error',message:backupStatus.textContent});
    }finally{button.disabled=false}
  };
  $('#export').onclick=()=>safeAction(async()=>{
    backupStatus.textContent='正在整理手记、图片、体重、账目、快捷记账和股票交易…';
    try{
      const {payload,counts}=await buildJournalBackup();
      const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='日迹-'+dateKey(new Date())+'.json';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      backupStatus.textContent='已导出 '+counts.records+' 条记录、'+counts.drafts+' 份草稿、'+counts.media+' 张图片、'+counts.weightCount+' 次体重、'+counts.ledgerCount+' 笔账目、'+counts.quickLedgerCount+' 个快捷账目、'+counts.peopleCount+' 位重要人物、'+counts.periodCount+' 次生理期和 '+counts.stockTradeCount+' 笔股票交易。'
        +(counts.missingMedia?' 另有 '+counts.missingMedia+' 张旧图片在当前浏览器中已缺失，备份会如实标记。':'');
    }catch(error){
      backupStatus.textContent='导出失败，请检查本机存储空间后重试。';
      throw error;
    }
  });
  $('#import').onclick=()=>$('#backup-file').click();
  $('#backup-file').onchange=async event=>{
    const file=event.target.files[0];if(!file)return;
    try{
      backupStatus.textContent='正在检查备份…';
      await importBackupData(JSON.parse(await file.text()),backupStatus);
    }catch{
      if(!backupStatus.textContent.startsWith('导入未完成'))backupStatus.textContent='导入失败，请检查备份文件后重试。';
    }finally{event.target.value=''}
  };
  $('#change-password').onclick=()=>{dialog.close();openPasswordSettings()};
  $('#lock-now').onclick=lockNow;
}
$('#profile').onclick=openBackup;
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  if(d.view)navigate(d.view);else if(d.tab)selectTab(d.tab);else if(d.quick)recordQuick(d.quick,types[d.quick]+'一次');else if(d.mood!==undefined)recordQuick('mood',feelings[Number(d.mood)]);
  else if(d.month){month.setMonth(month.getMonth()+Number(d.month));renderCal()}else if(d.day)navigate('history',d.day);
  else if(d.statDay)navigate('history',d.statDay);else if(d.statsMonth){statsMonth.setMonth(statsMonth.getMonth()+Number(d.statsMonth));renderStats()}
  else if(d.result){const r=records.find(r=>r.id===d.result);if(r)editRecord(r)}
  else if(d.action){
    const id=b.closest('[data-id]')?.dataset.id,r=entries().find(v=>v.id===id);if(!r){renderRecords();return}
    if(d.action==='people')openPeopleLink(r,{...memoryCallbacks,refresh:renderRecords});
    if(d.action==='task'){openDialog('从记录添加待办','<p>编辑要做的事情，保存后可从待办回到这条记录。</p><textarea id="task-from-entry" class="field" rows="3" maxlength="1000">'+esc(plain(r.html).slice(0,1000))+'</textarea><div class="dialog-actions"><button class="primary" id="task-from-save">加入待办</button></div>');$('#task-from-save').onclick=()=>safeAction(()=>{const text=$('#task-from-entry').value.trim();if(!text){toast('请填写待办内容');return}create('note',esc(text).replace(/\n/g,'<br>'),{task:{done:false,sourceId:r.id}});dialog.close();renderRecords();toast('已加入待办')});}
    if(d.action==='fav')safeAction(()=>{write({...r,fav:!r.fav});renderRecords();toast(r.fav?'已取消收藏':'已加入我的收藏')});
    if(d.action==='edit')editRecord(r);
    if(d.action==='delete'){openDialog('删除这条记录？','<p>'+esc(plain(r.html).slice(0,100)||'这条图片记录')+'</p><div class="dialog-actions"><button class="secondary" id="keep">保留记录</button><button class="secondary danger" id="erase">确认删除</button></div>');$('#keep').onclick=()=>dialog.close();$('#erase').onclick=()=>safeAction(()=>{remove(r.id);localStorage.removeItem(articleDraftPrefix+r.id);dialog.close();renderRecords();cleanupUnreferencedMedia(entries(),storedDrafts()).catch(()=>null);toast('记录已删除')})}
  }
});
document.addEventListener('keydown',e=>{if(e.isComposing)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSearch()}if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&document.activeElement===editor){e.preventDefault();save()}if(e.key==='Escape')setMenu(false)});
window.addEventListener('storage',e=>{if(!e.key||e.key.startsWith('daylog:entry:'))renderRecords();else if(e.key.startsWith(articleDraftPrefix))renderArticleDrafts();else if(e.key?.startsWith('daylog:life:'))renderHomeLedgerQuick($('#home-ledger-quick'),{notify:toast,navigate})});
function syncMobileSidebarCalendar(){
  const nav=sidebar.querySelector(':scope > nav'),foot=$('#side-foot'),calendar=$('#calendar');
  const mobile=mobileSidebarMedia.matches;
  if(mobile&&calendar.parentElement!==nav)nav.append(calendar);
  else if(!mobile&&calendar.parentElement!==foot)foot.prepend(calendar);
  setMenu(false);
}
mobileSidebarMedia.addEventListener?.('change',syncMobileSidebarCalendar);
syncMobileSidebarCalendar();
function changeDay(){if(activeDate!==dateKey(new Date())){headerDate();renderRecords()}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDraftSave();else{changeDay();if(view==='home')marketRefresh?.()}});setInterval(changeDay,30000);
window.addEventListener('pagehide',flushDraftSave);
window.addEventListener('daylog:before-update-reload',event=>{
  if(pendingPhotos||dialog.open||locationBusy||editor===document.activeElement||editor.contains(document.activeElement)){
    event.preventDefault();
    event.detail.allowed=false;
    event.detail.reason='正在处理记录';
    return;
  }
  flushDraftSave();
});
window.addEventListener('pageshow',()=>{if(view==='home')marketRefresh?.()});
paintIcons();headerDate();renderButtons();const lastTab=localStorage.getItem('daylog:tab');selectTab(tabs.some(([t])=>t===lastTab)?lastTab:'note',false);restoreRoute(history.state);startMarket(openDialog,toast).then(refresh=>{marketRefresh=refresh}).catch(()=>null);
$('#mobile-profile').onclick=openBackup;
cleanupUnreferencedMedia(entries(),storedDrafts()).catch(()=>null);
startJournalCloud();
if(consumeRecoveryNotice())toast('已使用找回词语进入，请在“我的手记本”中修改访问密码');
window.addEventListener('daylog:runtime-recovered',()=>toast('上次页面异常中断，本机草稿已恢复'));

