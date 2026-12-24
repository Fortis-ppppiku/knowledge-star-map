'use strict';
(async()=>{
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search);
 const e=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
 let pending=null,pdf=null,docFile=null,pdfSourceId=null,pageNum=Math.max(1,Number(q.get('page'))||1),zoom=1,task=null;
 await KSMLibrary.ready;
 function paint(){
  const index=KSMLibrary.getIndex(),summary=$('source-summary'),filter=$('source-filter');
  if(KSMLibrary.getError())$('source-status').textContent='之前的本机索引未能读取：'+KSMLibrary.getError()+'。可以重新导入原索引文件；原PDF未被改动。';
  summary.replaceChildren();filter.replaceChildren(new Option('全部资料',''));
  if(!index){summary.append(e('p','尚未启用本机资料，天赋树将显示内置示范内容。','notice'));paintResults();return;}
  for(const source of index.sources){filter.add(new Option(source.title,source.id));}
  summary.append(e('p',index.sources.length+' 份资料 · '+index.nodes.length+' 个已关联或新增考点 · '+index.outline.length+' 个定位锚点','notice'));
  if(index.summary)summary.append(e('p',index.summary,'small'));
  if(q.get('source'))filter.value=q.get('source');paintResults();
 }
 function paintResults(){
  const index=KSMLibrary.getIndex(),host=$('source-results');host.replaceChildren();if(!index)return;
  const query=$('source-search').value.trim().toLowerCase(),source=$('source-filter').value;
  const rows=index.outline.filter(a=>(!source||a.sourceId===source)&&(!query||(a.path.join(' ')+a.text+index.nodes.filter(n=>n.docRefs.some(r=>r.anchorId===a.id)).map(n=>n.title).join(' ')).toLowerCase().includes(query)));
  let painted=0;
  for(const a of rows){
   const linked=index.nodes.filter(n=>n.docRefs.some(r=>r.anchorId===a.id));
   if(!linked.length&&query==='')continue;
   if(++painted>160){host.append(e('p','结果较多，请按文档或关键词缩小范围。','muted'));break;}
   const section=e('article','','source-row');section.append(e('div',a.path.join(' › '),'source-path'),e('p','PDF第 '+a.page+' 页 · '+(a.confidence==='verified'?'页码已核对':'OCR定位待核对'),'small'),e('p',a.text,'muted'));
   const links=e('div','','button-row');for(const n of linked){const link=e('a',n.id+' '+n.title,'pill');link.href='node.html?node='+encodeURIComponent(n.id);links.append(link);}
   const open=e('button','定位原页','secondary');open.onclick=()=>{pageNum=a.page;$('pdf-page').value=pageNum;$('source-filter').value=a.sourceId;history.replaceState(null,'','sources.html?source='+encodeURIComponent(a.sourceId)+'&page='+pageNum+'#viewer');$('viewer').scrollIntoView({behavior:'smooth'});if(pdf&&pdfSourceId===a.sourceId)renderPDF();else $('pdf-status').textContent='请先选择“'+index.sources.find(s=>s.id===a.sourceId).title+'”，将跳到PDF第 '+pageNum+' 页。';};links.append(open);section.append(links);host.append(section);
  }
  if(!painted)host.append(e('p',query?'没有匹配内容。':'该文档尚无已提取考点；可在上方搜索短摘录。','muted'));
 }
 $('source-file').onchange=async ev=>{
  pending=null;$('source-confirm').hidden=true;$('source-cancel').hidden=true;
  try{const f=ev.target.files[0];if(!f)return;if(f.size>20*1024*1024)throw new Error('索引超过20 MiB');
   pending=KSMLibrary.validate(JSON.parse(await f.text()));
   const old=KSMLibrary.getIndex(),oldIds=new Set(old?.nodes.map(n=>n.id)||[]),newIds=new Set(pending.nodes.map(n=>n.id));
   $('source-preview').textContent=pending.sources.map(s=>s.title+'（'+s.pages+'页）').join('；')+'。包含 '+pending.nodes.length+' 个考点，'+pending.nodes.filter(n=>n.needsReview).length+' 个待核对。'+(old?'与当前资料相比新增 '+pending.nodes.filter(n=>!oldIds.has(n.id)).length+' 个，移除 '+[...oldIds].filter(id=>!newIds.has(id)).length+' 个；':'')+'确认后只在本设备启用，未匹配的原考点仍标为“仅内置示范”。';
   $('source-preview').hidden=false;$('source-confirm').hidden=false;$('source-cancel').hidden=false;
  }catch(error){$('source-preview').hidden=true;$('source-status').textContent='导入失败：'+error.message;}
 };
 $('source-confirm').onclick=async()=>{
  if(!pending)return;$('source-confirm').disabled=true;
  try{await KSMLibrary.install(pending);pending=null;$('source-preview').hidden=true;$('source-confirm').hidden=true;$('source-cancel').hidden=true;$('source-status').textContent='本机资料已启用，重新打开天赋树即可看到对应考点。';paint();}catch(error){$('source-status').textContent=error.message;}finally{$('source-confirm').disabled=false;}
 };
 $('source-cancel').onclick=()=>{pending=null;$('source-preview').hidden=true;$('source-confirm').hidden=true;$('source-cancel').hidden=true;$('source-file').value='';};
 $('source-search').oninput=paintResults;$('source-filter').onchange=paintResults;
 $('pdf-page').value=pageNum;
 async function renderPDF(){
  if(!pdf)return;pageNum=Math.max(1,Math.min(pdf.numPages,Number($('pdf-page').value)||pageNum));$('pdf-page').value=pageNum;
  if(task){task.cancel();try{await task.promise;}catch{}task=null;}
  try{const page=await pdf.getPage(pageNum),container=$('pdf-container'),base=page.getViewport({scale:1}),scale=Math.min(2.5,(container.clientWidth-16)/base.width)*zoom,viewport=page.getViewport({scale}),canvas=$('pdf-canvas'),dpr=Math.min(devicePixelRatio||1,2);
   canvas.width=Math.floor(viewport.width*dpr);canvas.height=Math.floor(viewport.height*dpr);canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
   task=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:dpr===1?null:[dpr,0,0,dpr,0,0]});await task.promise;
   $('pdf-status').textContent=docFile.name+' · PDF第 '+pageNum+' / '+pdf.numPages+' 页 · 仅本机内存读取';
  }catch(error){if(error.name!=='RenderingCancelledException')$('pdf-status').textContent='无法渲染：'+error.message;}
 }
 $('pdf-file').onchange=async ev=>{
  const file=ev.target.files[0];if(!file)return;
  if(file.size>300*1024*1024){$('pdf-status').textContent='单个PDF超过300 MiB，请在系统阅读器中查看。';return;}
  $('pdf-status').textContent='正在本机打开PDF，请稍候…';
  try{
   const bytes=await file.arrayBuffer(),source=KSMLibrary.getIndex()?.sources.find(s=>s.id===$('source-filter').value);
   if(source?.sha256){
    const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==source.sha256){$('pdf-status').textContent='所选文件与此索引的原PDF不一致，请选择正确版本，以免页码错位。';return;}
   }
   if(!Promise.withResolvers)Promise.withResolvers=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return{promise,resolve,reject};};
   const module=await import('./vendor/pdf.mjs');module.GlobalWorkerOptions.workerSrc='./vendor/pdf.worker.mjs';
   if(pdf)await pdf.destroy();pdf=await module.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true}).promise;docFile=file;pdfSourceId=source?.id||null;await renderPDF();
  }catch(error){$('pdf-status').textContent='打开失败：'+error.message+'。也可在系统PDF阅读器中手动跳至第 '+pageNum+' 页。';}
 };
 $('pdf-prev').onclick=()=>{$('pdf-page').value=pageNum-1;renderPDF();};$('pdf-next').onclick=()=>{$('pdf-page').value=pageNum+1;renderPDF();};$('pdf-go').onclick=renderPDF;
 $('pdf-zoom-in').onclick=()=>{zoom=Math.min(3,zoom+.25);renderPDF();};$('pdf-zoom-out').onclick=()=>{zoom=Math.max(.5,zoom-.25);renderPDF();};
 paint();document.documentElement.dataset.sourceReady='true';
 if(q.get('page'))setTimeout(()=>$('viewer').scrollIntoView(),150);
})();
