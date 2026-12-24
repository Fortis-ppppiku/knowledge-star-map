'use strict';
(()=>{
 if(!('serviceWorker' in navigator)||!isSecureContext)return;
 let registration=null;
 const status=message=>{const target=document.getElementById('offline-state');if(target)target.textContent=message;};
 const ready=()=>{document.documentElement.dataset.offlineReady='true';status('离线资源已就绪：内置示范、预生成练习与已导入索引可用；即时AI出题需联网。');};
 const fail=()=>{document.documentElement.dataset.offlineReady='false';status('离线缓存尚未完成，在线功能可用。请联网后点“重试离线缓存”，不要清除学习数据。');};
 navigator.serviceWorker.addEventListener('message',event=>{
  if(event.data?.type==='KSM_CACHE_PROGRESS'){document.documentElement.dataset.offlineReady='false';status('离线资源下载中 '+event.data.done+' / '+event.data.total+'，请保持联网；完成后才能保证离线重开。');}
  if(event.data?.type==='KSM_CACHE_READY')ready();
  if(event.data?.type==='KSM_CACHE_FAILED')fail();
 });
 function watch(worker){
  if(!worker)return;
  const changed=()=>{if(worker.state==='activated')ready();if(worker.state==='redundant')fail();};
  worker.addEventListener('statechange',changed);changed();
 }
 async function start(){
  try{
   registration=await navigator.serviceWorker.register('./sw.js',{scope:'./'});
   registration.addEventListener('updatefound',()=>watch(registration.installing));
   const latest=registration.installing||registration.waiting;
   if(latest)watch(latest);else if(registration.active)ready();
   registration.update().catch(()=>{});
  }catch{fail();}
 }
 const retry=document.createElement('button');retry.type='button';retry.className='secondary';retry.id='offline-retry';retry.textContent='重试离线缓存';
 retry.onclick=async()=>{retry.disabled=true;status('正在重新检查离线资源…');try{await start();}finally{retry.disabled=false;}};
 const note=document.getElementById('offline-state');if(note)note.after(retry);
 if(document.readyState==='complete')start();else window.addEventListener('load',start,{once:true});
})();
