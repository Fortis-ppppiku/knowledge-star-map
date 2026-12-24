'use strict';
(async()=>{
const $=id=>document.getElementById(id), E=window.ENGLISH_DATA;
await KSMLibrary.ready;
KSMLibrary.apply(window.APP_DATA);
const A=await KSMAI.init(E);
const subjects={math:'数学二',heat:'传热学',english:'英语二',other:'其他'};
const causes=['概念不清','方法选择','计算失误','审题遗漏','步骤缺失','时间分配','记忆模糊','语法结构','证据定位','推断过度','未分类'];
const intervals=[1,3,7,14,30,60];
const nodes=new Map((window.APP_DATA?.nodes||[]).map(n=>[n.id,n]));
const main=$('main');
let db=null,writeQueue=Promise.resolve(),state,revision=0,storageStale=false,lastSaved='';
let app=new URLSearchParams(location.search).get('app')==='english'?'english':'review',view=app==='english'?'vocab':'dashboard';
let recordFilter={q:'',subject:'',cause:'',due:false,page:1},currentRecord=null,reviewQueue=[],reviewIndex=0,reviewRevealed=false,reviewAnswer='',reviewStart=0;
let vocabQueue=[],vocabIndex=0,vocabRevealed=false,vocabMode='meaning',vocabAnswer='',vocabDone=0;
let currentSentence=null,currentReading=null,currentWriting=null,activeTimer=null,currentImages=[],formDirty=false,pendingImport=null,toastTimer;
const datestr=(d=new Date())=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
function addDays(n){const d=new Date();d.setDate(d.getDate()+n);return datestr(d);}
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
const fmtTime=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
const fresh=()=>({version:1,records:[],vocab:{},customWords:[],sentences:{},readings:{},writing:{},events:[]});
function el(tag,attrs={},...children){
 const n=document.createElement(tag);
 for(const[k,v]of Object.entries(attrs)){
  if(v===undefined||v===null)continue;
  if(k==='class')n.className=v;else if(k==='text')n.textContent=v;else if(k.startsWith('on'))n.addEventListener(k.slice(2),v);
  else if(k==='checked')n.checked=!!v;else if(k==='value')n.value=v;else if(k==='disabled')n.disabled=!!v;else if(k==='hidden')n.hidden=!!v;else n.setAttribute(k,String(v));
 }
 for(const c of children.flat(Infinity)){if(c===null||c===undefined||c===false)continue;n.append(c instanceof Node?c:document.createTextNode(String(c)));}
 return n;
}
function math(tag,text,cls='prose'){const n=el(tag,{class:cls,text});renderMathInElement(n,{delimiters:[{left:'\\(',right:'\\)',display:false},{left:'\\[',right:'\\]',display:true}],throwOnError:false,strict:'ignore',trust:false});return n;}
function button(text,fn,cls='secondary',attrs={}){return el('button',{type:'button',class:cls,onclick:fn,...attrs},text);}
function toast(msg){clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').classList.add('show');toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3500);}
function event(type,label){state.events.unshift({id:uid(),type,label,date:datestr(),at:new Date().toISOString()});state.events=state.events.slice(0,1000);}
function isDue(item){return !item.due||item.due<=datestr();}
function dueLabel(date){return !date||date<=datestr()?'今天待复习':date+' 复习';}
function schedule(old={},grade){
 let stage=Number(old.stage)||0;
 if(grade===0)stage=0;else if(grade===2)stage=Math.min(stage+1,intervals.length);
 const days=grade===0?1:grade===1?Math.max(1,Math.min(3,intervals[Math.max(stage-1,0)])):intervals[Math.max(stage-1,0)];
 return{stage,due:addDays(days),interval:days};
}
try{
 db=await new Promise((resolve,reject)=>{const req=indexedDB.open('knowledge-study-hub',1);req.onupgradeneeded=()=>req.result.createObjectStore('kv');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('请关闭另一个版本的工作台后重试'));});
 const saved=await new Promise((resolve,reject)=>{const tx=db.transaction('kv','readonly'),store=tx.objectStore('kv'),r=store.get('state'),v=store.get('revision');tx.oncomplete=()=>resolve({payload:r.result,revision:Number(v.result)||0});tx.onerror=()=>reject(tx.error);});
 revision=saved.revision;state=saved.payload?validateState(saved.payload):fresh();lastSaved=JSON.stringify(state);
 if(await KSMStore.migrate(state)){if(!await persist())throw new Error('旧版附件迁移未保存，请导出备份');}
}catch(error){state=fresh();$('storage-status').textContent='暂不能保存';main.replaceChildren(el('div',{class:'notice warn'},'当前浏览器存储无法读取：'+error.message+'。为防止覆盖数据，本页停止写入。请退出无痕模式，或换普通Safari窗口后重试。'));return;}
function persist(){
 const serialized=JSON.stringify(state),snapshot=JSON.parse(serialized);
 const operation=writeQueue.then(()=>new Promise((resolve,reject)=>{
  if(serialized===lastSaved){resolve(true);return;}
  if(storageStale){reject(new Error('另一窗口已有新记录，请导出本页备份后刷新'));return;}
  const tx=db.transaction('kv','readwrite'),store=tx.objectStore('kv'),version=store.get('revision');let failure=null;
  version.onsuccess=()=>{
   if((Number(version.result)||0)!==revision){storageStale=true;failure=new Error('另一窗口已有新记录，请导出本页备份后刷新');tx.abort();return;}
   store.put(snapshot,'state');store.put(revision+1,'revision');
  };
  tx.oncomplete=()=>{revision++;lastSaved=serialized;resolve(true);};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(failure||tx.error||new Error('写入中止'));
 }));
 writeQueue=operation.catch(()=>false);
 return operation.catch(e=>{$('storage-status').textContent='保存失败 · 请导出';$('storage-alert').hidden=false;$('storage-alert-message').textContent='本页记录尚未写入：'+e.message+'。请导出备份后再刷新页面。';toast('未能写入本机：'+e.message+'。请立即导出备份。');return false;});
}
function validateState(raw){
 if(!raw||raw.version!==1||!Array.isArray(raw.records)||raw.records.length>5000)throw new Error('备份格式或记录数量不支持');
 const out=fresh();const safeText=(v,max=20000)=>typeof v==='string'?v.slice(0,max):'';
 const safeDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:datestr();
 const safePic=v=>typeof v==='string'&&v.length<6500000&&(/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=\r\n]+$/.test(v)||KSMStore.token(v))?v:null;
 const safeId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v)?v:uid();
 const reviewLog=items=>(Array.isArray(items)?items:[]).slice(0,100).map(h=>({id:safeId(h.id),at:safeText(h.at,40),date:safeDate(h.date),grade:[0,1,2].includes(h.grade)?h.grade:0,answer:safeText(h.answer),seconds:Math.max(0,Math.min(86400,Number(h.seconds)||0)),drawing:safePic(h.drawing)}));
 const recordIds=new Set();
 out.records=raw.records.map(r=>{
  if(!r||typeof r!=='object')throw new Error('错题记录无效');
  const id=safeId(r.id);if(recordIds.has(id))throw new Error('存在重复错题编号');recordIds.add(id);
  return{id,title:safeText(r.title,100)||'未命名错题',subject:Object.hasOwn(subjects,r.subject)?r.subject:'other',node:typeof r.node==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(r.node)?r.node:'',source:safeText(r.source,160),question:safeText(r.question,12000),attempt:safeText(r.attempt,12000),solution:safeText(r.solution,16000),action:safeText(r.action,300),causes:(Array.isArray(r.causes)?r.causes:[]).filter(c=>causes.includes(c)).slice(0,11),images:(Array.isArray(r.images)?r.images:[]).slice(0,3).map(safePic).filter(Boolean),created:safeDate(r.created),updated:safeDate(r.updated),due:safeDate(r.due),stage:Math.max(0,Math.min(6,Number(r.stage)||0)),history:reviewLog(r.history),originKey:safeText(r.originKey,100)};
 });
 const customIds=new Set(),wordNames=new Set(E.words.map(w=>w.word.toLowerCase()));
 out.customWords=(Array.isArray(raw.customWords)?raw.customWords:[]).slice(0,2000).map(w=>{
  if(!w||typeof w!=='object'||!/^u_[a-zA-Z0-9_-]{1,98}$/.test(w.id)||customIds.has(w.id))throw new Error('自定义词编号无效或重复');
  customIds.add(w.id);const word=safeText(w.word,80).trim(),meaning=safeText(w.meaning,500).trim();
  if(!word||!meaning||wordNames.has(word.toLowerCase()))throw new Error('自定义单词缺少含义或存在重复');
  wordNames.add(word.toLowerCase());return{id:w.id,word,meaning,pos:safeText(w.pos,30),phrase:safeText(w.phrase,300),example:safeText(w.example,1500)};
 });
 const validWords=new Set(E.words.concat(out.customWords).map(w=>w.id));
 for(const[id,v]of Object.entries(raw.vocab||{})){
  if(validWords.has(id)&&v&&typeof v==='object')out.vocab[id]={stage:Math.max(0,Math.min(6,Number(v.stage)||0)),due:safeDate(v.due),seen:Math.max(0,Math.min(100000,Number(v.seen)||0)),lapses:Math.max(0,Math.min(100000,Number(v.lapses)||0)),note:safeText(v.note,2000),log:reviewLog(v.log)};
 }
 const extraIds=(obj,letter)=>Object.keys(obj||{}).filter(id=>new RegExp('^ai-'+letter+'-[a-zA-Z0-9_-]{1,100}$').test(id)).slice(0,1000);
 for(const id of new Set([...E.sentences,...A.sentences].map(s=>s.id).concat(extraIds(raw.sentences,'s')))){const v=raw.sentences?.[id];if(v)out.sentences[id]={draft:safeText(v.draft,10000),viewed:!!v.viewed,updated:safeDate(v.updated)};}
 for(const id of new Set([...E.readings,...A.readings].map(r=>r.id).concat(extraIds(raw.readings,'r')))){const v=raw.readings?.[id];if(v)out.readings[id]={answers:Array.from({length:4},(_,i)=>[0,1,2,3].includes(v.answers?.[i])?v.answers[i]:null),submitted:!!v.submitted,startedAt:Number.isFinite(v.startedAt)&&v.startedAt>0&&v.startedAt<=Date.now()?v.startedAt:0,attempts:(Array.isArray(v.attempts)?v.attempts:[]).slice(0,30).map(a=>({date:safeDate(a.date),score:Math.max(0,Math.min(4,Number(a.score)||0)),answers:(Array.isArray(a.answers)?a.answers:[]).slice(0,4).map(x=>[0,1,2,3].includes(x)?x:null),seconds:Math.max(0,Math.min(86400,Number(a.seconds)||0))}))};}
 for(const id of new Set([...E.writings,...A.writings].map(w=>w.id).concat(extraIds(raw.writing,'w')))){const v=raw.writing?.[id];if(v)out.writing[id]={text:safeText(v.text,30000),checks:Array.isArray(v.checks)?v.checks.slice(0,5).map(Boolean):[],updated:safeDate(v.updated)};}
 out.events=(Array.isArray(raw.events)?raw.events:[]).slice(0,1000).map(e=>({id:safeId(e.id),type:safeText(e.type,40),label:safeText(e.label,150),date:safeDate(e.date),at:safeText(e.at,40)}));
 return out;
}
function pageHead(kicker,title,sub,action){return el('header',{class:'page-head'},el('div',{},el('div',{class:'eyebrow'},kicker),el('h2',{},title),el('p',{},sub)),action);}
function stat(label,value,foot,accent=false){return el('div',{class:'stat'+(accent?' accent':'')},el('span',{},label),el('strong',{},value),el('small',{},foot));}
function panel(title,...contents){return el('section',{class:'panel'},el('h3',{},title),...contents);}
function empty(title,text,action){return el('div',{class:'empty'},el('div',{class:'symbol'},'◇'),el('h3',{},title),el('p',{},text),action);}
function select(options,value,onchange,label){const s=el('select',{'aria-label':label,onchange:e=>onchange(e.target.value)});for(const[v,t]of options)s.append(el('option',{value:v},t));s.value=value;return s;}
function navigate(next,id){
 clearInterval(activeTimer);activeTimer=null;
 view=next;
 if(next==='detail')currentRecord=id;
 if(next==='sentence')currentSentence=id;
 if(next==='reading')currentReading=id;
 if(next==='writing-detail')currentWriting=id;
 route();render();window.scrollTo({top:0,behavior:'instant'});
}
function route(replace=false){
 const params=new URLSearchParams({app,view});
 const id=view==='detail'?currentRecord:view==='sentence'?currentSentence:view==='reading'?currentReading:view==='writing-detail'?currentWriting:null;
 if(id)params.set('id',id);
 history[replace?'replaceState':'pushState'](null,'','study.html?'+params);
}
function readRoute(){
 const p=new URLSearchParams(location.search);app=p.get('app')==='english'?'english':'review';
 const allowed=app==='english'?['vocab','wordbank','sentences','sentence','readings','reading','writings','writing-detail']:['dashboard','records','detail','review','analytics'];
 view=allowed.includes(p.get('view'))?p.get('view'):app==='english'?'vocab':'dashboard';
 currentRecord=p.get('id');currentSentence=p.get('id');currentReading=p.get('id');currentWriting=p.get('id');
}
function setApp(value){app=value;view=app==='english'?'vocab':'dashboard';route();render();window.scrollTo(0,0);}
window.addEventListener('popstate',()=>{readRoute();render();});
function renderNav(){
 document.body.classList.toggle('english-accent',app==='english');
 document.querySelectorAll('[data-app]').forEach(b=>{b.classList.toggle('active',b.dataset.app===app);b.setAttribute('aria-pressed',String(b.dataset.app===app));});
 $('side-eyebrow').textContent=app==='review'?'REFLECT · RECALL · REBUILD':'RECALL BEFORE YOU REVEAL';
 $('side-title').replaceChildren(...(app==='review'?['把错误',el('br'),'变成下一步']:['让单词',el('br'),'真正留下来']));
 $('side-subtitle').textContent=app==='review'?'找到原因，独立重做，留下进步的证据。':'先回忆，再核对。让复习发生在需要的时候。';
 const items=app==='review'?[['dashboard','◈','复盘总览'],['records','▤','我的错题'],['review','↻','到期重做'],['analytics','⌁','错因分析']]:[['vocab','◇','今日词卡'],['wordbank','▦','词汇库'],['sentences','≋','长难句'],['readings','▤','阅读训练'],['writings','✎','写作练习']];
 const submap={'detail':'records','sentence':'sentences','reading':'readings','writing-detail':'writings'};
 $('module-nav').replaceChildren(...items.map(([v,icon,title])=>button('',()=>navigate(v),'nav'+((submap[view]||view)===v?' active':''),{'data-view':v})));
 [...$('module-nav').children].forEach((b,i)=>{b.append(el('span',{class:'nav-icon'},items[i][1]),el('span',{},items[i][2]));if(items[i][0]==='review')b.append(el('small',{},state.records.filter(isDue).length));});
}
function render(){
 clearInterval(activeTimer);activeTimer=null;renderNav();main.replaceChildren();
 const handlers={dashboard:renderDashboard,records:renderRecords,detail:renderRecord,review:renderReview,analytics:renderAnalytics,vocab:renderVocab,wordbank:renderWordBank,sentences:renderSentences,sentence:renderSentence,readings:renderReadings,reading:renderReading,writings:renderWritings,'writing-detail':renderWriting};
 (handlers[view]||renderDashboard)();
 if(['sentences','readings','writings'].includes(view))renderAISection(view);
 const item=view==='sentence'?A.sentences.find(x=>x.id===currentSentence):view==='reading'?A.readings.find(x=>x.id===currentReading):view==='writing-detail'?A.writings.find(x=>x.id===currentWriting):null;
 if(item)main.prepend(aiNotice(item));
}
function recordCard(r){
 const b=el('div',{class:'record-card',role:'button',tabindex:0,onclick:()=>navigate('detail',r.id),onkeydown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();navigate('detail',r.id);}}});
 b.append(el('span',{class:'record-icon '+r.subject},r.subject==='english'?'Aa':r.node?r.node.slice(0,1):'∑'),el('div',{class:'record-copy'},el('h4',{},r.title),el('p',{},subjects[r.subject]+(r.node?' · '+r.node:'')+' · '+r.causes.join(' / '))),el('span',{class:'pill'+(isDue(r)?' amber':' green')},dueLabel(r.due)),el('span',{class:'record-arrow'},'↗'));
 return b;
}
function renderDashboard(){
 const due=state.records.filter(isDue),doneToday=state.records.reduce((s,r)=>s+r.history.filter(h=>h.date===datestr()).length,0),stable=state.records.filter(r=>r.stage>=3).length;
 main.append(pageHead('ERROR REVIEW / OVERVIEW','从一次错误，走向下一次会做','不是把答案收起来，而是为下一次尝试留下线索。',button('＋ 记录错题',()=>openRecord(),'primary')),
 el('div',{class:'stats'},stat('待重做',due.length,'按本机日期安排',true),stat('已记录错题',state.records.length,'你自己的学习资料'),stat('今天已复做',doneToday,'独立尝试后再核对'),stat('连续复习进阶',stable,'复习阶段达到3及以上')));
 const left=panel('今天先解决这些',due.length?el('div',{class:'record-list'},...due.slice(0,5).map(recordCard)):empty('今天没有到期错题','可以记录最近的一道错题，或到词汇模块完成今日回忆。',button('开始记录',()=>openRecord(),'primary')));
 if(due.length)left.append(el('div',{class:'button-row'},button('开始到期重做',()=>startReview(),'primary')));
 const right=panel('让记录对下次有用',el('div',{class:'prose'},'01  留下当时的错误思路\n02  说明错在条件、方法还是执行\n03  写一句下次可以照做的办法\n04  合上答案，重新完成一次'),el('div',{class:'notice'},'学习记录不上传。图片和草稿只保存在本机；定期导出备份。'),button('去英语记忆 →',()=>setApp('english')));
 main.append(el('div',{class:'grid-two'},left,right));
 const recent=state.events.slice(0,5);if(recent.length)main.append(panel('最近的学习记录',...recent.map(e=>el('div',{class:'activity-row'},el('time',{},e.date.slice(5)),el('span',{},e.label)))));
}
function renderRecords(){
 main.append(pageHead('YOUR ERROR ARCHIVE','我的错题','按科目、错因和复习时间检索；点击一张卡片查看完整复盘。',button('＋ 新增错题',()=>openRecord(),'primary')));
 const list=el('div',{class:'record-list',id:'record-results'}),paging=el('div',{class:'pagination'});
 const qinput=el('input',{value:recordFilter.q,placeholder:'搜索题目、来源、思路或考点…','aria-label':'搜索错题',oninput:e=>{recordFilter.q=e.target.value;recordFilter.page=1;paint();}});
 const filters=el('div',{class:'filters'},qinput,select([['','全部科目'],...Object.entries(subjects)],recordFilter.subject,v=>{recordFilter.subject=v;recordFilter.page=1;paint();},'按科目筛选'),select([['','全部错因'],...causes.map(c=>[c,c])],recordFilter.cause,v=>{recordFilter.cause=v;recordFilter.page=1;paint();},'按错因筛选'),select([['','全部时间'],['due','今天到期']],recordFilter.due?'due':'',v=>{recordFilter.due=!!v;paint();},'按到期时间'));
 main.append(filters,list,paging);
 function paint(){
  const q=recordFilter.q.toLowerCase();
  const rows=state.records.filter(r=>(!recordFilter.subject||r.subject===recordFilter.subject)&&(!recordFilter.cause||r.causes.includes(recordFilter.cause))&&(!recordFilter.due||isDue(r))&&(!q||(r.title+' '+r.question+' '+r.source+' '+r.node+' '+r.attempt+' '+r.solution).toLowerCase().includes(q))).sort((a,b)=>b.updated.localeCompare(a.updated));
  const total=Math.max(1,Math.ceil(rows.length/12));recordFilter.page=Math.min(total,recordFilter.page);
  list.replaceChildren(...rows.slice((recordFilter.page-1)*12,recordFilter.page*12).map(recordCard));
  if(!rows.length)list.append(empty('没有匹配的记录','清除筛选，或添加第一道错题。',button('记录错题',()=>openRecord(),'primary')));
  paging.replaceChildren(button('上一页',()=>{recordFilter.page--;paint();},'secondary',{disabled:recordFilter.page===1}),el('span',{},recordFilter.page+' / '+total+' 页 · '+rows.length+' 条'),button('下一页',()=>{recordFilter.page++;paint();},'secondary',{disabled:recordFilter.page===total}));
 }
 paint();
}
const photoURLs=new Map();
async function photoSource(src){
 if(!KSMStore.token(src))return src;
 if(!photoURLs.has(src)){const blob=await KSMStore.getPhoto(src);if(!blob)throw new Error('本机图片缺失，请从备份恢复');photoURLs.set(src,URL.createObjectURL(blob));}
 return photoURLs.get(src);
}
function photoImg(src,alt){
 const img=el('img',{alt,loading:'lazy'});
 photoSource(src).then(url=>img.src=url).catch(e=>{img.alt=e.message;});return img;
}
let photoScale=1;
async function openPhoto(src){
 try{$('photo-full').src=await photoSource(src);photoScale=1;$('photo-full').style.width='100%';$('photo-dialog').showModal();}catch(e){toast(e.message);}
}
$('photo-more').onclick=()=>{$('photo-full').style.width=(photoScale=Math.min(5,photoScale+.5))*100+'%';};
$('photo-less').onclick=()=>{$('photo-full').style.width=(photoScale=Math.max(.5,photoScale-.5))*100+'%';};
$('photo-close').onclick=()=>$('photo-dialog').close();
function images(items){return el('div',{class:'attachment-grid'},...items.map((src,i)=>{const b=button('',()=>openPhoto(src),'photo-thumb',{'aria-label':'打开题目图片'+(i+1)});b.append(photoImg(src,'题目图片 '+(i+1)));return b;}));}
function renderRecord(){
 const r=state.records.find(r=>r.id===currentRecord);if(!r){navigate('records');return;}
 main.append(el('div',{class:'detail-top'},button('← 返回错题',()=>navigate('records'),'text-button'),el('div',{class:'button-row'},button('编辑',()=>openRecord(r)),button('删除',async()=>{if(await confirm('删除这道错题？','将删除题目、图片和重做历史，不能撤销。')){state.records=state.records.filter(x=>x.id!==r.id);if(await persist()){toast('错题已删除');navigate('records');}}},'danger'))),
 el('div',{class:'eyebrow'},'REFLECTION / '+subjects[r.subject]),el('h2',{class:'record-title'},r.title),
 el('div',{class:'meta-row'},el('span',{class:'pill amber'},dueLabel(r.due)),...r.causes.map(c=>el('span',{class:'pill'},c)),r.node?el('a',{class:'pill',href:'node.html?node='+encodeURIComponent(r.node)},r.node+' · 查看天赋点 ↗'):null));
 main.append(panel('题目',math('div',r.question||'题干见图片'),images(r.images),r.source?el('p',{class:'small'},'来源：'+r.source):null));
 main.append(el('div',{class:'grid-two'},panel('当时的思路',math('div',r.attempt||'还没有记录当时的思路。')),panel('正确路径',math('div',r.solution||'还没有补充答案；请先编辑记录。'))));
 main.append(panel('下一次怎么做',el('div',{class:'prose'},r.action||'试着写一个具体动作，如：先圈定条件，再选择方法。'),el('div',{class:'button-row'},button('现在独立重做',()=>startReview([r.id]),'primary'))));
 if(r.history.length)main.append(panel('重做轨迹',el('div',{class:'history'},...r.history.slice().reverse().map(h=>el('div',{class:'history-item'},el('time',{},h.date),el('div',{},el('span',{class:'pill'+(h.grade===2?' green':' amber')},['仍需练习','借助提示','独立完成'][h.grade]),el('p',{},h.answer||'未填写文字过程'),el('span',{class:'small'},'用时 '+fmtTime(h.seconds)),h.drawing?images([h.drawing]):null))))));
}
for(const n of nodes.values())$('node-options').append(el('option',{value:n.id+' · '+n.title}));
for(const c of causes.filter(c=>c!=='未分类'))$('cause-options').append(el('label',{},el('input',{type:'checkbox',value:c}),c));
function previewImages(){
 $('image-previews').replaceChildren(...currentImages.map((src,i)=>el('div',{class:'image-thumb'},photoImg(src,'附件预览 '+(i+1)),button('×',()=>{currentImages.splice(i,1);formDirty=true;previewImages();},'',{'aria-label':'移除图片'+(i+1)}))));
}
function openRecord(r=null){
 $('record-form').reset();$('record-id').value=r?.id||'';$('record-heading').textContent=r?'编辑错题':'记录一道错题';
 for(const key of ['title','subject','source','question','attempt','solution','action'])$('record-'+key).value=r?.[key]||(key==='subject'?'math':'');
 $('record-node').value=r?.node?r.node+' · '+(nodes.get(r.node)?.title||'未导入的本机考点'):'';
 const routedNode=new URLSearchParams(location.search).get('node');if(!r&&nodes.has(routedNode)){$('record-node').value=routedNode;$('record-subject').value=nodes.get(routedNode).subject;}
 $('cause-options').querySelectorAll('input').forEach(i=>i.checked=!!r?.causes.includes(i.value));
 currentImages=r?.images.slice()||[];formDirty=false;previewImages();$('record-dialog').showModal();
}
$('record-form').addEventListener('input',()=>formDirty=true);
async function closeRecord(){if(!formDirty||await confirm('放弃未保存内容？','当前编辑尚未保存。'))$('record-dialog').close();}
$('record-close').onclick=closeRecord;$('record-cancel').onclick=closeRecord;
$('record-dialog').addEventListener('cancel',e=>{if(formDirty){e.preventDefault();closeRecord();}});
$('record-images').addEventListener('change',async e=>{
 for(const file of e.target.files){
  if(currentImages.length>=3){toast('最多添加3张图片');break;}
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)){toast('请选择PNG、JPEG或WebP图片');continue;}
  if(file.size>4*1024*1024){toast('图片超过4 MB，请先缩小后再添加');continue;}
  try{const src=await KSMStore.putPhoto(file);currentImages.push(src);formDirty=true;}catch(error){toast(error.message);}

 }previewImages();e.target.value='';
});
$('record-form').addEventListener('submit',async e=>{
 e.preventDefault();const id=$('record-id').value,old=state.records.find(r=>r.id===id),title=$('record-title').value.trim(),question=$('record-question').value.trim();
 if(!title){toast('请填写题目名称');return;}if(!question&&!currentImages.length){toast('请填写题干或添加题目图片');return;}
 const typed=$('record-node').value.trim(),node=typed.split(' · ')[0];
 if(typed&&!nodes.has(node)){toast('请选择有效的天赋考点，或留空');return;}
 const r={id:old?.id||uid(),title,subject:$('record-subject').value,node,source:$('record-source').value.trim(),question,attempt:$('record-attempt').value.trim(),solution:$('record-solution').value.trim(),action:$('record-action').value.trim(),causes:[...document.querySelectorAll('#cause-options input:checked')].map(i=>i.value),images:currentImages.slice(),created:old?.created||datestr(),updated:datestr(),due:old?.due||datestr(),stage:old?.stage||0,history:old?.history||[],originKey:old?.originKey||''};
 if(!r.causes.length)r.causes=['未分类'];if(old)state.records[state.records.indexOf(old)]=r;else state.records.unshift(r);
 event('record',old?'更新错题：'+title:'记录错题：'+title);
 if(await persist()){formDirty=false;$('record-dialog').close();toast('错题已保存在本机');app='review';navigate('detail',r.id);}
});
function startReview(ids){
 reviewQueue=ids||state.records.filter(isDue).sort((a,b)=>a.due.localeCompare(b.due)).map(r=>r.id);reviewIndex=0;resetReview();navigate('review');
}
function resetReview(){reviewRevealed=false;reviewAnswer='';reviewStart=Date.now();}
function renderReview(){
 main.append(pageHead('RETRIEVAL / TRY AGAIN','到期重做','先离开答案完成尝试，再核对方法；结果由你如实自评。'));
 if(!reviewQueue.length){const due=state.records.filter(isDue);main.append(empty(due.length?'今天有 '+due.length+' 道错题待复做':'今天没有到期错题',due.length?'每次只处理一道，留下这次的新思路。':'也可以在错题详情中选择“现在独立重做”。',due.length?button('开始重做',()=>startReview(),'primary'):button('查看错题',()=>navigate('records'))));return;}
 if(reviewIndex>=reviewQueue.length){const count=reviewQueue.length;reviewQueue=[];main.append(empty('本轮 '+count+' 道已完成','已经按你的反馈安排下次复习；如果仍有未到期内容，可以从错题详情单独重做。',button('返回总览',()=>navigate('dashboard'),'primary')));return;}
 const r=state.records.find(r=>r.id===reviewQueue[reviewIndex]);if(!r){reviewIndex++;renderReview();return;}
 const line=el('div',{class:'progress-line'},el('i',{style:'width:'+(reviewIndex/reviewQueue.length*100)+'%'})),timer=el('span',{class:'timer'},'0:00');
 main.append(el('div',{class:'session-progress'},el('span',{},(reviewIndex+1)+' / '+reviewQueue.length),line,timer));
 activeTimer=setInterval(()=>timer.textContent=fmtTime(Math.floor((Date.now()-reviewStart)/1000)),1000);
 const section=panel(r.title,el('div',{class:'meta-row'},el('span',{class:'pill'},subjects[r.subject]),r.node?el('span',{class:'pill'},r.node):null),math('div',r.question||'请看图片中的题目'),images(r.images));
 const answerInput=el('textarea',{rows:4,placeholder:'先写本次思路或关键步骤，暂不看正确答案。',value:reviewAnswer,'aria-label':'本次独立尝试',oninput:e=>reviewAnswer=e.target.value});
 section.append(el('label',{},'我的本次尝试',answerInput));
 const scratch=makeScratch();section.append(el('div',{class:'scratch-tools'},el('span',{class:'small'},'手写演算区'),button('撤销',()=>scratch.undo()),button('清空',()=>scratch.clear()),el('small',{},'手指 / Apple Pencil')),scratch.wrapper);
 const solution=el('div',{hidden:!reviewRevealed},math('div',r.solution||'这条记录还没有答案，请在错题详情中补充。','answer-content prose'),el('p',{class:'small'},'下次动作：'+(r.action||'先明确本次卡住的步骤。')));
 let grading=false;
 const gradeArea=el('div',{class:'self-eval',hidden:!reviewRevealed});
 ['仍需练习','借助提示','独立完成'].forEach((label,grade)=>gradeArea.append(button('',async()=>{
  if(grading)return;grading=true;
  const seconds=Math.floor((Date.now()-reviewStart)/1000);const sched=schedule(r,grade);
  Object.assign(r,sched);r.updated=datestr();r.history.push({id:uid(),at:new Date().toISOString(),date:datestr(),grade,answer:reviewAnswer,seconds,drawing:scratch.image()?await KSMStore.putPhoto(scratch.image()):null});r.history=r.history.slice(-100);
  event('review','复做：'+r.title+' · '+label);
  if(await persist()){reviewIndex++;resetReview();render();}else grading=false;
 },'grade '+(grade===0?'fail':grade===1?'hard':''))));
 [...gradeArea.children].forEach((b,i)=>b.append(el('b',{},['仍需练习','借助提示','独立完成'][i]),el('small',{},i===0?'明天再试':i===1?'短间隔巩固':'逐步延长间隔')));
 const reveal=button('我已尝试，查看正确路径',()=>{reviewRevealed=true;solution.hidden=false;gradeArea.hidden=false;reveal.hidden=true;},'primary',{hidden:reviewRevealed});
 section.append(el('div',{class:'button-row'},reveal),solution,gradeArea);
 main.append(section,el('div',{class:'button-row'},button('暂时退出',()=>{reviewQueue=[];navigate('dashboard');})));
}
function makeScratch(){
 const canvas=el('canvas',{class:'scratch','aria-label':'手写演算区'}),wrapper=el('div',{class:'scratch-wrap'},canvas);
 const ctx=canvas.getContext('2d');let strokes=[],drawing=false,pid=null,dirty=false;
 function size(){const b=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);if(b.width<1)return;canvas.width=b.width*dpr;canvas.height=b.height*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);paint();}
 function paint(){const w=canvas.clientWidth,h=canvas.clientHeight;ctx.clearRect(0,0,w,h);ctx.strokeStyle='#a3e7d7';ctx.lineWidth=2;ctx.lineCap='round';ctx.lineJoin='round';for(const stroke of strokes){ctx.beginPath();stroke.forEach((p,i)=>i?ctx.lineTo(p[0]*w,p[1]*h):ctx.moveTo(p[0]*w,p[1]*h));ctx.stroke();}}
 function point(e){const b=canvas.getBoundingClientRect();return[(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height];}
 canvas.addEventListener('pointerdown',e=>{if(drawing)return;e.preventDefault();drawing=true;pid=e.pointerId;canvas.setPointerCapture(pid);strokes.push([point(e)]);dirty=true;paint();});
 canvas.addEventListener('pointermove',e=>{if(drawing&&e.pointerId===pid){e.preventDefault();strokes.at(-1).push(point(e));paint();}});
 const stop=e=>{if(e.pointerId===pid){drawing=false;pid=null;}};canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',stop);
 const ro=new ResizeObserver(()=>{if(!canvas.isConnected)ro.disconnect();else size();});ro.observe(canvas);requestAnimationFrame(size);
 return{wrapper,undo:()=>{strokes.pop();dirty=strokes.length>0;paint();},clear:()=>{strokes=[];dirty=false;paint();},image:()=>{
  if(!dirty)return null;const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const c=out.getContext('2d');c.fillStyle='#0a1523';c.fillRect(0,0,out.width,out.height);c.drawImage(canvas,0,0);return out.toDataURL('image/png');
 }};
}
function renderAnalytics(){
 const counts=causes.map(c=>[c,state.records.filter(r=>r.causes.includes(c)).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]);
 main.append(pageHead('PATTERNS / NEXT ACTION','错因分析','统计来自你的记录，不把错误次数当作能力评分。'));
 const max=Math.max(1,...counts.map(x=>x[1]));
 const bars=el('div',{class:'bars'},...counts.map(([c,n])=>el('div',{class:'bar-row'},el('span',{},c),el('div',{class:'bar-track'},el('i',{style:'width:'+(n/max*100)+'%'})),el('span',{},n))));
 const cells=[];let total=0;for(let d=27;d>=0;d--){const date=addDays(-d);const n=state.records.reduce((sum,r)=>sum+r.history.filter(h=>h.date===date).length,0);total+=n;cells.push(el('div',{class:'heat-cell','data-count':n,title:date+' · '+n+'次复做'},date.slice(-2)));}
 main.append(el('div',{class:'grid-two'},panel('反复出现的原因',counts.length?bars:el('p',{class:'muted'},'还没有错因数据。记录错题后会在这里汇总。')),panel('最近28天的复做',el('div',{class:'heatmap'},cells),el('p',{class:'calendar-label'},'数字为日期 · 合计 '+total+' 次复做'))));
 const repeated=state.records.filter(r=>r.history.filter(h=>h.grade===0).length>=2).sort((a,b)=>b.history.length-a.history.length);
 main.append(panel('值得重新检查方法的题',repeated.length?el('div',{class:'record-list'},...repeated.slice(0,8).map(recordCard)):el('p',{class:'muted'},'同一道题两次标记“仍需练习”后，会在这里提示。')));
}
function allWords(){return E.words.concat(state.customWords);}
function wordById(id){return allWords().find(w=>w.id===id);}
function vocabStats(){
 const list=allWords();return{total:list.length,seen:list.filter(w=>state.vocab[w.id]?.seen).length,due:list.filter(w=>state.vocab[w.id]?.seen&&isDue(state.vocab[w.id])).length,hard:list.filter(w=>(state.vocab[w.id]?.lapses||0)>0).length,today:Object.values(state.vocab).reduce((s,v)=>s+v.log.filter(l=>l.date===datestr()).length,0)};
}
function startVocab(mode='today'){
 const words=allWords();
 if(mode==='hard')vocabQueue=words.filter(w=>(state.vocab[w.id]?.lapses||0)>0).sort((a,b)=>(state.vocab[b.id]?.lapses||0)-(state.vocab[a.id]?.lapses||0)).map(w=>w.id);
 else{
  const due=words.filter(w=>state.vocab[w.id]?.seen&&isDue(state.vocab[w.id])).sort((a,b)=>state.vocab[a.id].due.localeCompare(state.vocab[b.id].due));
  const unseen=words.filter(w=>!state.vocab[w.id]?.seen).slice(0,10);
  vocabQueue=due.concat(unseen).map(w=>w.id);
 }
 vocabIndex=0;vocabDone=0;vocabRevealed=false;vocabAnswer='';navigate('vocab');
}
function renderVocab(){
 const stats=vocabStats();
 main.append(pageHead('ENGLISH / ACTIVE RECALL','今天，把单词想起来','先尝试回忆，再翻卡核对。重复看见，不等于已经记住。',button('词汇库与导入 ↗',()=>navigate('wordbank'))),
 el('div',{class:'stats'},stat('到期复习',stats.due,'已学词中今天需要再见',true),stat('今日回忆',stats.today,'每次作答都是一次练习'),stat('已接触词汇',stats.seen,'总词数 '+stats.total),stat('易忘词',stats.hard,'曾标记“忘了”的词')));
 if(!vocabQueue.length){
  const intro=panel('一轮，专注回忆',el('p',{class:'muted'},'优先复习到期词，再加入最多10个新词。你可以填写记得的含义，或切换为看中文回想拼写。'),el('div',{class:'button-row'},button('开始今日词卡',()=>startVocab(),'primary'),button('只练易忘词',()=>startVocab('hard'),'secondary',{disabled:!stats.hard})),el('div',{class:'notice'},'内置90个示范词，示例句均为原创。可以导入自己的教材或真题生词，逐步形成个人词库。'));
  main.append(el('div',{class:'grid-two'},intro,panel('让记忆有线索',el('div',{class:'prose'},'尝试回忆 → 显示含义和例句 → 自评\n\n忘了：明天再见\n模糊：短间隔巩固\n记住了：逐步延长间隔\n\n这是复习安排，不是自动记忆诊断。'))));return;
 }
 if(vocabIndex>=vocabQueue.length){
  vocabQueue=[];main.append(empty('本轮完成 '+vocabDone+' 次回忆','本轮词卡已经安排了下次日期。想加练，可以去易忘词或词汇库。',button('回到今日计划',()=>navigate('vocab'),'primary')));return;
 }
 let w=wordById(vocabQueue[vocabIndex]);if(!w){vocabIndex++;renderVocab();return;}
 const v=state.vocab[w.id]||{stage:0,due:datestr(),seen:0,lapses:0,note:'',log:[]};
 const deck=el('div',{class:'word-card'});
 deck.append(el('div',{class:'word-meta'},el('span',{},(vocabIndex+1)+' / '+vocabQueue.length+' · '+(v.seen?'复习词':'新词')),select([['meaning','看词忆义'],['spelling','看义拼词']],vocabMode,mode=>{vocabMode=mode;vocabRevealed=false;vocabAnswer='';render();},'回忆方式')));
 deck.append(el('div',{class:'word'},vocabMode==='meaning'?w.word:w.meaning),el('div',{class:'word-pos'},w.pos||'你的自定义词'));
 if(!vocabRevealed){
  deck.append(el('input',{class:'recall-input',value:vocabAnswer,placeholder:vocabMode==='meaning'?'先写下记得的含义（可选）':'尝试拼写这个单词（可选）','aria-label':'回忆答案',oninput:e=>vocabAnswer=e.target.value,onkeydown:e=>{if(e.key==='Enter'){vocabRevealed=true;render();}}}),el('p',{class:'word-hint'},'先给自己几秒钟，从记忆里提取答案。'),button('翻卡，核对答案',()=>{vocabRevealed=true;render();},'primary'));
 }else{
  deck.append(el('div',{class:'word-meaning'},vocabMode==='meaning'?w.meaning:w.word),el('div',{class:'word-phrase'},w.phrase||''));
  if(w.example)deck.append(el('div',{class:'word-example'},w.example));
  if(vocabAnswer)deck.append(el('p',{class:'small'},'你的回忆：'+vocabAnswer+(vocabMode==='spelling'?' · '+(vocabAnswer.trim().toLowerCase()===w.word.trim().toLowerCase()?'拼写一致':'与标准拼写不同，请核对'):'')));
  const note=el('textarea',{rows:2,maxlength:2000,placeholder:'写下自己的联想、易混点或原文语境',value:v.note||'','aria-label':'词汇联想笔记',onchange:async e=>{const item=state.vocab[w.id]||{...v};item.note=e.target.value;state.vocab[w.id]=item;await persist();}});
  deck.append(el('label',{},'我的记忆线索',note));
  let grading=false;
  const grades=el('div',{class:'self-eval'});
  ['忘了','模糊','记住了'].forEach((label,grade)=>grades.append(button('',async()=>{
   if(grading)return;grading=true;
   const old=state.vocab[w.id]||v,arr=old.log||[];arr.push({id:uid(),date:datestr(),at:new Date().toISOString(),grade,answer:vocabAnswer,seconds:0});
   state.vocab[w.id]={...old,...schedule(old,grade),seen:(old.seen||0)+1,lapses:(old.lapses||0)+(grade===0?1:0),log:arr.slice(-100)};
   event('vocab','回忆 '+w.word+' · '+label);
   if(await persist()){vocabIndex++;vocabDone++;vocabRevealed=false;vocabAnswer='';render();}else grading=false;
  },'grade '+(grade===0?'fail':grade===1?'hard':''))));
  [...grades.children].forEach((b,i)=>b.append(el('b',{},['忘了','模糊','记住了'][i]),el('small',{},['明天再见','短间隔巩固','逐步延长'][i])));
  deck.append(grades);
 }
 const tip=panel('不是默读，是回忆',el('p',{class:'muted'},'含义可以用自己的话表达；“看义拼词”中的拼写匹配只检查字母是否相同，不评价语言使用能力。'),el('div',{class:'notice'},'把反复忘记的词放回一句具体的话里。别急着堆联想，先确认这句话中的意思。'));
 main.append(el('div',{class:'deck-layout'},deck,el('aside',{},tip,panel('本轮计划',el('p',{class:'muted'},'已完成 '+vocabDone+' 次；剩余 '+(vocabQueue.length-vocabIndex)+' 词。中途退出也会保留已完成的记录。'),button('结束本轮',()=>{vocabQueue=[];navigate('vocab');})))));
}
let wordFilter={q:'',mode:'all',page:1};
function renderWordBank(){
 main.append(pageHead('ENGLISH / YOUR WORD BANK','个人词汇库','选择一个词单独练习，或导入你自己的学习词表。'));
 const results=el('div',{class:'word-list'}),pages=el('div',{class:'pagination'});
 const q=el('input',{placeholder:'搜索单词、含义、例句或笔记',value:wordFilter.q,'aria-label':'搜索词汇',oninput:e=>{wordFilter.q=e.target.value;wordFilter.page=1;paint();}});
 main.append(el('div',{class:'filters'},q,select([['all','全部词汇'],['due','到期词'],['hard','易忘词'],['new','未学词'],['custom','自定义词']],wordFilter.mode,v=>{wordFilter.mode=v;wordFilter.page=1;paint();},'词汇筛选')),results,pages);
 const importInput=el('textarea',{rows:5,placeholder:'每行：单词<Tab>含义<Tab>例句\n例如：\nretain\t保留；记住\tI retain useful phrases by using them.','aria-label':'导入词表内容'});
 const status=el('p',{class:'small'});
 main.append(panel('导入你的词表',el('p',{class:'muted'},'支持制表符、竖线或逗号分隔，每行至少“单词 + 含义”。单词重复会跳过，每次最多500行，自定义词上限2000个。'),importInput,
 el('div',{class:'button-row'},button('导入词表',async()=>{
  const lines=importInput.value.trim().split(/\r?\n/).filter(Boolean);
  if(!importInput.value.trim()){toast('请粘贴词表');return;}if(lines.length>500){toast('每次最多500行');return;}
  const exists=new Set(allWords().map(w=>w.word.toLowerCase()));let added=0,skipped=0,invalid=0;
  for(const line of lines){
   const parts=line.includes('\t')?line.split('\t'):line.includes('|')?line.split('|'):parseCSVLine(line);
   const [word,meaning,...examples]=parts.map(t=>t.trim());
   if(!word||!meaning||word.length>80||meaning.length>500){invalid++;continue;}
   if(exists.has(word.toLowerCase())){skipped++;continue;}if(state.customWords.length>=2000){toast('自定义词已达到2000个上限');break;}
   state.customWords.push({id:'u_'+uid(),word,meaning,pos:'',phrase:'',example:examples.join(' ').slice(0,1500)});exists.add(word.toLowerCase());added++;
  }
  event('import','导入 '+added+' 个自定义词');if(await persist()){status.textContent='已加入 '+added+' 词；跳过重复 '+skipped+'；无效行 '+invalid+'。';paint();toast('词表已导入');}
 },'primary'),button('读取TXT / CSV文件',()=>file.click())),status));
 const file=el('input',{type:'file',accept:'.txt,.csv,.tsv,text/plain,text/csv',hidden:true,onchange:async e=>{const f=e.target.files[0];if(!f)return;if(f.size>1024*1024){toast('词表文件应小于1 MB');return;}importInput.value=await f.text();status.textContent='文件已载入，检查内容后点击“导入词表”。';}});main.append(file);
 function paint(){
  const search=wordFilter.q.toLowerCase();const rows=allWords().filter(w=>{
   const v=state.vocab[w.id];const matches=!search||(w.word+' '+w.meaning+' '+w.example+' '+(v?.note||'')).toLowerCase().includes(search);
   return matches&&(wordFilter.mode==='all'||wordFilter.mode==='due'&&v?.seen&&isDue(v)||wordFilter.mode==='hard'&&v?.lapses>0||wordFilter.mode==='new'&&!v?.seen||wordFilter.mode==='custom'&&w.id.startsWith('u_'));
  });
  const count=Math.max(1,Math.ceil(rows.length/12));wordFilter.page=Math.min(count,wordFilter.page);
  results.replaceChildren(...rows.slice((wordFilter.page-1)*12,wordFilter.page*12).map(w=>{
   const v=state.vocab[w.id];
   return el('div',{class:'word-row'},el('div',{},el('h4',{},w.word),el('p',{},w.meaning),el('p',{},v?.seen?'复习 '+v.seen+' 次 · '+dueLabel(v.due):'尚未学习')),
    button('练这个词',()=>{vocabQueue=[w.id];vocabIndex=0;vocabDone=0;vocabRevealed=false;vocabAnswer='';navigate('vocab');}),
    w.id.startsWith('u_')?button('×',async()=>{if(await confirm('删除自定义词？','同时删除这个词的复习记录。')){state.customWords=state.customWords.filter(x=>x.id!==w.id);delete state.vocab[w.id];await persist();paint();}},'icon',{'aria-label':'删除 '+w.word}):null);
  }));
  if(!rows.length)results.append(el('p',{class:'muted'},'没有匹配的词。'));
  pages.replaceChildren(button('上一页',()=>{wordFilter.page--;paint();},'secondary',{disabled:wordFilter.page===1}),el('span',{},wordFilter.page+' / '+count+' · '+rows.length+' 词'),button('下一页',()=>{wordFilter.page++;paint();},'secondary',{disabled:wordFilter.page===count}));
 }
 paint();
}
function parseCSVLine(line){
 const parts=[];let part='',quoted=false;
 for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){part+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){parts.push(part);part='';}else part+=c;}
 parts.push(part);return parts;
}
function aiNotice(item){
 const meta=item.meta||{},notice=el('div',{class:'notice ai-status'},el('b',{},'AI 生成练习'),el('p',{},'不是真题，不代表考纲，内容可能有误。AI不批改作答或评定能力；参考表达是AI草稿。'));
 const details=el('details',{},el('summary',{},'查看生成信息'),el('p',{class:'ai-meta'},(meta.preGenerated?'预生成离线题库':'本机即时生成')+' · '+meta.model+' · '+meta.generatedAt+' · 难度 '+meta.difficulty));
 notice.append(details);return notice;
}
let aiUndo=null;
function renderAISection(listView){
 const type={sentences:'sentence',readings:'reading',writings:'writing'}[listView],list=A[listView]||[];
 main.querySelector('.content-list')?.before(el('div',{class:'ai-division-title'},'内置示范'));
 const section=el('section',{class:'ai-zone'},el('div',{class:'eyebrow'},'AI PRACTICE / LOCAL CACHE'),el('h3',{},'AI 生成练习'),el('p',{class:'muted'},'预生成题库可离线使用。即时生成只发送题型、难度、主题和词数，需在设置中填写自己的模型接口。'));
 section.append(el('div',{class:'ai-controls'},button('＋ 生成一题',()=>openGenerate(type),'primary'),button('即时生成设置',openAISettings)));
 if(aiUndo)section.append(el('div',{class:'ai-delete-undo'},'刚才的题目已移除。',button('撤销删除',async()=>{const restore=aiUndo;aiUndo=null;await KSMAI.restore(restore);render();})));
 const cards=el('div',{class:'content-list'});
 for(const item of list){
  const card=el('article',{class:'content-card ai-item'+(item.meta.suspect?' suspect':'')});
  card.append(el('div',{class:'eyebrow'},item.meta.preGenerated?'AI / 预生成 · 可离线':'AI / 即时生成 · 本机保存'),el('h3',{},item.title||item.text),el('p',{},item.meta.suspect?'已标记存疑，请核对结论后再使用。':'AI生成内容可能有误；练习与参考仅供核对。'));
  const open=async()=>{await KSMAI.touch(item.id);navigate(type==='sentence'?'sentence':type==='reading'?'reading':'writing-detail',item.id);};
  card.append(el('div',{class:'button-row'},button('开始练习',open,'primary'),button('换一题',()=>openGenerate(type,item.id)),button(item.meta.suspect?'取消存疑':'标记存疑',async()=>{await KSMAI.mark(item.id);render();}),button('删除',async()=>{aiUndo=await KSMAI.remove(item.id);render();})));
  const meta=el('details',{},el('summary',{class:'ai-meta'},'生成信息'),el('p',{class:'ai-meta'},item.meta.model+' · '+item.meta.generatedAt));card.append(meta);cards.append(card);
 }
 if(!list.length)cards.append(el('p',{class:'muted'},'暂无该类AI练习，可以联网生成或继续使用上面的内置示范。'));
 section.append(cards);main.append(section);
}
function buildDialog(title){
 const dialog=el('dialog',{},el('header',{class:'dialog-head'},el('h2',{},title))),body=el('div',{class:'dialog-body'});dialog.append(body);document.body.append(dialog);
 dialog.addEventListener('close',()=>dialog.remove());return{dialog,body};
}
function openAISettings(){
 const {dialog,body}=buildDialog('AI 练习生成设置'),config=KSMAI.publicConfig();
 const enabled=el('input',{type:'checkbox',checked:config.enabled}),endpoint=el('input',{type:'url',value:config.endpoint,placeholder:'https://你的服务商/v1/chat/completions','aria-label':'模型API端点'}),model=el('input',{value:config.model,maxlength:100,placeholder:'服务商支持的模型ID','aria-label':'模型ID'}),key=el('input',{type:'password',autocomplete:'off',spellcheck:'false',placeholder:config.hasKey?'已配置；留空保留现有密钥':'在这台设备填写，不要发送给聊天','aria-label':'API Key'}),remember=el('input',{type:'checkbox',checked:config.remember}),limit=el('input',{type:'number',min:1,max:20,value:config.dailyLimit,'aria-label':'每日生成上限'}),status=el('p',{role:'status',class:'ai-call-state'});
 body.append(el('p',{},'默认使用预生成离线题库。即时生成适用于个人自用，需你已有可用且允许跨域的 Chat Completions 接口。API费用由你的服务商收取；本机每天最多20次、每题最多重试一次。'),el('div',{class:'ai-settings-form'},el('label',{class:'check-line'},enabled,'开启即时生成'),el('label',{},'完整API端点',endpoint),el('label',{},'模型ID',model),el('label',{},'API Key',key),el('label',{class:'check-line'},remember,'在此浏览器记住密钥（可选）'),el('label',{},'每日上限（本机）',limit)),el('p',{class:'small'},'密钥仅发给你配置的端点；可见于本机开发者工具，不适合多人共享。默认关闭页面即不保留密钥。密钥不进入备份、题库、日志或公开仓库。学习记录与PDF均不发送。'),status);
 body.append(el('div',{class:'button-row'},button('保存配置',async()=>{try{await KSMAI.configure({enabled:enabled.checked,endpoint:endpoint.value,model:model.value,key:key.value,remember:remember.checked,dailyLimit:limit.value});key.value='';status.textContent='配置已保存。点击生成时才会联网。';}catch(e){status.textContent=e.message;}},'primary'),button('清除密钥',async()=>{await KSMAI.forgetKey();key.value='';enabled.checked=false;remember.checked=false;status.textContent='本机密钥已清除，即时生成已关闭。';}),button('关闭',()=>dialog.close())));
 dialog.showModal();
}
function weakTopics(){
 const counts=new Map();for(const r of state.records.filter(r=>r.subject==='english'))for(const c of r.causes)counts.set(c,(counts.get(c)||0)+1);
 const sorted=[...counts].sort((a,b)=>b[1]-a[1]).map(([c])=>c),mapped=sorted.map(c=>({'语法结构':'定语从句','证据定位':'证据定位','推断过度':'让步关系','记忆模糊':'学习与记忆'}[c])).filter(Boolean);
 return[...new Set(mapped)].slice(0,3);
}
function openGenerate(type,avoid){
 const {dialog,body}=buildDialog('生成一题'),kind=select([['sentence','长难句'],['reading','阅读'],['writing','写作']],type,()=>{target.value=kind.value==='sentence'?35:kind.value==='reading'?230:100;},'生成题型'),difficulty=select([['A','A / 基础'],['B','B / 中等'],['C','C / 进阶']],'B',()=>{},'生成难度'),target=el('input',{type:'number',min:15,max:450,value:type==='sentence'?35:type==='reading'?230:100,'aria-label':'目标词数'}),topics=el('div',{class:'ai-topic-options'}),status=el('p',{class:'ai-call-state',role:'status'}),generate=button('开始生成 / 打开离线题',run,'primary');
 for(const topic of KSMAI.topics)topics.append(el('label',{},el('input',{type:'checkbox',value:topic}),topic));
 const recommend=button('按本机错因推荐标签',()=>{const tags=weakTopics();topics.querySelectorAll('input').forEach(i=>i.checked=tags.includes(i.value));status.textContent=tags.length?'只使用这些抽象标签：'+tags.join('、')+'。不发送错题内容。':'暂未积累英语错因，手动选择最多3个主题即可。';});
 const cancel=button('关闭',()=>{KSMAI.cancel();dialog.close();});
 body.append(el('p',{},'仅发送：题型、难度、最多3个白名单主题和目标词数。AI不批改你的作答。未配置、离线或失败时，打开现有预生成/缓存练习。'),el('label',{},'题型',kind),el('label',{},'难度',difficulty),el('label',{},'目标词数（句子15–60 / 阅读100–450 / 写作80–180）',target),el('label',{},'主题（最多3个）',topics),recommend,status,el('div',{class:'button-row'},generate,cancel));
 async function run(){
  const selected=[...topics.querySelectorAll('input:checked')].map(i=>i.value);if(selected.length>3){status.textContent='最多选择3个主题。';return;}
  generate.disabled=true;cancel.textContent='取消生成';dialog.addEventListener('cancel',()=>KSMAI.cancel(),{once:true});
  try{
   const result=await KSMAI.generate({type:kind.value,difficulty:difficulty.value,topics:selected,targetWords:Number(target.value)},message=>{status.textContent=message;},avoid);
   if(!dialog.isConnected)return;status.textContent=result.message;generate.disabled=false;cancel.textContent='关闭';
   if(result.item){const targetType=result.item.type;body.append(button(result.cached?'打开预生成 / 缓存练习':'打开新练习',async()=>{await KSMAI.touch(result.item.id);dialog.close();navigate(targetType==='sentence'?'sentence':targetType==='reading'?'reading':'writing-detail',result.item.id);},'primary'));}
  }catch(error){status.textContent=error.message;generate.disabled=false;cancel.textContent='关闭';}
 }
 dialog.showModal();
}
$('ai-settings-open').onclick=openAISettings;$('ai-export').onclick=()=>KSMAI.exportItems();
$('ai-clear').onclick=async()=>{if(await confirm('清空即时生成的题库？','只删除本机即时生成的题目；预生成示范、错题和学习记录保留。')){await KSMAI.clear();toast('即时生成题库已清空');render();}};
$('ai-import-open').onclick=()=>{$('ai-import-file').value='';$('ai-import-file').click();};
$('ai-import-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const count=await KSMAI.importItems(file);toast('已导入 '+count+' 条AI练习，配置和密钥保持原样');render();}catch(error){toast('题库导入失败：'+error.message);}};
function renderSentences(){
 main.append(pageHead('ENGLISH / SENTENCE LAB','拆开长句，看清主线','先写自己的理解，再看主干、修饰和逻辑。12句均为原创练习。'));
 main.append(el('div',{class:'content-list'},...E.sentences.map((s,i)=>button('',()=>navigate('sentence',s.id),'content-card'))));
 [...main.querySelectorAll('.content-card')].forEach((b,i)=>{const s=E.sentences[i],saved=state.sentences[s.id];b.append(el('div',{class:'eyebrow'},'SENTENCE '+String(i+1).padStart(2,'0')+(saved?.viewed?' / 已分析':'')),el('p',{style:'font:17px/1.8 Georgia,serif;color:#c3d5e8'},s.text));});
}
function renderSentence(){
 const s=[...E.sentences,...A.sentences].find(s=>s.id===currentSentence);if(!s){navigate('sentences');return;}
 let saved=state.sentences[s.id]||{draft:'',viewed:false,updated:datestr()},dirtyTimer;
 main.append(button('← 返回长难句',()=>navigate('sentences'),'text-button'),pageHead('SENTENCE / '+s.id.toUpperCase(),'先找主干，再处理修饰','写出自己的译文，观察有没有漏掉转折、否定或限定词。'));
 const draft=el('textarea',{rows:4,placeholder:'写下你的译文或句子主干',value:saved.draft,'aria-label':'我的句子分析'});
 const status=el('p',{class:'small'},'输入后自动保存在本机');
 draft.addEventListener('input',()=>{clearTimeout(dirtyTimer);saved.draft=draft.value;saved.updated=datestr();state.sentences[s.id]=saved;status.textContent='待保存…';dirtyTimer=setTimeout(async()=>{if(await persist())status.textContent='已保存到本机';},400);});
 const analysis=el('div',{hidden:!saved.viewed},...s.parts.map(part=>el('div',{class:'sentence-part'},el('span',{},part.label),el('div',{},part.text))),el('p',{class:'translation'},s.translation),el('div',{class:'notice'},s.tip));
 main.append(panel('原句',el('p',{class:'sentence-text'},s.text),el('label',{},'我的理解',draft),status,button(saved.viewed?'隐藏解析':'查看句子拆解',async e=>{
  saved.viewed=!saved.viewed;saved.draft=draft.value;state.sentences[s.id]=saved;analysis.hidden=!saved.viewed;e.currentTarget.textContent=saved.viewed?'隐藏解析':'查看句子拆解';await persist();
 },'primary'),analysis));
 main.append(el('div',{class:'button-row'},button('加入错题复盘',()=>addEnglishRecord('sentence:'+s.id,'长难句：'+s.id.toUpperCase(),s.text,draft.value,s.translation+'\n\n'+s.parts.map(p=>p.label+'：'+p.text).join('\n')+'\n\n'+s.tip,['语法结构'],'先圈出主句谓语，再判断从句的作用。'),'secondary')));
}
function renderReadings(){
 main.append(pageHead('ENGLISH / EVIDENCE FIRST','阅读训练，答案回到原文','6篇原创短篇，每篇4题。先独立选择，提交后查看依据与错误选项分析。'));
 const list=el('div',{class:'content-list'});
 E.readings.forEach((r,i)=>{const last=state.readings[r.id]?.attempts.at(-1),words=r.paragraphs.join(' ').match(/\b[\w'-]+\b/g)?.length||0;list.append(button('',()=>navigate('reading',r.id),'content-card'));list.lastChild.append(el('div',{class:'eyebrow'},'READING '+String(i+1).padStart(2,'0')+' / '+words+' WORDS'),el('h3',{},r.title),el('p',{},r.tag),el('span',{class:'pill'},last?'最近 '+last.score+' / 4':'未提交'));});
 main.append(list,el('p',{class:'muted'},'训练文本和题目均为原创，篇幅与难度不等同于完整考研真题。'));
}
function renderReading(){
 const r=[...E.readings,...A.readings].find(r=>r.id===currentReading);if(!r){navigate('readings');return;}
 const saved=state.readings[r.id]||(state.readings[r.id]={answers:Array(r.questions.length).fill(null),attempts:[],startedAt:Date.now()});
 if(!saved.startedAt)saved.startedAt=Date.now();
 let submitted=!!saved.submitted,score=0,submitting=false;
 main.append(button('← 返回阅读列表',()=>navigate('readings'),'text-button'));
 const timer=el('span',{class:'timer'},'0:00');main.append(pageHead('READING / '+r.id.toUpperCase(),r.title,r.tag+' · 4道单选题',timer));
 if(!submitted)activeTimer=setInterval(()=>timer.textContent=fmtTime(Math.floor((Date.now()-saved.startedAt)/1000)),1000);
 else timer.textContent=fmtTime(saved.attempts.at(-1)?.seconds||0);
 const paras=r.paragraphs.map((text,i)=>el('p',{'data-paragraph':i},el('span',{class:'para-no'},'PARAGRAPH '+(i+1)),text));
 const textPanel=el('article',{class:'passage'},...paras),questions=el('section',{});
 const optionGroups=[],explanations=[];
 r.questions.forEach((q,i)=>{
  const box=el('div',{class:'question-box'},el('h4',{},(i+1)+'. '+q.stem)),opts=[];
  q.options.forEach((option,j)=>{
   const radio=el('input',{type:'radio',name:'reading-'+r.id+'-'+i,value:j,checked:saved.answers[i]===j,onchange:async()=>{saved.answers[i]=j;state.readings[r.id]=saved;await persist();}});
   const label=el('label',{class:'option'},radio,el('span',{},String.fromCharCode(65+j)+'. '+option));opts.push(label);box.append(label);
  });
  const analysis=el('div',{class:'analysis',hidden:true},q.analysis,el('p',{class:'small'},'原文依据：第 '+q.evidence.map(n=>n+1).join('、')+' 段'),
   button('高亮原文依据',()=>{paras.forEach((p,j)=>p.classList.toggle('evidence',q.evidence.includes(j)));textPanel.scrollIntoView({behavior:'smooth',block:'start'});},'text-button'),
   button('将此题加入复盘',()=>addEnglishRecord('reading:'+r.id+':'+i,r.title+' · 第'+(i+1)+'题',r.paragraphs.join('\n\n')+'\n\n'+q.stem+'\n'+q.options.map((v,k)=>String.fromCharCode(65+k)+'. '+v).join('\n'),saved.answers[i]===null?'未选择':String.fromCharCode(65+saved.answers[i])+'. '+q.options[saved.answers[i]],'正确答案：'+String.fromCharCode(65+q.answer)+'. '+q.options[q.answer]+'\n'+q.analysis,['证据定位'],'先定位对应段落，核对范围、否定和限定词。'),'secondary'));
  box.append(analysis);optionGroups.push(opts);explanations.push(analysis);questions.append(box);
 });
 const summary=el('div',{class:'notice',hidden:true});
 const submit=button('提交答案，查看依据',async()=>{
  if(submitted||submitting)return;if(saved.answers.some(a=>a===null||a===undefined)){toast('请先回答全部4题');return;}submitting=true;
  score=r.questions.filter((q,i)=>q.answer===saved.answers[i]).length;
  saved.attempts.push({date:datestr(),score,answers:saved.answers.slice(),seconds:Math.floor((Date.now()-saved.startedAt)/1000)});saved.attempts=saved.attempts.slice(-30);
  event('reading','阅读 '+r.title+' · '+score+'/4');
  saved.submitted=true;if(!await persist()){submitting=false;return;}
  submitted=true;clearInterval(activeTimer);showResult();
 },'primary');
 function showResult(){
  score=r.questions.filter((q,i)=>q.answer===saved.answers[i]).length;
  summary.hidden=false;summary.textContent='本次 '+score+' / 4。先分析错误选项如何改变了原文意思，再加入复盘。';submit.disabled=true;
  optionGroups.forEach((opts,i)=>opts.forEach((label,j)=>{label.querySelector('input').disabled=true;label.classList.toggle('correct',j===r.questions[i].answer);label.classList.toggle('wrong',j===saved.answers[i]&&j!==r.questions[i].answer);}));
  explanations.forEach(ex=>ex.hidden=false);
 }
 if(submitted)showResult();
 const restart=button('重新作答',async()=>{if(await confirm('开始新一轮阅读？','将清空本轮选择，已经提交的得分历史会保留。')){saved.answers=Array(4).fill(null);saved.submitted=false;saved.startedAt=Date.now();await persist();render();}});
 questions.append(summary,el('div',{class:'button-row'},submit,restart));main.append(el('div',{class:'reading-layout'},textPanel,questions));
}
function renderWritings(){
 main.append(pageHead('ENGLISH / WRITING STUDIO','写作练习，先完成再修订','3封应用文＋3道图表训练。记录草稿，用清单自查，不提供虚构的自动评分。'));
 const list=el('div',{class:'content-list'});
 E.writings.forEach((w,i)=>{const saved=state.writing[w.id],count=countWords(saved?.text||'');const b=button('',()=>navigate('writing-detail',w.id),'content-card');b.append(el('div',{class:'eyebrow'},w.kind+' / '+String(i+1).padStart(2,'0')),el('h3',{},w.title),el('p',{},w.prompt),el('span',{class:'pill'},count?'草稿 '+count+' 词':'开始写作'));list.append(b);});main.append(list);
}
function countWords(text){return(text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)||[]).length;}
function renderWriting(){
 const w=[...E.writings,...A.writings].find(w=>w.id===currentWriting);if(!w){navigate('writings');return;}
 const saved=state.writing[w.id]||(state.writing[w.id]={text:'',checks:[],updated:datestr()});let timer;
 main.append(button('← 返回写作列表',()=>navigate('writings'),'text-button'),pageHead('WRITING / '+w.kind,w.title,'先自己完成草稿，再展开参考表达。'));
 const question=panel('任务',el('p',{class:'prose'},w.prompt));if(w.chart)question.append(renderChart(w.chart));
 const input=el('textarea',{rows:14,value:saved.text,placeholder:'Write your first draft here…','aria-label':'英文写作草稿',spellcheck:'true'});
 const count=el('span',{},countWords(saved.text)+' 词 · 参考目标 '+w.target),status=el('span',{},'自动保存到本机');
 input.addEventListener('input',()=>{saved.text=input.value;saved.updated=datestr();count.textContent=countWords(input.value)+' 词 · 参考目标 '+w.target;status.textContent='待保存…';clearTimeout(timer);timer=setTimeout(async()=>{if(await persist())status.textContent='草稿已保存';},500);});
 const checklist=el('div',{class:'checklist'},...w.checks.map((c,i)=>el('label',{},el('input',{type:'checkbox',checked:saved.checks[i],onchange:async e=>{saved.checks[i]=e.target.checked;await persist();}}),c)));
 const model=el('div',{hidden:true},el('p',{class:'sample'},w.model));
 const draft=panel('我的草稿',el('div',{class:'draft-box'},input),el('div',{class:'draft-toolbar'},count,status),el('div',{class:'button-row'},button('保存草稿',async()=>{clearTimeout(timer);saved.text=input.value;saved.updated=datestr();if(await persist()){status.textContent='草稿已保存';toast('写作已保存');}},'primary'),button('导出草稿',()=>download(w.title+'.txt',input.value,'text/plain'))));
 main.append(el('div',{class:'draft-layout'},question,draft),el('div',{class:'grid-two'},panel('修订清单',checklist),panel('参考表达',button('展开 / 收起参考',()=>model.hidden=!model.hidden),model,el('p',{class:'muted'},w.meta?'这是AI参考草稿，可能有误；不是真题范文或评分标准，清单仅供自查。':'参考文为原创示范，不能替代你的表达；清单是自查，不是分数。'))));
}
function renderChart(chart){
 const table=el('table',{class:'chart-table'},el('thead',{},el('tr',{},el('th',{},'类别'),...chart.series.map(s=>el('th',{},s.name+'（'+chart.unit+'）')))),el('tbody',{},...chart.labels.map((label,i)=>el('tr',{},el('td',{},label),...chart.series.map(s=>el('td',{},s.values[i]))))));
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 460 245');svg.setAttribute('class','chart-svg');svg.setAttribute('role','img');svg.setAttribute('aria-label','对比图表，完整数据见下表');
 const colors=['#6dabbc','#b3a4e1'],max=Math.max(...chart.series.flatMap(s=>s.values))*1.15;
 const shape=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,v));if(text!==undefined)e.textContent=text;svg.append(e);};
 chart.series.forEach((s,i)=>{shape('rect',{x:90+i*165,y:5,width:10,height:10,fill:colors[i]});shape('text',{x:105+i*165,y:15,fill:'#9fb7cf','font-size':11},s.name);});
 chart.labels.forEach((label,i)=>{const base=78+i*139;chart.series.forEach((s,j)=>{const h=s.values[i]/max*145;shape('rect',{x:base+j*30,y:190-h,width:23,height:h,rx:3,fill:colors[j]});shape('text',{x:base+j*30+11,y:184-h,fill:'#bfd0dd','font-size':11,'text-anchor':'middle'},s.values[i]);});shape('text',{x:base+25,y:216,fill:'#9eb6cc','font-size':10,'text-anchor':'middle'},label);});
 return el('div',{},svg,table);
}
async function addEnglishRecord(key,title,question,attempt,solution,cause,action){
 const exists=state.records.find(r=>r.originKey===key);
 if(exists){toast('这道题已在错题本中');return;}
 state.records.unshift({id:uid(),title,subject:'english',node:'',source:key.includes('ai-')?'AI生成练习 · 非真题 · 可能有误':'工作台原创英语练习',question,attempt,solution,action,causes:cause,images:[],created:datestr(),updated:datestr(),due:datestr(),stage:0,history:[],originKey:key});
 event('record','英语错题：'+title);if(await persist()){toast('已加入错题复盘，随时可独立重做');renderNav();}
}
let confirmResolve=null;
function confirm(title,message){
 if(confirmResolve)return Promise.resolve(false);
 $('confirm-title').textContent=title;$('confirm-text').textContent=message;
 $('confirm-dialog').showModal();
 return new Promise(resolve=>confirmResolve=resolve);
}
function finishConfirm(value){
 $('confirm-dialog').close();const done=confirmResolve;confirmResolve=null;done?.(value);
}
$('confirm-yes').onclick=()=>finishConfirm(true);$('confirm-no').onclick=()=>finishConfirm(false);
$('confirm-dialog').addEventListener('cancel',e=>{e.preventDefault();finishConfirm(false);});
function download(name,content,mime='application/json'){
 const url=URL.createObjectURL(new Blob([content],{type:mime+';charset=utf-8'}));
 const link=el('a',{href:url,download:name});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function exportBackup(){
 try{
  const status=$('backup-downloads');status.replaceChildren(el('p',{},'正在读取照片并生成备份…'));
  const outputs=await KSMStore.exportStudy(state,message=>{status.replaceChildren(el('p',{},message));});
  status.replaceChildren(el('p',{},outputs.length>1?'已按附件大小分卷，请保存下面全部文件；恢复时一次选择全部分卷。':'备份已就绪。ZIP内包含错题照片和重做记录；不含API Key、本机资料或AI题库。'));
  for(const output of outputs)status.append(button('下载 '+output.name,()=>KSMStore.download(output.name,output.blob)));
  if(outputs.length===1)KSMStore.download(outputs[0].name,outputs[0].blob);
  if(!$('settings-dialog').open)openSettings();
  toast('备份已生成，请保存到文件中');
 }catch(e){toast('导出失败：'+e.message);}
}
function showStats(){
 $('settings-stats').textContent='错题 '+state.records.length+' 道 · 已学词 '+vocabStats().seen+' 个 · 自定义词 '+state.customWords.length+' 个 · 草稿 '+Object.keys(state.writing).length+' 篇';
}
async function storageInfo(){
 try{
  const retained=await navigator.storage?.persisted?.(),usage=await navigator.storage?.estimate?.();
  $('persistent-status').textContent=(retained?'浏览器已允许持久存储。':'浏览器可能在空间不足时清理本站数据，请定期导出。')+(usage?.usage?' 本站约占用 '+(usage.usage/1024/1024).toFixed(1)+' MB。':'');
 }catch{$('persistent-status').textContent='此浏览器无法报告存储状态，请定期导出备份。';}
 $('persist-request').disabled=!navigator.storage?.persist;
}
function openSettings(){showStats();$('settings-dialog').showModal();storageInfo();}
$('backup-open').onclick=openSettings;$('mobile-backup').onclick=openSettings;$('settings-close').onclick=()=>$('settings-dialog').close();
$('backup-shortcut').onclick=exportBackup;$('export-all').onclick=exportBackup;
$('storage-export').onclick=exportBackup;
$('persist-request').onclick=async()=>{
 try{const ok=await navigator.storage.persist();await storageInfo();toast(ok?'已获准持久存储，仍建议定期备份':'浏览器未授予持久存储，请使用导出备份');}catch{toast('此浏览器暂不支持申请，请导出备份');}
};
$('import-open').onclick=()=>{$('import-file').value='';$('import-file').click();};
$('import-file').onchange=async e=>{
 pendingImport=null;$('import-preview').hidden=true;if(!e.target.files.length)return;
 try{
  pendingImport=await KSMStore.inspectBackups([...e.target.files],validateState);
  $('import-text').textContent='共 '+pendingImport.parts+' 卷，'+(pendingImport.bytes/1048576).toFixed(1)+' MiB；包含 '+pendingImport.state.records.length+' 道错题。确认后替换当前复盘与英语记录；天赋树、资料库、AI题库和API配置保持原样。建议先导出当前备份。';
  $('import-preview').hidden=false;
 }catch(error){toast('无法导入：'+error.message);}
};
$('import-cancel').onclick=()=>{pendingImport=null;$('import-preview').hidden=true;};
$('import-confirm').onclick=async()=>{
 if(!pendingImport)return;const incoming=pendingImport;
 if(!await confirm('替换复盘与英语记录？','请确认已保存需要保留的备份。确认后再读取并校验照片。'))return;
 const trigger=$('import-confirm');trigger.disabled=true;
 try{
  const restored=await incoming.materialize();state=restored;pendingImport=null;reviewQueue=[];vocabQueue=[];
  if(await persist()){$('import-preview').hidden=true;$('settings-dialog').close();view=app==='english'?'vocab':'dashboard';route(true);render();toast('备份已恢复');}
 }catch(error){toast('恢复失败：'+error.message);}finally{trigger.disabled=false;}
};
document.querySelectorAll('[data-app]').forEach(b=>b.onclick=()=>setApp(b.dataset.app));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')persist();});
if(window.__KSM_QA__)window.STUDY_TEST={snapshot:()=>JSON.parse(JSON.stringify(state)),flush:()=>writeQueue,navigate:(next,id)=>navigate(next,id),counts:()=>({words:E.words.length,sentences:E.sentences.length,readings:E.readings.length,writings:E.writings.length})};
new ResizeObserver(entries=>{document.documentElement.style.setProperty('--top-height',entries[0].target.getBoundingClientRect().height+'px');}).observe(document.querySelector('.top'));
const requestNew=new URLSearchParams(location.search).get('new')==='1',requestNode=new URLSearchParams(location.search).get('node');
readRoute();route(true);render();document.documentElement.dataset.studyReady='true';
if(requestNew){openRecord();if(nodes.has(requestNode)){$('record-node').value=requestNode;$('record-subject').value=nodes.get(requestNode).subject;}}
})();
