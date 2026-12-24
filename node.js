'use strict';
(async()=>{
 const host=document.getElementById('node-main'),id=new URLSearchParams(location.search).get('node');
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cls)n.className=cls;return n;};
 const link=(text,href,cls='secondary')=>{const a=el('a',text,cls);a.href=href;return a;};
 const button=(text,fn,cls='secondary')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
 const section=(title,text)=>{const s=el('section',null,'panel');s.append(el('h2',title),el('div',text,'node-math'));return s;};
 await KSMLibrary.ready;KSMLibrary.apply(APP_DATA);
 const node=APP_DATA.nodes.find(n=>n.id===id);
 host.replaceChildren();
 if(!node){host.append(el('h1','未找到这个考点'),el('p','若这是文档新增的考点，请先在本设备导入对应资料索引。','notice'),link('导入本机资料','sources.html'),link('返回天赋树','index.html'));document.documentElement.dataset.nodeReady='true';return;}
 const chapter=APP_DATA.chapters.find(c=>c.id===node.chapter);document.title=node.title+' · 知识星图';
 host.append(el('div','KNOWLEDGE / '+node.id,'eyebrow'),el('div',(node.subject==='math'?'数学二':'传热学')+' › '+chapter.title,'node-breadcrumb'),el('h1',node.title));
 const actions=el('div',null,'button-row node-actions');actions.append(link('← 返回天赋树','index.html?node='+encodeURIComponent(node.id)),link('＋ 记录关联错题','study.html?app=review&new=1&node='+encodeURIComponent(node.id)));host.append(actions);
 const origin=node.origin==='user-doc'?'依据本机文档整理':node.origin==='mixed'?'本机文档与内置示范':'仅内置示范，尚未定位到你的文档';
 host.append(el('p',origin+' · '+(node.needsReview?'内容与公式待核对':'本次已核对来源页')+' · '+node.level+'为复习优先级，不是实测考频','notice'+(node.needsReview?' warn':'')));
 const grid=el('div',null,'node-grid'),content=el('div',null),aside=el('aside',null,'node-aside');grid.append(content,aside);host.append(grid);
 const refs=el('section',null,'panel');refs.append(el('h2','文档定位'));
 for(const ref of node.docRefs||[]){
  const source=KSMLibrary.getIndex()?.sources.find(s=>s.id===ref.sourceId),card=el('div',null,'source-card'+(ref.confidence!=='verified'?' source-caution':''));
  card.append(el('div',source?.title||ref.sourceId,'source-path'),el('p',ref.path.join(' › ')),el('p','PDF物理第 '+ref.page+' 页 / 段落锚点 '+ref.para+' · '+(ref.confidence==='verified'?'页码已核对':'OCR定位待核对'),'small'),el('p',ref.excerpt,'muted'),link('打开本机PDF到此页','sources.html?source='+encodeURIComponent(ref.sourceId)+'&page='+ref.page+'#viewer'));
  refs.append(card);
 }
 if(!node.docRefs?.length)refs.append(el('p','这里显示内置示范。导入资料后，只有确实匹配到文档的考点才会附上来源页。','muted'),link('导入资料索引','sources.html'));
 refs.append(el('p','原PDF只在你选择文件后在本机打开；本站不托管文档正文。','node-source-note'));content.append(refs);
 content.append(section('核心概念',node.core),section('公式与适用条件',node.formula||'扫描公式未可靠提取，请查看定位原页。'),section('解题入口',node.method),section('易错点',node.pitfall));
 const lesson=node.lesson,lecture=el('section',null,'panel');lecture.append(el('h2','分步文字讲解'),el('p',lesson.origin||origin,'small'),el('div',lesson.question,'node-math'));
 const steps=(lesson.steps||[]).map(s=>typeof s==='string'?{type:'derive',text:s}:s),player=el('div',null,'node-player'),phase=el('div',null,'eyebrow'),board=el('p',null,'node-math');player.append(phase,board);
 let index=0,timer=null,speed=1;const controls=el('div',null,'button-row'),stepList=el('ol',null,'node-steps');
 steps.forEach(s=>{const li=el('li',null);li.dataset.type=s.type;li.append(el('div',s.type==='condition'?'适用条件':s.type==='conclude'?'归纳结论':'推导过程','step-label'),el('div',s.text,'node-math'));stepList.append(li);});
 function math(n){renderMathInElement(n,{delimiters:[{left:'\\(',right:'\\)',display:false},{left:'\\[',right:'\\]',display:true}],throwOnError:false,trust:false});}
 function paint(){const s=steps[index];phase.textContent='STEP '+(index+1)+' / '+steps.length;board.textContent=s?.text||'此处暂未整理出可靠的分步推导，请回到文档定位页。';math(board);[...stepList.children].forEach((li,i)=>li.classList.toggle('step-active',i===index));}
 function stop(){clearTimeout(timer);timer=null;play.textContent='自动逐步阅读';}
 function run(){if(index>=steps.length-1)index=0;paint();play.textContent='暂停';timer=setTimeout(()=>{index++;if(index>=steps.length){index=steps.length-1;stop();paint();return;}runNext();},Math.max(4500,(steps[index]?.text.length||20)*95)/speed);}
 function runNext(){paint();timer=setTimeout(()=>{if(index>=steps.length-1){stop();return;}index++;runNext();},Math.max(4500,(steps[index]?.text.length||20)*95)/speed);}
 const play=button('自动逐步阅读',()=>{if(timer)stop();else run();},'primary');
 const speedSelect=document.createElement('select');speedSelect.setAttribute('aria-label','文字阅读速度');speedSelect.style.width='90px';for(const v of[.75,1,1.5,2])speedSelect.add(new Option(v+'×',v,v===1,v===1));speedSelect.onchange=()=>{speed=Number(speedSelect.value);if(timer){stop();run();}};
 controls.append(button('上一步',()=>{stop();index=Math.max(0,index-1);paint();}),play,button('下一步',()=>{stop();index=Math.min(steps.length-1,index+1);paint();}),speedSelect);
 lecture.append(player,controls,stepList,el('h3','结论'),el('div',lesson.answer,'node-math'));
 if(lesson.conditions?.length)lecture.append(el('h3','使用前检查'),el('div',lesson.conditions.join('\n'),'node-math'));
 if(lesson.check)lecture.append(el('h3','自检问题'),el('p',lesson.check,'node-math'));
 content.append(lecture);
 if(node.builtinLesson){const detail=document.createElement('details');detail.className='panel';detail.append(el('summary','内置补充例题（与文档推导分开标注）'),el('div',node.builtinLesson.question,'node-math'));const list=el('ol',null,'node-steps');for(const s of node.builtinLesson.steps){list.append(el('li',typeof s==='string'?s:s.text,'node-math'));}detail.append(list,el('p',node.builtinLesson.answer,'node-math'));content.append(detail);}
 const progressPanel=section('学习标记','与天赋树共用本机进度；标记来自你的自评。'),progressButtons=el('div',null,'node-progress'),progressLabel=el('p','','small');
 function progressRead(){try{return JSON.parse(localStorage.getItem('knowledge-constellation-v1')||'null')||{version:1,progress:{},selected:node.id};}catch{return{version:1,progress:{},selected:node.id};}}
 function progressSet(value){try{const p=progressRead();if(!p.progress||typeof p.progress!=='object')p.progress={};if(value)p.progress[node.id]=value;else delete p.progress[node.id];p.selected=node.id;p.version=1;localStorage.setItem('knowledge-constellation-v1',JSON.stringify(p));progressLabel.textContent=['待探索','学习中','已掌握'][value];}catch{progressLabel.textContent='浏览器未允许保存，请退出无痕模式后重试。';}}
 progressButtons.append(button('待探索',()=>progressSet(0)),button('学习中',()=>progressSet(1)),button('已掌握',()=>progressSet(2),'primary'));progressLabel.textContent=['待探索','学习中','已掌握'][progressRead().progress?.[node.id]||0];progressPanel.append(progressButtons,progressLabel);aside.append(progressPanel);
 const prerequisites=section('建议先学','连线只是复习建议，不阻止你跨章节学习。');for(const pid of node.prerequisites){const p=APP_DATA.nodes.find(n=>n.id===pid);if(p)prerequisites.append(link(p.title,'node.html?node='+pid,'related-record'));}aside.append(prerequisites);
 const records=section('关联错题','读取当前设备的错题记录。');aside.append(records);
 try{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('knowledge-study-hub',1);req.onupgradeneeded=()=>req.result.createObjectStore('kv');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  const state=await new Promise((resolve,reject)=>{const r=db.transaction('kv','readonly').objectStore('kv').get('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();
  const related=(state?.records||[]).filter(r=>r.node===node.id);
  for(const r of related)records.append(link(r.title,'study.html?app=review&view=detail&id='+encodeURIComponent(r.id),'related-record'));
  if(!related.length)records.append(el('p','这个考点还没有关联错题。','small'));
 }catch{records.append(el('p','暂时无法读取错题，请回工作台检查本机存储。','small'));}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});window.addEventListener('pagehide',stop);
 math(host);paint();document.documentElement.dataset.nodeReady='true';
})();
