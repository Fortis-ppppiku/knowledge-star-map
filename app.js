'use strict';
(async () => {
  await KSMLibrary.ready;KSMLibrary.apply(window.APP_DATA);
  const data=window.APP_DATA, $=id=>document.getElementById(id);
  const nodes=new Map(data.nodes.map(n=>[n.id,n])), chapters=new Map(data.chapters.map(c=>[c.id,c]));
  const NS='http://www.w3.org/2000/svg', STORAGE='knowledge-constellation-v1';
  const STATES=['待探索','学习中','已掌握'], SUBJECTS={math:'数学二',heat:'传热学'};
  let progress={},selected='M15',subject='math',currentTab='example';
  let reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches,persist=true;
  let toastTimer, pendingImport=null,searchIndex=-1,searchMatches=[],graphEls=new Map(),currentEdges=[];
  const map=$('map'),world=$('world');
  const view={x:0,y:0,scale:1,width:0,height:0};
  let viewFrame=0,initialized=false;
  const player={slides:[],index:-1,time:0,total:0,playing:false,speed:1,frame:0,stamp:0};
  const pointers=new Map();let gesture=null,pinch=null;
  const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
  function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').classList.add('visible');toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),3200);}
  function validateProgress(raw){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('学习进度必须是对象');
    const result={};
    for(const [id,value] of Object.entries(raw)){
      if(!nodes.has(id)&&!/^D_[MH]_[a-f0-9]{8}$/.test(id))throw new Error('包含未知考点编号：'+id.slice(0,20));
      if(![0,1,2].includes(value))throw new Error('考点状态必须是0、1或2');
      if(value)result[id]=value;
    }return result;
  }
  try{
    const stored=JSON.parse(localStorage.getItem(STORAGE)||'null');
    if(stored&&stored.version===1){
      progress=validateProgress(stored.progress);
      if(nodes.has(stored.selected)){selected=stored.selected;subject=nodes.get(selected).subject;}
      if(typeof stored.reduceMotion==='boolean')reduceMotion=stored.reduceMotion;
    }
  }catch(error){
    if(error.name==='SecurityError'||error.name==='QuotaExceededError')persist=false;
    else setTimeout(()=>toast('原进度无法读取，已使用空白进度；可导入有效备份。'),300);
  }
  function save(){
    try{localStorage.setItem(STORAGE,JSON.stringify({version:1,progress,selected,reduceMotion}));persist=true;}catch(_){persist=false;}
    $('save-status').textContent=persist?'进度自动保存在本机':'浏览器未允许保存 · 请导出备份';
    $('save-status').style.color=persist?'':'#e2ad71';
  }
  function renderMath(element){renderMathInElement(element,{delimiters:[{left:'\\(',right:'\\)',display:false},{left:'\\[',right:'\\]',display:true}],throwOnError:false,strict:'ignore',trust:false});}
  function mathText(element,text){element.textContent=text;renderMath(element);}
  function sEl(tag,attrs={},text){const e=document.createElementNS(NS,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=text;return e;}
  function nodeStatus(id){return progress[id]||0;}
  function updateStats(){
    const ns=data.nodes.filter(n=>n.subject===subject),mastered=ns.filter(n=>nodeStatus(n.id)===2).length,percent=Math.round(mastered/ns.length*100);
    $('subject-count').textContent=ns.length;$('mastered-count').textContent=mastered;$('progress-percent').textContent=percent+'%';
    $('progress-arc').style.strokeDashoffset=182.21*(1-mastered/ns.length);$('xp-count').textContent=mastered*10+' XP';$('xp-bar').style.width=percent+'%';
    document.querySelectorAll('.chapter-button').forEach(b=>{
      const c=chapters.get(b.dataset.chapter),done=c.nodes.filter(id=>nodeStatus(id)===2).length;
      b.querySelector('.chapter-bar i').style.width=done/c.nodes.length*100+'%';b.querySelector('.chapter-status small').textContent=done+'/'+c.nodes.length;
      b.setAttribute('aria-label',c.title+'，已掌握'+done+'个，共'+c.nodes.length+'个');
    });
  }
  function renderNavigation(){
    const host=$('chapter-list');host.replaceChildren();const cs=data.chapters.filter(c=>c.subject===subject);
    $('chapter-total').textContent=String(cs.length).padStart(2,'0')+' CHAPTERS';
    cs.forEach((c,index)=>{
      const b=document.createElement('button');b.type='button';b.className='chapter-button';b.dataset.chapter=c.id;
      const num=document.createElement('span');num.className='chapter-number';num.textContent=String(index+1).padStart(2,'0');
      const info=document.createElement('span');info.className='chapter-info';
      const name=document.createElement('span');name.className='chapter-name';name.textContent=c.shortTitle;
      const row=document.createElement('span');row.className='chapter-status';const bar=document.createElement('span');bar.className='chapter-bar';bar.append(document.createElement('i'));
      row.append(bar,document.createElement('small'));info.append(name,row);b.append(num,info);
      b.addEventListener('click',()=>{selectNode(c.nodes.includes(selected)?selected:c.nodes[0],{focus:true});closeSidebar();});host.append(b);
    });
    document.querySelectorAll('.subject-button').forEach(b=>{const a=b.dataset.subject===subject;b.classList.toggle('active',a);b.setAttribute('aria-pressed',String(a));});
    $('graph-subject').textContent=subject==='math'?'MATHEMATICS II / KNOWLEDGE MAP':'HEAT TRANSFER / KNOWLEDGE MAP';updateStats();
  }
  const icons=['M-10 5L-3-7 3 7 10-5','M-10 7Q-3-11 2 0T10-8M-10 0H10','M-9 8V-8H9M-5 5Q0-7 7-3','M-8-7H8V7H-8ZM0-7V7M-8 0H8','M-9 7L0-9 9 7ZM-5 0H5','M-10-5Q0-11 10-5M-10 1Q0-5 10 1M-10 7Q0 1 10 7'];
  function edgeCurve(a,b,cross=false){
    const dx=b.x-a.x,dy=b.y-a.y;
    if(cross)return'M'+a.x+' '+a.y+'C'+(a.x+dx*.5)+' '+a.y+' '+(b.x-dx*.5)+' '+b.y+' '+b.x+' '+b.y;
    const midX=(a.x+b.x)/2,midY=(a.y+b.y)/2,dist=Math.hypot(dx,dy)||1,bend=Math.min(32,dist*.13);
    return'M'+a.x+' '+a.y+'Q'+(midX-dy/dist*bend)+' '+(midY+dx/dist*bend)+' '+b.x+' '+b.y;
  }
  function buildGraph(){
    ['hubs','nodes','edges','cross-edges'].forEach(id=>$(id).replaceChildren());graphEls.clear();currentEdges=[];
    for(const c of data.chapters.filter(c=>c.subject===subject)){
      const hub=sEl('g',{class:'hub',transform:'translate('+c.x+' '+c.y+')',role:'button',tabindex:0,'aria-label':'聚焦章节：'+c.title,'data-hub':c.id});
      hub.append(sEl('circle',{r:235,class:'hub-ring'}),sEl('circle',{r:155,class:'hub-orbit'}),sEl('circle',{r:66,class:'hub-decoration'}),sEl('circle',{r:58,class:'hub-circle'}),sEl('path',{d:'M-20-44H-10M10 44H20M-44 10V20M44-20V-10',class:'hub-decoration'}));
      const label=sEl('text',{class:'hub-title','text-anchor':'middle'});c.hubLines.forEach((l,i)=>label.append(sEl('tspan',{x:0,y:-6+i*20},l)));
      hub.append(label,sEl('text',{x:0,y:37,'text-anchor':'middle',class:'hub-counter'},c.nodes.length+' NODES'),sEl('text',{x:0,y:-267,'text-anchor':'middle',class:'hub-label-title'},c.shortTitle));
      hub.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectNode(c.nodes[0],{focus:true});}});$('hubs').append(hub);
    }
    const ns=data.nodes.filter(n=>n.subject===subject);
    for(const n of ns){
      if(!n.prerequisites.some(id=>nodes.get(id)?.chapter===n.chapter))$('edges').append(sEl('path',{d:edgeCurve(chapters.get(n.chapter),n),class:'graph-edge',opacity:.5}));
      for(const pid of n.prerequisites){
        const p=nodes.get(pid);if(!p||p.subject!==subject)continue;
        const cross=p.chapter!==n.chapter,el=sEl('path',{d:edgeCurve(p,n,cross),class:cross?'cross-edge':'graph-edge'});
        $(cross?'cross-edges':'edges').append(el);currentEdges.push({el,from:p.id,to:n.id,cross});
      }
      const g=sEl('g',{transform:'translate('+n.x+' '+n.y+')',class:'talent-node','data-node':n.id,role:'button',tabindex:0});
      const shape=n.level==='A'?'M0-26 22.5-13 22.5 13 0 26-22.5 13-22.5-13Z':'M-18-18 18-18 25 0 18 18-18 18-25 0Z';
      g.append(sEl('circle',{r:39,class:'selected-pulse',visibility:'hidden'}),sEl('circle',{r:32,class:'node-ring'}),sEl('path',{d:shape,class:'node-shape'}),sEl('path',{d:icons[n.icon%icons.length],class:'node-icon','stroke-linecap':'round','stroke-linejoin':'round'}),sEl('circle',{cx:22,cy:20,r:4,class:'node-dot'}),sEl('text',{x:0,y:-41,class:'node-code','text-anchor':'middle'},n.id));
      const label=sEl('text',{class:'node-label','text-anchor':'middle'});n.mapLines.forEach((l,i)=>label.append(sEl('tspan',{x:0,y:50+i*17},l)));g.append(label);
      g.addEventListener('keydown',e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();selectNode(n.id);}
        if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
          e.preventDefault();const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
          const next=ns.filter(o=>(o.x-n.x)*d[0]+(o.y-n.y)*d[1]>1).sort((a,b)=>Math.hypot(a.x-n.x,a.y-n.y)-Math.hypot(b.x-n.x,b.y-n.y))[0];
          if(next){graphEls.get(next.id)?.focus();selectNode(next.id,{focus:true});}
        }
      });
      g.addEventListener('pointerenter',e=>{
        if(pointers.size)return;
        const tip=$('node-tooltip');tip.replaceChildren(document.createTextNode(n.title));
        const small=document.createElement('small');small.textContent=n.id+' · '+STATES[nodeStatus(n.id)]+' · 点击查看';tip.append(small);
        const b=map.getBoundingClientRect();tip.style.left=clamp(e.clientX-b.left+16,10,b.width-230)+'px';tip.style.top=clamp(e.clientY-b.top+16,10,b.height-70)+'px';tip.hidden=false;
      });
      g.addEventListener('pointerleave',()=>$('node-tooltip').hidden=true);$('nodes').append(g);graphEls.set(n.id,g);
    }
    $('cross-edges').style.display=$('cross-toggle').checked?'':'none';buildMinimap();refreshNodeVisuals();
  }
  function refreshNodeVisuals(){
    const n=nodes.get(selected);
    for(const[id,el]of graphEls){
      const status=nodeStatus(id);el.classList.toggle('selected',id===selected);el.classList.toggle('learning',status===1);el.classList.toggle('mastered',status===2);
      el.setAttribute('aria-label',id+' '+nodes.get(id).title+'，'+STATES[status]);el.setAttribute('aria-pressed',String(id===selected));el.querySelector('.selected-pulse').setAttribute('visibility',id===selected?'visible':'hidden');
    }
    currentEdges.forEach(({el,from,to,cross})=>{el.classList.toggle('related',from===selected||to===selected);if(!cross)el.classList.toggle('mastered',nodeStatus(from)===2&&nodeStatus(to)===2);});
    document.querySelectorAll('.chapter-button').forEach(b=>{const a=b.dataset.chapter===n.chapter;b.classList.toggle('active',a);if(a)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});
    $('graph-title').textContent=chapters.get(n.chapter).shortTitle;updateMiniNodes();updateStats();
  }
  function updateNodeControls(){
    const state=nodeStatus(selected);$('node-state').textContent=STATES[state];
    $('learning-button').textContent=state===0?'开始学习':state===1?'撤销学习标记':'重温此考点';
    $('master-button').textContent=state===2?'✓ 已掌握 · 撤销':'✓ 标记掌握';$('master-button').classList.toggle('mastered',state===2);
  }
  function changeProgress(value){if(value)progress[selected]=value;else delete progress[selected];save();updateNodeControls();refreshNodeVisuals();}
  function selectNode(id,options={}){
    if(!nodes.has(id))return;pausePlayer();
    const n=nodes.get(id),changedSubject=subject!==n.subject;selected=id;
    if(changedSubject){subject=n.subject;renderNavigation();buildGraph();}
    $('open-node').href='node.html?node='+encodeURIComponent(n.id);
    $('node-origin').textContent=n.origin==='user-doc'?'依据本机文档 · '+(n.needsReview?'待核对':'来源页已核对'):'仅内置示范 · 尚未关联本机文档';
    $('node-id').textContent=n.id;$('node-title').textContent=n.title;$('node-chapter').textContent=SUBJECTS[n.subject]+' / '+chapters.get(n.chapter).shortTitle;
    $('node-level').textContent=n.level+' · '+data.levelNames[n.level];$('node-level').style.color=n.level==='X'?'#b7a9e0':n.level==='B'?'#8facdb':'#ddb47a';
    const prereqs=$('prereq-list');prereqs.replaceChildren();
    if(!n.prerequisites.length){const t=document.createElement('span');t.className='prereq-empty';t.textContent='基础起点，可直接学习';prereqs.append(t);}
    else n.prerequisites.forEach(pid=>{const p=nodes.get(pid),b=document.createElement('button');b.className='prereq-chip';b.textContent=(nodeStatus(pid)===2?'✓ ':'')+p.mapTitle;b.title=pid+' · '+p.title;b.addEventListener('click',()=>selectNode(pid,{focus:true}));prereqs.append(b);});
    mathText($('question'),n.lesson.question);const steps=$('solution-steps');steps.replaceChildren();
    n.lesson.steps.forEach(step=>{const li=document.createElement('li');mathText(li,typeof step==='string'?step:step.text);steps.append(li);});
    mathText($('answer'),n.lesson.answer);mathText($('concept-core'),n.core);mathText($('concept-formula'),n.formula);mathText($('concept-method'),n.method);mathText($('pitfall'),n.pitfall);
    $('solution').hidden=true;$('show-solution').setAttribute('aria-expanded','false');$('show-solution').replaceChildren(document.createTextNode('查看完整解题思路 '));const arr=document.createElement('span');arr.textContent='↓';$('show-solution').append(arr);
    const host=$('next-nodes');host.replaceChildren();const successors=data.nodes.filter(o=>o.prerequisites.includes(id)).slice(0,4);
    if(successors.length)successors.forEach(o=>{const b=document.createElement('button');b.className='related-chip';b.textContent=o.id+' '+o.mapTitle+' ↗';b.addEventListener('click',()=>selectNode(o.id,{focus:true}));host.append(b);});
    else{const t=document.createElement('span');t.className='no-next';t.textContent='分支终点 · 可以回到全图探索其他章节';host.append(t);}
    buildPlayer(n);updateNodeControls();refreshNodeVisuals();save();
    if(options.focus||changedSubject)focusChapter(n.chapter);if(options.tab)switchTab(options.tab);
    $('detail-content').scrollTop=0;document.title=n.title+' · 知识星图';
  }
  function switchTab(tab){
    if(!['example','concept','lecture'].includes(tab))return;if(currentTab==='lecture'&&tab!=='lecture')pausePlayer();currentTab=tab;
    document.querySelectorAll('[data-tab]').forEach(b=>{const a=b.dataset.tab===tab;b.setAttribute('aria-selected',String(a));b.tabIndex=a?0:-1;$('panel-'+b.dataset.tab).hidden=!a;});
  }
  function centerAt(x,y,scale,animate=true){const b=map.getBoundingClientRect();animateView({x:b.width/2-x*scale,y:b.height/2+25-y*scale,scale},animate);}
  function focusChapter(id,animate=true){const c=chapters.get(id),b=map.getBoundingClientRect();centerAt(c.x,c.y,clamp(Math.min((b.width-45)/570,(b.height-150)/595),.32,1.17),animate);}
  function fitAll(animate=true){
    const ns=data.nodes.filter(n=>n.subject===subject),b=map.getBoundingClientRect(),minX=Math.min(...ns.map(n=>n.x))-80,maxX=Math.max(...ns.map(n=>n.x))+80,minY=Math.min(...ns.map(n=>n.y))-85,maxY=Math.max(...ns.map(n=>n.y))+95;
    centerAt((minX+maxX)/2,(minY+maxY)/2,clamp(Math.min((b.width-50)/(maxX-minX),(b.height-170)/(maxY-minY)),.14,1.3),animate);
  }
  function animateView(target,animate){
    cancelAnimationFrame(viewFrame);
    if(!animate||reduceMotion){Object.assign(view,target);applyView();return;}
    const start={x:view.x,y:view.y,scale:view.scale},t0=performance.now();
    function tick(now){const t=clamp((now-t0)/330,0,1),e=1-Math.pow(1-t,3);view.x=start.x+(target.x-start.x)*e;view.y=start.y+(target.y-start.y)*e;view.scale=start.scale+(target.scale-start.scale)*e;applyView();if(t<1)viewFrame=requestAnimationFrame(tick);}viewFrame=requestAnimationFrame(tick);
  }
  function applyView(){
    world.setAttribute('transform','translate('+view.x.toFixed(2)+' '+view.y.toFixed(2)+') scale('+view.scale.toFixed(4)+')');
    $('zoom-label').textContent=Math.round(view.scale*100)+'%';const b=map.getBoundingClientRect();
    $('coordinate-readout').textContent='X '+Math.round((b.width/2-view.x)/view.scale)+' · Y '+Math.round((b.height/2-view.y)/view.scale);
    const r=$('mini-viewport');if(r){r.setAttribute('x',-view.x/view.scale);r.setAttribute('y',-view.y/view.scale);r.setAttribute('width',b.width/view.scale);r.setAttribute('height',b.height/view.scale);}
  }
  function zoomAt(factor,x,y){cancelAnimationFrame(viewFrame);const scale=clamp(view.scale*factor,.14,2.1),wx=(x-view.x)/view.scale,wy=(y-view.y)/view.scale;view.scale=scale;view.x=x-wx*scale;view.y=y-wy*scale;applyView();}
  function buildMinimap(){
    const mini=$('minimap-svg');mini.replaceChildren();
    for(const c of data.chapters.filter(c=>c.subject===subject))mini.append(sEl('circle',{cx:c.x,cy:c.y,r:55,class:'mini-hub'}));
    for(const n of data.nodes.filter(n=>n.subject===subject))mini.append(sEl('circle',{cx:n.x,cy:n.y,r:18,class:'mini-node','data-mini':n.id}));
    mini.append(sEl('rect',{id:'mini-viewport',class:'mini-viewport',rx:20}));applyView();
  }
  function updateMiniNodes(){document.querySelectorAll('[data-mini]').forEach(e=>{e.classList.toggle('selected',e.dataset.mini===selected);e.classList.toggle('mastered',nodeStatus(e.dataset.mini)===2);});}
  $('minimap-svg').addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();const p=new DOMPoint(e.clientX,e.clientY).matrixTransform($('minimap-svg').getScreenCTM().inverse());centerAt(p.x,p.y,view.scale);});
  map.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('.map-tools,.minimap'))return;cancelAnimationFrame(viewFrame);$('node-tooltip').hidden=true;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});map.setPointerCapture(e.pointerId);
    if(pointers.size===1)gesture={x:e.clientX,y:e.clientY,vx:view.x,vy:view.y,moved:false,node:e.target.closest('[data-node]')?.dataset.node,hub:e.target.closest('[data-hub]')?.dataset.hub};
    else if(pointers.size===2){const[a,b]=[...pointers.values()],r=map.getBoundingClientRect(),cx=(a.x+b.x)/2-r.left,cy=(a.y+b.y)/2-r.top;pinch={dist:Math.hypot(a.x-b.x,a.y-b.y),scale:view.scale,wx:(cx-view.x)/view.scale,wy:(cy-view.y)/view.scale};if(gesture)gesture.moved=true;}
  });
  map.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===2&&pinch){const[a,b]=[...pointers.values()],r=map.getBoundingClientRect();view.scale=clamp(pinch.scale*Math.hypot(a.x-b.x,a.y-b.y)/(pinch.dist||1),.14,2.1);view.x=(a.x+b.x)/2-r.left-pinch.wx*view.scale;view.y=(a.y+b.y)/2-r.top-pinch.wy*view.scale;applyView();}
    else if(gesture&&pointers.size===1){const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;if(Math.hypot(dx,dy)>5)gesture.moved=true;if(gesture.moved){view.x=gesture.vx+dx;view.y=gesture.vy+dy;map.classList.add('dragging');applyView();}}
  });
  function endPointer(e,cancelled=false){
    if(!pointers.has(e.pointerId))return;const click=!cancelled&&gesture&&!gesture.moved&&pointers.size===1,node=gesture?.node,hub=gesture?.hub;
    pointers.delete(e.pointerId);gesture=null;pinch=null;if(map.hasPointerCapture(e.pointerId))map.releasePointerCapture(e.pointerId);map.classList.remove('dragging');
    if(pointers.size===1){const p=[...pointers.values()][0];gesture={x:p.x,y:p.y,vx:view.x,vy:view.y,moved:true};}
    if(click&&node)selectNode(node);else if(click&&hub)focusChapter(hub);
  }
  map.addEventListener('pointerup',e=>endPointer(e));map.addEventListener('pointercancel',e=>endPointer(e,true));map.addEventListener('lostpointercapture',e=>{if(pointers.has(e.pointerId))endPointer(e,true);});
  map.addEventListener('wheel',e=>{if(e.target.closest('.map-tools,.minimap'))return;e.preventDefault();const b=map.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*(e.deltaMode===1?.035:.0016)),e.clientX-b.left,e.clientY-b.top);},{passive:false});
  $('zoom-in').addEventListener('click',()=>{const b=map.getBoundingClientRect();zoomAt(1.22,b.width/2,b.height/2);});$('zoom-out').addEventListener('click',()=>{const b=map.getBoundingClientRect();zoomAt(1/1.22,b.width/2,b.height/2);});
  $('focus-button').addEventListener('click',()=>focusChapter(nodes.get(selected).chapter));$('overview-button').addEventListener('click',()=>fitAll());$('cross-toggle').addEventListener('change',()=>$('cross-edges').style.display=$('cross-toggle').checked?'':'none');
  new ResizeObserver(es=>{const{width,height}=es[0].contentRect;if(width<10||height<10)return;if(!initialized){initialized=true;view.width=width;view.height=height;focusChapter(nodes.get(selected).chapter,false);}else{view.x+=(width-view.width)/2;view.y+=(height-view.height)/2;view.width=width;view.height=height;applyView();}}).observe(map);

  function duration(text){const readable=text.replace(/\\[a-zA-Z]+/g,'').replace(/[{}\\]/g,'');return clamp(4300+readable.length*85,6500,14000);}
  function formatTime(ms){const s=Math.floor(ms/1000);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
  function buildPlayer(n){
    pausePlayer();player.time=0;player.index=-1;
    const items=[{name:'读题',kicker:'READ THE PROBLEM',text:n.lesson.question},...n.lesson.steps.map((step,i)=>({name:'步骤 '+(i+1),kicker:typeof step==='object'?({condition:'适用条件',derive:'推导过程',conclude:'归纳结论'}[step.type]||'推导过程'):'STEP '+String(i+1).padStart(2,'0'),text:typeof step==='string'?step:step.text})),{name:'结论',kicker:'FINAL ANSWER',text:n.lesson.answer}];
    let time=0;player.slides=items.map(item=>{const d=duration(item.text),out={...item,start:time,duration:d};time+=d;return out;});player.total=time;
    $('lesson-time').textContent=formatTime(time);$('player-lesson-id').textContent=n.id+' / '+n.mapTitle;
    $('lesson-chapters').replaceChildren();
    player.slides.forEach((slide,i)=>{const b=document.createElement('button');b.textContent=slide.name;b.dataset.slide=String(i);b.setAttribute('aria-label','跳转到'+slide.name);b.addEventListener('click',()=>jumpSlide(i));$('lesson-chapters').append(b);});
    renderPlayer(true);
  }
  function renderPlayer(force=false){
    let index=player.slides.findIndex(s=>player.time<s.start+s.duration);if(index<0)index=player.slides.length-1;if(index<0)return;
    const slide=player.slides[index];
    if(force||index!==player.index){
      player.index=index;$('board-kicker').textContent=slide.kicker;mathText($('board-text'),slide.text);
      $('board-footnote').textContent=nodes.get(selected).id+' · '+nodes.get(selected).mapTitle+' / '+String(index+1).padStart(2,'0')+' OF '+String(player.slides.length).padStart(2,'0');
      $('player-phase').textContent=slide.name;$('board-text').classList.remove('enter');void $('board-text').offsetWidth;$('board-text').classList.add('enter');
      document.querySelectorAll('[data-slide]').forEach(b=>{const a=Number(b.dataset.slide)===index;b.classList.toggle('active',a);b.setAttribute('aria-current',a?'step':'false');});
    }
    const percent=player.total?player.time/player.total*100:0;$('seek').value=String(Math.round(percent*10));$('seek').style.setProperty('--progress',percent+'%');
    $('seek').setAttribute('aria-valuetext',slide.name+'，'+formatTime(player.time)+'，总时长'+formatTime(player.total));
    $('play-time').textContent=formatTime(player.time)+' / '+formatTime(player.total);
    $('play-button').textContent=player.playing?'Ⅱ':'▶';$('play-button').setAttribute('aria-label',player.playing?'暂停讲解':'播放讲解');
    $('previous-step').disabled=index===0;$('next-step').disabled=index===player.slides.length-1;
  }
  function framePlayer(now){
    if(!player.playing)return;const elapsed=player.stamp?Math.min(now-player.stamp,1000):0;player.stamp=now;
    player.time=Math.min(player.total,player.time+elapsed*player.speed);renderPlayer();
    if(player.time>=player.total){pausePlayer();return;}player.frame=requestAnimationFrame(framePlayer);
  }
  function playPlayer(){if(player.time>=player.total)player.time=0;player.playing=true;player.stamp=0;renderPlayer();cancelAnimationFrame(player.frame);player.frame=requestAnimationFrame(framePlayer);}
  function pausePlayer(){player.playing=false;player.stamp=0;cancelAnimationFrame(player.frame);if(player.slides.length)renderPlayer();}
  function jumpSlide(index){index=clamp(index,0,player.slides.length-1);player.time=player.slides[index].start;player.stamp=0;renderPlayer(true);}
  $('play-button').addEventListener('click',()=>player.playing?pausePlayer():playPlayer());
  $('previous-step').addEventListener('click',()=>jumpSlide(player.index-1));$('next-step').addEventListener('click',()=>jumpSlide(player.index+1));
  $('seek').addEventListener('input',()=>{player.time=Number($('seek').value)/1000*player.total;player.stamp=0;renderPlayer();});
  $('play-speed').addEventListener('change',()=>{player.speed=Number($('play-speed').value);player.stamp=0;});
  $('start-lecture').addEventListener('click',()=>{switchTab('lecture');playPlayer();if(innerWidth<721)$('lesson-player').scrollIntoView({behavior:reduceMotion?'instant':'smooth',block:'center'});});
  $('fullscreen-button').addEventListener('click',async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else if($('lesson-player').requestFullscreen)await $('lesson-player').requestFullscreen();else toast('此浏览器未提供全屏，可用系统横屏放大阅读。');}
    catch(_){toast('浏览器未允许全屏，请使用页面缩放或横屏阅读。');}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pausePlayer();});
  document.querySelectorAll('[data-tab]').forEach((b,i,bs)=>{
    b.addEventListener('click',()=>switchTab(b.dataset.tab));
    b.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const next=bs[(i+(e.key==='ArrowRight'?1:bs.length-1))%bs.length];switchTab(next.dataset.tab);next.focus();}});
  });
  $('show-solution').addEventListener('click',()=>{const show=$('solution').hidden;$('solution').hidden=!show;$('show-solution').setAttribute('aria-expanded',String(show));$('show-solution').firstChild.textContent=show?'收起解题思路 ':'查看完整解题思路 ';$('show-solution').querySelector('span').textContent=show?'↑':'↓';});
  $('learning-button').addEventListener('click',()=>{const old=nodeStatus(selected);if(old===2){switchTab('lecture');playPlayer();return;}changeProgress(old===1?0:1);toast(old===1?'已撤销学习标记':'已加入学习进度 · 完成后可标记掌握');});
  $('master-button').addEventListener('click',()=>{const old=nodeStatus(selected);changeProgress(old===2?1:2);toast(old===2?'已撤销掌握标记，保留学习中状态':'考点已点亮 · +10 XP');});
  document.querySelectorAll('.subject-button').forEach(b=>b.addEventListener('click',()=>{if(subject===b.dataset.subject)return;selectNode(b.dataset.subject==='math'?'M15':'H06',{focus:true});closeSidebar();hideSearch();}));
  function closeSidebar(){$('sidebar').classList.remove('open');$('menu-toggle').setAttribute('aria-expanded','false');}
  $('menu-toggle').addEventListener('click',()=>{const open=$('sidebar').classList.toggle('open');$('menu-toggle').setAttribute('aria-expanded',String(open));});
  document.addEventListener('pointerdown',e=>{if(!$('sidebar').contains(e.target)&&!$('menu-toggle').contains(e.target))closeSidebar();if(!e.target.closest('.search-wrap'))hideSearch();});
  function hideSearch(){$('search-results').hidden=true;$('search').setAttribute('aria-expanded','false');searchIndex=-1;}
  function updateSearch(){
    const q=$('search').value.trim().toLowerCase(),host=$('search-results');host.replaceChildren();searchIndex=-1;if(!q){hideSearch();return;}
    const scored=data.nodes.map(n=>{
      let score=0;if(n.id.toLowerCase()===q)score=100;else if(n.title.includes(q)||n.mapTitle.includes(q))score=50;else if(n.id.toLowerCase().includes(q))score=40;else if((n.title+n.core+n.formula+n.method+n.lesson.question).toLowerCase().includes(q))score=10;
      return{n,score};
    }).filter(x=>x.score).sort((a,b)=>b.score-a.score);
    searchMatches=scored.slice(0,16).map(x=>x.n);
    if(!searchMatches.length){const p=document.createElement('div');p.className='search-empty';p.textContent='没有找到相关考点，试试“积分”或“H06”。';host.append(p);}
    else{
      const label=document.createElement('div');label.className='search-count';label.textContent='找到 '+scored.length+' 个考点'+(scored.length>16?'，显示前16项':'');host.append(label);
      searchMatches.forEach(n=>{
        const b=document.createElement('button');b.className='search-result';b.role='option';b.setAttribute('aria-selected','false');
        const code=document.createElement('span');code.textContent=n.id;const text=document.createElement('span');text.textContent=n.title;
        const small=document.createElement('small');small.textContent=SUBJECTS[n.subject]+' · '+chapters.get(n.chapter).shortTitle;text.append(small);b.append(code,text);b.addEventListener('click',()=>chooseSearch(n.id));host.append(b);
      });
    }host.hidden=false;$('search').setAttribute('aria-expanded','true');
  }
  function chooseSearch(id){selectNode(id,{focus:true});hideSearch();$('search').value='';$('search').blur();closeSidebar();}
  $('search').addEventListener('input',updateSearch);$('search').addEventListener('focus',()=>{if($('search').value.trim())updateSearch();});
  $('search').addEventListener('keydown',e=>{
    if(e.key==='Escape'){hideSearch();return;}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();if($('search-results').hidden)updateSearch();if(!searchMatches.length)return;
      searchIndex=searchIndex<0?(e.key==='ArrowDown'?0:searchMatches.length-1):(searchIndex+(e.key==='ArrowDown'?1:searchMatches.length-1))%searchMatches.length;
      const bs=[...document.querySelectorAll('.search-result')];bs.forEach((b,i)=>{b.classList.toggle('active',i===searchIndex);b.setAttribute('aria-selected',String(i===searchIndex));});bs[searchIndex]?.scrollIntoView({block:'nearest'});
    }
    if(e.key==='Enter'&&searchMatches.length){e.preventDefault();chooseSearch(searchMatches[searchIndex<0?0:searchIndex].id);}
  });
  document.addEventListener('keydown',e=>{
    const typing=['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
    if(e.key==='/'&&!typing&&!$('help-dialog').open){e.preventDefault();$('search').focus();}
    if(e.key==='Escape'){hideSearch();closeSidebar();}
    if(e.code==='Space'&&!typing&&currentTab==='lecture'&&!$('help-dialog').open&&document.activeElement?.tagName!=='BUTTON'){e.preventDefault();player.playing?pausePlayer():playPlayer();}
  });
  $('help-button').addEventListener('click',()=>{pausePlayer();$('help-dialog').showModal();});$('close-help').addEventListener('click',()=>$('help-dialog').close());
  $('help-dialog').addEventListener('click',e=>{if(e.target===$('help-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
  function exportProgress(){
    const payload={application:'knowledge-constellation',version:1,exportedAt:new Date().toISOString(),progress,selected,reduceMotion};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='知识星图_学习进度_'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('进度备份已导出');
  }
  $('export-button').addEventListener('click',exportProgress);$('export-dialog').addEventListener('click',exportProgress);
  $('import-button').addEventListener('click',()=>{$('import-file').value='';$('import-file').click();});
  $('import-file').addEventListener('change',async()=>{
    const f=$('import-file').files[0];pendingImport=null;$('import-review').hidden=true;if(!f)return;
    try{
      if(f.size>1024*1024)throw new Error('备份文件不能超过1 MB');const raw=JSON.parse(await f.text());
      if(raw.application!=='knowledge-constellation'||raw.version!==1)throw new Error('这不是本软件支持的v1学习进度备份');
      const p=validateProgress(raw.progress);pendingImport={progress:p,selected:nodes.has(raw.selected)?raw.selected:selected};
      const values=Object.values(p);$('import-summary').textContent='备份中有 '+values.filter(x=>x===2).length+' 个已掌握、'+values.filter(x=>x===1).length+' 个学习中的考点。确认后替换当前全部进度。';$('import-review').hidden=false;
    }catch(e){toast('导入失败：'+e.message);}
  });
  $('confirm-import').addEventListener('click',()=>{if(!pendingImport)return;progress=pendingImport.progress;selectNode(pendingImport.selected,{focus:true});pendingImport=null;$('import-review').hidden=true;save();toast('学习进度已恢复');});
  $('cancel-import').addEventListener('click',()=>{pendingImport=null;$('import-review').hidden=true;});
  $('reset-progress').addEventListener('click',()=>$('reset-review').hidden=false);$('cancel-reset').addEventListener('click',()=>$('reset-review').hidden=true);
  $('confirm-reset').addEventListener('click',()=>{progress={};save();updateNodeControls();refreshNodeVisuals();$('reset-review').hidden=true;toast('学习进度已清空');});
  $('motion-toggle').checked=reduceMotion;document.body.classList.toggle('reduced-motion',reduceMotion);
  $('motion-toggle').addEventListener('change',()=>{reduceMotion=$('motion-toggle').checked;document.body.classList.toggle('reduced-motion',reduceMotion);save();});
  const requestedNode=new URLSearchParams(location.search).get('node');
  if(nodes.has(requestedNode)){selected=requestedNode;subject=nodes.get(selected).subject;}
  document.querySelector('.intro-note').textContent=data.nodes.length+'个考点 · '+data.nodes.filter(n=>n.docRefs?.length).length+'个已关联本机资料 · 分步文字讲解。原PDF不上传，来源索引仅保存在你导入的设备。';
  document.querySelectorAll('[data-subject]').forEach(b=>{const count=b.querySelector('span');if(count)count.textContent=data.nodes.filter(n=>n.subject===b.dataset.subject).length;});
  renderNavigation();buildGraph();selectNode(selected);save();
  if(window.__KSM_QA__)window.APP_TEST={select:id=>selectNode(id,{focus:false}),snapshot:()=>({selected,subject,progress:{...progress},player:{index:player.index,time:player.time,total:player.total,playing:player.playing},view:{...view},tab:currentTab}),seek:time=>{player.time=clamp(time,0,player.total);renderPlayer();},pause:pausePlayer,data};
  document.documentElement.dataset.ready='true';
})();
