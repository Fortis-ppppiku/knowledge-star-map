'use strict';
window.KSMLibrary=(()=>{
 let index=null,error=null;
 const clean=(value,max=20000)=>typeof value==='string'?value.slice(0,max):'';
 function validate(raw){
  if(raw?.schema!=='ksm-source-index/1'||raw.localOnly!==true||!Array.isArray(raw.sources)||!Array.isArray(raw.outline)||!Array.isArray(raw.nodes))throw new Error('不是支持的本机资料索引');
  if(raw.sources.length>30||raw.outline.length>15000||raw.nodes.length>1500)throw new Error('资料索引条目过多');
  const sources=raw.sources.map(s=>{
   if(!/^[a-zA-Z0-9_-]{1,90}$/.test(s.id)||!['math','heat'].includes(s.subject)||!Number.isInteger(s.pages)||s.pages<1||s.pages>5000)throw new Error('资料来源声明无效');
   return{id:s.id,title:clean(s.title,200),subject:s.subject,pages:s.pages,format:'pdf',file:clean(s.file,200),sha256:/^[a-f0-9]{64}$/.test(s.sha256)?s.sha256:'',localOnly:true,updatedAt:clean(s.updatedAt,30)};
  }),sourceMap=new Map(sources.map(s=>[s.id,s]));
  if(sourceMap.size!==sources.length)throw new Error('重复资料编号');
  const outline=raw.outline.map(o=>{
   if(!sourceMap.has(o.sourceId)||!/^[a-zA-Z0-9_-]{1,100}$/.test(o.id)||!Number.isInteger(o.page)||o.page<1||o.page>sourceMap.get(o.sourceId).pages)throw new Error('资料页码或锚点无效');
   return{id:o.id,sourceId:o.sourceId,page:o.page,paragraph:Number.isInteger(o.paragraph)?Math.max(1,Math.min(500,o.paragraph)):1,path:(Array.isArray(o.path)?o.path:[]).slice(0,5).map(s=>clean(s,120)),text:clean(o.text,200),level:[1,2,3].includes(o.level)?o.level:2,confidence:o.confidence==='verified'?'verified':'needsReview',hasFormula:!!o.hasFormula,hasExample:!!o.hasExample};
  }),anchors=new Map(outline.map(a=>[a.id,a]));
  if(anchors.size!==outline.length)throw new Error('资料锚点重复');
  const ids=new Set(),chapters=new Set(['m1','m2','m3','m4','m5','m6','m7','m8','m9','h1','h2','h3','h4','h5','h6','h7']);
  const nodes=raw.nodes.map(n=>{
   if(!/^(?:[MH]\d{2}|D_[MH]_[a-f0-9]{8})$/.test(n.id)||ids.has(n.id)||!chapters.has(n.chapter)||!['math','heat'].includes(n.subject)||!clean(n.title))throw new Error('考点编号、分组或名称无效');
   ids.add(n.id);
   const refs=(Array.isArray(n.docRefs)?n.docRefs:[]).slice(0,12).map(r=>{
    const a=anchors.get(r.anchorId);if(!a||a.sourceId!==r.sourceId||a.page!==r.page)throw new Error('考点定位不存在');
    const fieldMap={};for(const field of ['core','formula','method','example','pitfall','lesson'])if(anchors.has(r.fieldMap?.[field]))fieldMap[field]=r.fieldMap[field];
    return{sourceId:a.sourceId,anchorId:a.id,page:a.page,para:a.paragraph,path:a.path,excerpt:a.text,confidence:r.confidence==='verified'?'verified':'needsReview',fieldMap};
   });
   if(!refs.length)throw new Error('文档考点缺少来源');
   const lesson=n.lesson;
   const steps=(Array.isArray(lesson?.steps)?lesson.steps:[]).slice(0,12).map(s=>({type:['condition','derive','conclude'].includes(s.type)?s.type:'derive',text:clean(s.text,4000)}));
   return{id:n.id,title:clean(n.title,100),subject:n.subject,chapter:n.chapter,level:['A','B','C','X'].includes(n.level)?n.level:'B',core:clean(n.core),formula:clean(n.formula),method:clean(n.method),example:clean(n.example),pitfall:clean(n.pitfall),mapTitle:clean(n.mapTitle,30)||clean(n.title,14),docRefs:refs,origin:'user-doc',needsReview:!!n.needsReview,outOfScope:!!n.outOfScope,prerequisites:[],lesson:{question:clean(lesson?.question),answer:clean(lesson?.answer),steps,conditions:(Array.isArray(lesson?.conditions)?lesson.conditions:[]).slice(0,8).map(x=>clean(x,500)),check:clean(lesson?.check,1000),origin:'依据本机文档整理 · 非历年题库'}};
  });
  return{schema:raw.schema,localOnly:true,sources,outline,anchors:outline.map(a=>({id:a.id,outlineId:a.id,page:a.page,para:a.paragraph})),nodes,updatedAt:clean(raw.updatedAt,40),summary:clean(raw.summary,3000)};
 }
 const ready=KSMStore.get('library','active').then(v=>{if(v)index=validate(v);}).catch(e=>{error=e.message;});
 async function install(raw){const result=validate(raw);await KSMStore.set('library','active',result);index=result;return result;}
 function apply(data){
  const byId=new Map(data.nodes.map(n=>[n.id,n]));
  for(const n of data.nodes){n.origin='builtin';n.docRefs=[];n.needsReview=true;}
  if(!index)return data;
  for(const imported of index.nodes){
   let n=byId.get(imported.id);
   if(n){const builtin=n.lesson,prerequisites=n.prerequisites;Object.assign(n,imported,{builtinLesson:builtin,prerequisites,mapLines:[imported.mapTitle.slice(0,7),imported.mapTitle.slice(7,14)].filter(Boolean)});}
   else{
    const hub=data.chapters.find(c=>c.id===imported.chapter);if(!hub)continue;
    n={...imported,mapLines:[imported.mapTitle.slice(0,7),imported.mapTitle.slice(7,14)].filter(Boolean),icon:data.nodes.length%6};
    const same=data.nodes.filter(o=>o.subject===n.subject);
    let found=false;
    for(const radius of[175,275,365,455]){
     for(let k=0;k<36;k++){
      const angle=2*Math.PI*k/36+.21,x=Math.round(hub.x+Math.cos(angle)*radius),y=Math.round(hub.y+Math.sin(angle)*radius);
      if(same.every(o=>Math.hypot(x-o.x,y-o.y)>115)&&data.chapters.filter(c=>c.subject===n.subject).every(c=>Math.hypot(x-c.x,y-c.y)>125)){n.x=x;n.y=y;found=true;break;}
     }if(found)break;
    }
    if(!found){n.x=hub.x+540;n.y=hub.y+(hub.nodes.length-10)*135;}
    data.nodes.push(n);hub.nodes.push(n.id);byId.set(n.id,n);
   }
  }
  return data;
 }
 const getIndex=()=>index;
 return{ready,validate,install,apply,getIndex,getError:()=>error};
})();
